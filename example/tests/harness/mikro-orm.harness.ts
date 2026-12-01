import '@/initGlobals'
import { Buffer as NativeBuffer } from '@craftzdog/react-native-buffer'
import { defineEntity, MikroORM, p } from '@mikro-orm/sql'
import { Buffer as ImportedBuffer } from 'buffer'
import { sql } from 'kysely'
import { describe, expect, it } from 'react-native-harness'
import { open } from 'react-native-nitro-sqlite'
import {
  NitroSQLiteDriver,
  type NitroSQLiteDriverOptions,
} from 'react-native-nitro-sqlite-mikro-orm'

const Note = defineEntity({
  name: 'Note',
  properties: {
    id: p.integer().primary(),
    title: p.string().unique(),
    bytes: p.type(Uint8Array).nullable(),
  },
})

function createOrm(
  dbName: string,
  driverOptions: NitroSQLiteDriverOptions = {},
) {
  return new MikroORM({
    driver: NitroSQLiteDriver,
    dbName,
    entities: [Note],
    driverOptions,
  })
}

describe('MikroORM with Nitro SQLite', () => {
  it('round-trips an opaque cursor through findByCursor', async () => {
    const name = `mikro-orm-cursor-${Date.now()}.db`
    const orm = createOrm(name)
    try {
      expect(globalThis.Buffer).toBe(NativeBuffer)
      expect(ImportedBuffer).toBe(NativeBuffer)
      await orm.schema.create()
      const writer = orm.em.fork()
      const titles = ['café', '筆記', '📝']
      for (const title of titles) writer.create(Note, { title })
      await writer.flush()

      const reader = orm.em.fork()
      const first = await reader.findByCursor(Note, {
        first: 2,
        orderBy: { title: 'asc', id: 'asc' },
      })
      expect(first.items.map((note) => note.title)).toEqual(titles.slice(0, 2))
      expect(first.hasNextPage).toBe(true)
      expect(first.endCursor).toMatch(/^[A-Za-z0-9_-]+$/)
      const after = first.endCursor
      if (after === null)
        throw new Error('Expected a cursor after the first page')
      const last = await reader.findByCursor(Note, {
        first: 2,
        after,
        orderBy: { title: 'asc', id: 'asc' },
      })
      expect(last.items.map((note) => note.title)).toEqual(['📝'])
      expect(last.hasNextPage).toBe(false)
      const before = last.startCursor
      if (before === null)
        throw new Error('Expected a cursor before the last page')
      const previous = await reader.findByCursor(Note, {
        last: 2,
        before,
        orderBy: { title: 'asc', id: 'asc' },
      })
      expect(previous.items.map((note) => note.title)).toEqual(
        titles.slice(0, 2),
      )
    } finally {
      await orm.close()
      open({ name }).delete()
    }
  })

  it('uses Unicode identifiers in ORM naming and persistence', async () => {
    const name = `mikro-orm-unicode-${Date.now()}.db`
    const UnicodeNote = defineEntity({
      name: '筆記',
      tableName: '筆記',
      properties: { id: p.integer().primary(), title: p.string() },
    })
    const orm = new MikroORM({
      driver: NitroSQLiteDriver,
      dbName: name,
      entities: [UnicodeNote],
    })
    try {
      const naming = orm.config.getNamingStrategy()
      expect(naming.classToMigrationName('20261201', 'café 筆記 📝')).toBe(
        'Migration20261201_café_筆記_',
      )
      expect(naming.getEntityName('9_筆記')).toBe('E9_筆記')
      expect(naming.getEntityName('筆記')).toBe('筆記')
      await orm.schema.create()
      const writer = orm.em.fork()
      const note = writer.create(UnicodeNote, { title: 'café 📝' })
      await writer.flush()
      const saved = await orm.em.fork().findOneOrFail(UnicodeNote, note.id)
      expect(saved.title).toBe('café 📝')
    } finally {
      await orm.close()
      open({ name }).delete()
    }
  })

  it('passes location and readOnly options to the native connection', async () => {
    const name = `mikro-orm-options-${Date.now()}.db`
    const primary = createOrm(name)
    let located = createOrm(name, { location: '..' })
    try {
      await primary.schema.create()
      await primary.em.fork().insert(Note, { title: 'default directory' })
      await located.schema.create()
      await located.em.fork().insert(Note, { title: 'other directory' })
      await located.close()
      located = createOrm(name, { location: '..', readOnly: true })

      const reader = located.em.fork()
      expect((await reader.findAll(Note)).map((note) => note.title)).toEqual([
        'other directory',
      ])
      await expect(
        reader.insert(Note, { title: 'forbidden' }),
      ).rejects.toThrow()
      expect(
        (await primary.em.fork().findAll(Note)).map((note) => note.title),
      ).toEqual(['default directory'])
    } finally {
      await located.close()
      await primary.close()
      open({ name, location: '..' }).delete()
      open({ name }).delete()
    }
  })

  it('writes, reloads and removes an entity from a database file', async () => {
    const name = `mikro-orm-crud-${Date.now()}.db`
    let orm = createOrm(name)
    try {
      await orm.schema.create()
      const writer = orm.em.fork()
      const bytes = Uint8Array.of(99, 0, 255, 99).subarray(1, 3)
      const note = writer.create(Note, { title: "O'Reilly", bytes })
      await writer.flush()
      expect(note.id).toBeGreaterThan(0)

      const result = await sql<{
        bytes: Uint8Array
      }>`select ${bytes} as bytes`.execute(writer.getKysely())
      expect(Array.from(result.rows[0]?.bytes ?? [])).toEqual([0, 255])
      expect(result.numAffectedRows).toBeUndefined()
      expect(result.insertId).toBeUndefined()

      await orm.close()
      orm = createOrm(name)

      const reader = orm.em.fork()
      const saved = await reader.findOneOrFail(Note, note.id)
      expect(saved.title).toBe("O'Reilly")
      expect(Array.from(saved.bytes ?? [])).toEqual([0, 255])

      expect(await reader.nativeDelete(Note, { id: note.id })).toBe(1)
      expect(await orm.em.fork().findOne(Note, note.id)).toBeNull()
    } finally {
      await orm.close()
      open({ name }).delete()
    }
  })

  it('keeps concurrent writes outside a rolled-back transaction', async () => {
    const name = `mikro-orm-transaction-${Date.now()}.db`
    const orm = createOrm(name)
    try {
      await orm.schema.create()
      const outside = orm.em.fork()
      let committed: Promise<number> | undefined
      await expect(
        orm.em.fork().transactional(async (tx) => {
          await tx.insert(Note, { title: 'rolled back' })
          committed = outside.insert(Note, { title: 'committed' })
          await tx.transactional(async (nested) => {
            await nested.insert(Note, { title: 'inside savepoint' })
          })
          throw new Error('roll back')
        }),
      ).rejects.toThrow('roll back')
      await committed
      const notes = await outside.findAll(Note)
      expect(notes.map((note) => note.title)).toEqual(['committed'])
    } finally {
      await orm.close()
      open({ name }).delete()
    }
  })
})
