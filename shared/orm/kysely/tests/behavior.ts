import assert from 'node:assert/strict'
import { afterEach, test } from 'node:test'
import { Kysely, sql, type Generated } from 'kysely'

type SQLiteMock = typeof import('../../../../packages/nitro-sqlite/src/mock.ts')
type ReactNativeSQLiteMock =
  typeof import('../../../../packages/react-native-nitro-sqlite/src/mock.ts')
type MockConnection =
  | ReturnType<SQLiteMock['open']>
  | ReturnType<ReactNativeSQLiteMock['open']>
type Host<Connection extends MockConnection> = {
  open: (options: Parameters<SQLiteMock['open']>[0]) => Connection
  resetAllDatabases: SQLiteMock['resetAllDatabases']
} & Pick<
  typeof import('../../../../packages/integrations/nitro-ui/kysely/src/index.ts'),
  'createNitroSQLiteDialect'
>

export function registerBehaviorTests<Connection extends MockConnection>({
  open,
  resetAllDatabases,
  createNitroSQLiteDialect,
}: Host<Connection>): void {
  interface Database {
    notes: { id: Generated<number>; title: string; bytes: Uint8Array | null }
  }

  afterEach(() => resetAllDatabases())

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
    }
  }

  test('returns write counts and RETURNING rows with sliced binary parameters', async () => {
    await withDatabase(async (db) => {
      const bytes = Uint8Array.of(99, 0, 255, 88).subarray(1, 3)
      const inserted = await db
        .insertInto('notes')
        .values({ title: "Ada's note", bytes })
        .executeTakeFirstOrThrow()
      assert.equal(inserted.insertId, 1n)
      assert.equal(inserted.numInsertedOrUpdatedRows, 1n)
      const returned = await db
        .updateTable('notes')
        .set({ title: 'Updated' })
        .where('id', '=', 1)
        .returning(['id', 'title', 'bytes'])
        .executeTakeFirstOrThrow()
      assert.deepEqual(returned, {
        id: 1,
        title: 'Updated',
        bytes: Uint8Array.of(0, 255),
      })
      const missing = await db
        .updateTable('notes')
        .set({ bytes: null })
        .where('id', '=', 404)
        .executeTakeFirstOrThrow()
      assert.equal(missing.numUpdatedRows, 0n)
      const empty = await sql`SELECT * FROM notes WHERE id = 0`.execute(db)
      assert.deepEqual(empty.rows, [])
      assert.equal(empty.numAffectedRows, undefined)
      assert.equal(
        (await db.deleteFrom('notes').executeTakeFirstOrThrow()).numDeletedRows,
        1n,
      )
    })
  })

  test('serializes queued work outside a rollback and rejects destroy during its lease', async () => {
    await withDatabase(async (db) => {
      let queued: Promise<unknown> | undefined
      await assert.rejects(
        db.transaction().execute(async (transaction) => {
          await transaction
            .insertInto('notes')
            .values({ title: 'rolled back' })
            .execute()
          queued = db.insertInto('notes').values({ title: 'outside' }).execute()
          await assert.rejects(db.destroy(), /busy/)
          throw new Error('roll back')
        }),
        /roll back/,
      )
      await queued
      await db.transaction().execute(async (transaction) => {
        await transaction
          .insertInto('notes')
          .values({ title: 'committed' })
          .execute()
      })
      assert.deepEqual(
        await db.selectFrom('notes').select('title').orderBy('id').execute(),
        [{ title: 'outside' }, { title: 'committed' }],
      )
    })
  })

  test('settles first-use queries racing with destroy', async () => {
    const db = new Kysely<Database>({
      dialect: createNitroSQLiteDialect({ name: 'shutdown.sqlite' }),
    })
    try {
      const queries = Promise.allSettled(
        [1, 2, 3].map((value) =>
          sql<{ value: number }>`SELECT ${value} AS value`.execute(db),
        ),
      )
      try {
        await db.destroy()
      } catch (error) {
        assert.match(String(error), /busy/)
      }
      for (const [index, result] of (await queries).entries()) {
        if (result.status === 'fulfilled')
          assert.deepEqual(result.value.rows, [{ value: index + 1 }])
        else assert.match(String(result.reason), /closed|not open|destroyed/i)
      }
    } finally {
      await db.destroy()
    }
  })

  test('owns an independent readonly handle and propagates binding, query and streaming errors', async () => {
    await withDatabase(async (db, name) => {
      await db.insertInto('notes').values({ title: 'Read me' }).execute()
      const reader = new Kysely<Database>({
        dialect: createNitroSQLiteDialect({ name, readOnly: true }),
      })
      try {
        assert.deepEqual(
          await reader
            .selectFrom('notes')
            .select('title')
            .executeTakeFirstOrThrow(),
          { title: 'Read me' },
        )
        await assert.rejects(reader.deleteFrom('notes').execute())
      } finally {
        await reader.destroy()
      }
      for (const value of [new Date(), 9007199254740993n, {}]) {
        await assert.rejects(
          sql`SELECT ${value}`.execute(db),
          /Unsupported Nitro SQLite query parameter type/,
        )
      }
      await assert.rejects(
        sql`SELECT * FROM missing_table`.execute(db),
        /missing_table/,
      )
      await assert.rejects(
        db.selectFrom('notes').selectAll().stream().next(),
        /stream/,
      )
      assert.deepEqual(await db.selectFrom('notes').select('id').execute(), [
        { id: 1 },
      ])
      const observer = open({ name, connection: 'independent' })
      try {
        assert.deepEqual(observer.execute('SELECT title FROM notes').results, [
          { title: 'Read me' },
        ])
      } finally {
        observer.close()
      }
    })
  })

  test('Node mock preserves native column metadata for empty reads and RETURNING statements', async () => {
    const database = open({ name: 'metadata.sqlite' })
    try {
      database.execute(
        'CREATE TABLE metadata (id INTEGER, enabled BOOLEAN, score FLOAT, title TEXT, bytes BLOB)',
      )
      const empty = database.execute(
        'SELECT id, enabled, score, title, bytes, 42 AS expression FROM metadata',
      )
      assert.deepEqual(empty.results, [])
      assert.deepEqual(empty.metadata, {
        id: { name: 'id', type: 2, index: 0 },
        enabled: { name: 'enabled', type: 0, index: 1 },
        score: { name: 'score', type: 1, index: 2 },
        title: { name: 'title', type: 3, index: 3 },
        bytes: { name: 'bytes', type: 4, index: 4 },
        expression: { name: 'expression', type: 5, index: 5 },
      })
      assert.equal(
        database.execute('INSERT INTO metadata (id) VALUES (1)').metadata,
        undefined,
      )
      assert.deepEqual(
        database.execute('UPDATE metadata SET id = 2 RETURNING id').metadata,
        {
          id: { name: 'id', type: 2, index: 0 },
        },
      )
      assert.deepEqual(
        database.execute(
          'SELECT id AS repeated, title AS repeated FROM metadata',
        ).metadata,
        {
          repeated: { name: 'repeated', type: 2, index: 0 },
        },
      )
    } finally {
      database.close()
    }
  })
}
