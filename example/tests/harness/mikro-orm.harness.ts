import '@/initGlobals'
import { defineEntity, MikroORM, p } from '@mikro-orm/sql'
import { sql } from 'kysely'
import { describe, expect, it } from 'react-native-harness'
import { open } from 'react-native-nitro-sqlite'
import { NitroSQLiteDriver } from 'react-native-nitro-sqlite-mikro-orm'

const Note = defineEntity({
  name: 'Note',
  properties: {
    id: p.integer().primary(),
    title: p.string().unique(),
    bytes: p.type(Uint8Array).nullable(),
  },
})

function createOrm(dbName: string) {
  return new MikroORM({
    driver: NitroSQLiteDriver,
    dbName,
    entities: [Note],
  })
}

describe('MikroORM with Nitro SQLite', () => {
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
