import { Kysely, sql, type Generated } from 'kysely'
import { describe, expect, it } from 'react-native-harness'
import { open } from 'react-native-nitro-sqlite'
import { createNitroSQLiteDialect } from 'react-native-nitro-sqlite-kysely'

interface Database {
  notes: {
    id: Generated<number>
    title: string
    bytes: Uint8Array | null
  }
}

async function withDatabase(
  run: (db: Kysely<Database>, name: string) => Promise<void>,
) {
  const name = `kysely-${Date.now()}.sqlite`
  const db = new Kysely<Database>({
    dialect: createNitroSQLiteDialect({ name }),
  })
  try {
    await db.schema
      .createTable('notes')
      .addColumn('id', 'integer', (column) => column.primaryKey())
      .addColumn('title', 'text', (column) => column.notNull())
      .addColumn('bytes', 'blob')
      .execute()
    await run(db, name)
  } finally {
    await db.destroy()
    open({ name }).delete()
  }
}

describe('Kysely with Nitro SQLite', () => {
  it('binds values and reads write counts, RETURNING rows and sliced BLOBs', async () => {
    await withDatabase(async (db) => {
      const title = "Ada's note"
      const bytes = Uint8Array.of(99, 0, 255, 88).subarray(1, 3)
      const inserted = await db
        .insertInto('notes')
        .values({ title, bytes })
        .executeTakeFirstOrThrow()
      expect(inserted.insertId).toBe(1n)
      expect(inserted.numInsertedOrUpdatedRows).toBe(1n)
      const returned = await db
        .updateTable('notes')
        .set({ title: 'Updated' })
        .where('title', '=', title)
        .returning(['id', 'title', 'bytes'])
        .executeTakeFirstOrThrow()
      expect(returned).toEqual({
        id: 1,
        title: 'Updated',
        bytes: Uint8Array.of(0, 255),
      })
      const none = await db
        .updateTable('notes')
        .set({ bytes: null })
        .where('title', '=', title)
        .executeTakeFirstOrThrow()
      expect(none.numUpdatedRows).toBe(0n)
      const empty = await sql`select * from notes where id = 0`.execute(db)
      expect(empty.rows).toEqual([])
      expect(empty.numAffectedRows).toBeUndefined()
      const deleted = await db.deleteFrom('notes').executeTakeFirstOrThrow()
      expect(deleted.numDeletedRows).toBe(1n)
    })
  })

  it('keeps queued work out of a rolled-back transaction and rejects close during its lease', async () => {
    await withDatabase(async (db) => {
      let queued: Promise<unknown> | undefined
      const transaction = db.transaction().execute(async (trx) => {
        await trx.insertInto('notes').values({ title: 'rolled back' }).execute()
        queued = db.insertInto('notes').values({ title: 'outside' }).execute()
        await expect(db.destroy()).rejects.toThrow('busy')
        throw new Error('roll back the note')
      })
      await expect(transaction).rejects.toThrow('roll back the note')
      await queued
      await db.transaction().execute(async (trx) => {
        await trx.insertInto('notes').values({ title: 'committed' }).execute()
      })
      expect(
        await db.selectFrom('notes').select('title').orderBy('id').execute(),
      ).toEqual([{ title: 'outside' }, { title: 'committed' }])
    })
  })

  it('settles all first-use queries that race with destroy', async () => {
    const name = `kysely-shutdown-${Date.now()}.sqlite`
    const db = new Kysely<Database>({
      dialect: createNitroSQLiteDialect({ name }),
    })
    try {
      const queries = Promise.allSettled(
        [1, 2, 3].map((value) =>
          sql<{ value: number }>`select ${value} as value`.execute(db),
        ),
      )
      try {
        await db.destroy()
      } catch (error) {
        expect(String(error)).toContain('busy')
      }
      for (const [index, result] of (await queries).entries()) {
        if (result.status === 'fulfilled') {
          expect(result.value.rows).toEqual([{ value: index + 1 }])
        } else {
          expect(String(result.reason)).toMatch(/closed|not open|destroyed/i)
        }
      }
    } finally {
      await db.destroy()
      open({ name }).delete()
    }
  })

  it('owns its handle independently and propagates binding and SQLite errors', async () => {
    await withDatabase(async (db, name) => {
      await db.insertInto('notes').values({ title: 'Read me' }).execute()
      const reader = new Kysely<Database>({
        dialect: createNitroSQLiteDialect({ name, readOnly: true }),
      })
      try {
        expect(
          await reader
            .selectFrom('notes')
            .select('title')
            .executeTakeFirstOrThrow(),
        ).toEqual({ title: 'Read me' })
        await expect(reader.deleteFrom('notes').execute()).rejects.toThrow()
      } finally {
        await reader.destroy()
      }
      await expect(sql`select ${new Date()}`.execute(db)).rejects.toThrow(
        'Date',
      )
      await expect(
        sql`select * from missing_table`.execute(db),
      ).rejects.toThrow()
      await expect(
        db.selectFrom('notes').selectAll().stream().next(),
      ).rejects.toThrow('stream')
      expect(await db.selectFrom('notes').select('id').execute()).toEqual([
        { id: 1 },
      ])
    })
  })
})
