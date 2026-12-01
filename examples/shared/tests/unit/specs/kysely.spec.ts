import { expect } from 'chai'
import { Kysely, sql, type Generated } from 'kysely'
import { open } from '@example-sqlite/core'
import { createNitroSQLiteDialect } from '@example-sqlite/kysely'
import { describe, it } from '../../TestApi'
import { expectRejection } from './ormTestHelpers'

interface Database {
  notes: {
    id: Generated<number>
    title: string
    bytes: Uint8Array | null
  }
}

export default function registerKyselyUnitTests() {
  describe('Kysely native SQLite driver', () => {
    it('binds values and reads write counts, RETURNING rows and sliced BLOBs', async () => {
      await withDatabase(async (db) => {
        const title = "Ada's note"
        const bytes = Uint8Array.of(99, 0, 255, 88).subarray(1, 3)
        const inserted = await db
          .insertInto('notes')
          .values({ title, bytes })
          .executeTakeFirstOrThrow()
        expect(inserted.insertId).to.equal(1n)
        expect(inserted.numInsertedOrUpdatedRows).to.equal(1n)
        const returned = await db
          .updateTable('notes')
          .set({ title: 'Updated' })
          .where('title', '=', title)
          .returning(['id', 'title', 'bytes'])
          .executeTakeFirstOrThrow()
        expect(returned).to.deep.equal({
          id: 1,
          title: 'Updated',
          bytes: Uint8Array.of(0, 255),
        })
        const none = await db
          .updateTable('notes')
          .set({ bytes: null })
          .where('title', '=', title)
          .executeTakeFirstOrThrow()
        expect(none.numUpdatedRows).to.equal(0n)
        const empty = await sql`select * from notes where id = 0`.execute(db)
        expect(empty.rows).to.deep.equal([])
        expect(empty.numAffectedRows).to.equal(undefined)
        const deleted = await db.deleteFrom('notes').executeTakeFirstOrThrow()
        expect(deleted.numDeletedRows).to.equal(1n)
      })
    })

    it('keeps queued work out of a rolled-back transaction and rejects close during its lease', async () => {
      await withDatabase(async (db) => {
        let queued: Promise<unknown> | undefined
        await expectRejection(
          db.transaction().execute(async (transaction) => {
            await transaction
              .insertInto('notes')
              .values({ title: 'rolled back' })
              .execute()
            queued = db
              .insertInto('notes')
              .values({ title: 'outside' })
              .execute()
            await expectRejection(db.destroy(), 'busy')
            throw new Error('roll back the note')
          }),
          'roll back the note',
        )
        await queued
        await db.transaction().execute(async (transaction) => {
          await transaction
            .insertInto('notes')
            .values({ title: 'committed' })
            .execute()
        })
        expect(
          await db.selectFrom('notes').select('title').orderBy('id').execute(),
        ).to.deep.equal([{ title: 'outside' }, { title: 'committed' }])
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
          expect(String(error)).to.contain('busy')
        }
        for (const [index, result] of (await queries).entries()) {
          if (result.status === 'fulfilled')
            expect(result.value.rows).to.deep.equal([{ value: index + 1 }])
          else
            expect(String(result.reason)).to.match(/closed|not open|destroyed/i)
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
          ).to.deep.equal({ title: 'Read me' })
          await expectRejection(reader.deleteFrom('notes').execute())
        } finally {
          await reader.destroy()
        }
        await expectRejection(sql`select ${new Date()}`.execute(db), 'Date')
        await expectRejection(sql`select * from missing_table`.execute(db))
        await expectRejection(
          db.selectFrom('notes').selectAll().stream().next(),
          'stream',
        )
        expect(
          await db.selectFrom('notes').select('id').execute(),
        ).to.deep.equal([{ id: 1 }])
      })
    })
  })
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
