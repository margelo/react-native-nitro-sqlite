import { expect } from 'chai'
import { defineEntity, MikroORM, p } from '@mikro-orm/sql'
import { sql } from 'kysely'
import { open } from '@example-sqlite/core'
import {
  NitroSQLiteDriver,
  type NitroSQLiteDriverOptions,
} from '@example-sqlite/mikro-orm'
import { describe, it } from '../../TestApi'
import { expectRejection } from './ormTestHelpers'

const Note = defineEntity({
  name: 'RuntimeNote',
  properties: {
    id: p.integer().primary(),
    title: p.string().unique(),
    bytes: p.type(Uint8Array).nullable(),
  },
})

export default function registerMikroORMUnitTests() {
  describe('MikroORM native SQLite driver', () => {
    it('round-trips an opaque cursor through findByCursor', async () => {
      const name = `mikro-cursor-${Date.now()}.sqlite`
      const orm = createOrm(name)
      try {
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
        expect(first.items.map((note) => note.title)).to.deep.equal(
          titles.slice(0, 2),
        )
        expect(first.hasNextPage).to.equal(true)
        expect(first.endCursor).to.match(/^[A-Za-z0-9_-]+$/)
        const after = first.endCursor
        if (after === null)
          throw new Error('Expected a cursor after the first page')
        const last = await reader.findByCursor(Note, {
          first: 2,
          after,
          orderBy: { title: 'asc', id: 'asc' },
        })
        expect(last.items.map((note) => note.title)).to.deep.equal(['📝'])
        expect(last.hasNextPage).to.equal(false)
        const before = last.startCursor
        if (before === null)
          throw new Error('Expected a cursor before the last page')
        const previous = await reader.findByCursor(Note, {
          last: 2,
          before,
          orderBy: { title: 'asc', id: 'asc' },
        })
        expect(previous.items.map((note) => note.title)).to.deep.equal(
          titles.slice(0, 2),
        )
      } finally {
        await orm.close()
        open({ name }).delete()
      }
    })

    it('uses Unicode identifiers in ORM naming and persistence', async () => {
      const name = `mikro-unicode-${Date.now()}.sqlite`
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
        expect(
          naming.classToMigrationName('20261201', 'café 筆記 📝'),
        ).to.equal('Migration20261201_café_筆記_')
        expect(naming.getEntityName('9_筆記')).to.equal('E9_筆記')
        expect(naming.getEntityName('筆記')).to.equal('筆記')
        await orm.schema.create()
        const writer = orm.em.fork()
        const note = writer.create(UnicodeNote, { title: 'café 📝' })
        await writer.flush()
        expect(
          (await orm.em.fork().findOneOrFail(UnicodeNote, note.id)).title,
        ).to.equal('café 📝')
      } finally {
        await orm.close()
        open({ name }).delete()
      }
    })

    it('passes location and readOnly options to the native connection', async () => {
      const name = `mikro-options-${Date.now()}.sqlite`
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
        expect(
          (await reader.findAll(Note)).map((note) => note.title),
        ).to.deep.equal(['other directory'])
        await expectRejection(reader.insert(Note, { title: 'forbidden' }))
        expect(
          (await primary.em.fork().findAll(Note)).map((note) => note.title),
        ).to.deep.equal(['default directory'])
      } finally {
        await located.close()
        await primary.close()
        open({ name, location: '..' }).delete()
        open({ name }).delete()
      }
    })

    it('writes, reloads and removes an entity from a database file', async () => {
      const name = `mikro-crud-${Date.now()}.sqlite`
      let orm = createOrm(name)
      try {
        await orm.schema.create()
        const writer = orm.em.fork()
        const bytes = Uint8Array.of(99, 0, 255, 99).subarray(1, 3)
        const note = writer.create(Note, { title: "O'Reilly", bytes })
        await writer.flush()
        expect(note.id).to.be.greaterThan(0)
        const result = await sql<{
          bytes: Uint8Array
        }>`select ${bytes} as bytes`.execute(writer.getKysely())
        expect(Array.from(result.rows[0]?.bytes ?? [])).to.deep.equal([0, 255])
        expect(result.numAffectedRows).to.equal(undefined)
        expect(result.insertId).to.equal(undefined)
        await orm.close()
        orm = createOrm(name)
        const reader = orm.em.fork()
        const saved = await reader.findOneOrFail(Note, note.id)
        expect(saved.title).to.equal("O'Reilly")
        expect(Array.from(saved.bytes ?? [])).to.deep.equal([0, 255])
        expect(await reader.nativeDelete(Note, { id: note.id })).to.equal(1)
        expect(await orm.em.fork().findOne(Note, note.id)).to.equal(null)
      } finally {
        await orm.close()
        open({ name }).delete()
      }
    })

    it('keeps concurrent writes outside a rolled-back transaction', async () => {
      const name = `mikro-transaction-${Date.now()}.sqlite`
      const orm = createOrm(name)
      try {
        await orm.schema.create()
        const outside = orm.em.fork()
        let committed: Promise<number> | undefined
        await expectRejection(
          orm.em.fork().transactional(async (transaction) => {
            await transaction.insert(Note, { title: 'rolled back' })
            committed = outside.insert(Note, { title: 'committed' })
            await transaction.transactional(async (nested) => {
              await nested.insert(Note, { title: 'inside savepoint' })
            })
            throw new Error('roll back')
          }),
          'roll back',
        )
        await committed
        expect(
          (await outside.findAll(Note)).map((note) => note.title),
        ).to.deep.equal(['committed'])
      } finally {
        await orm.close()
        open({ name }).delete()
      }
    })
  })
}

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
