import assert from 'node:assert/strict'
import { afterEach, test } from 'node:test'
import {
  defineEntity,
  MikroORM,
  p,
  type Configuration,
  type AbstractSqlDriver,
} from '@mikro-orm/sql'
import BetterSqlite3 from 'better-sqlite3'
import {
  CompiledQuery,
  type AbortableOperationOptions,
  type QueryResult,
} from 'kysely'
import { GenericSqliteDriver } from 'kysely-generic-sqlite'

type SQLiteMock = typeof import('../../../../packages/nitro-sqlite/src/mock.ts')
type ReactNativeSQLiteMock =
  typeof import('../../../../packages/react-native-nitro-sqlite/src/mock.ts')
type MockConnection =
  | ReturnType<SQLiteMock['open']>
  | ReturnType<ReactNativeSQLiteMock['open']>
type NativeHooks<Connection extends MockConnection> = {
  beforeExecute?: (
    sql: string,
    database: Connection,
  ) => Promise<void> | undefined
  beforeClose?: () => void
}
type Host<Connection extends MockConnection> = {
  open: (options: Parameters<SQLiteMock['open']>[0]) => Connection
  resetAllDatabases: SQLiteMock['resetAllDatabases']
  nativeHooks: NativeHooks<Connection>
  NitroSQLiteDriver: new (configuration: Configuration) => AbstractSqlDriver
}

export function registerBehaviorTests<Connection extends MockConnection>({
  open,
  resetAllDatabases,
  nativeHooks,
  NitroSQLiteDriver,
}: Host<Connection>): void {
  let beforeExecute: typeof nativeHooks.beforeExecute
  let beforeClose: typeof nativeHooks.beforeClose
  nativeHooks.beforeExecute = (sql, database) => beforeExecute?.(sql, database)
  nativeHooks.beforeClose = () => beforeClose?.()

  async function setBusyTimeout(
    connection: unknown,
    milliseconds: number,
  ): Promise<void> {
    if (
      typeof connection !== 'object' ||
      connection === null ||
      !('executeQuery' in connection) ||
      typeof connection.executeQuery !== 'function'
    ) {
      throw new Error('Expected a Kysely connection')
    }
    await connection.executeQuery(
      CompiledQuery.raw(`pragma busy_timeout = ${milliseconds}`),
    )
  }

  const Note = defineEntity({
    name: 'Note',
    properties: { id: p.integer().primary() },
  })

  function createOrm(dbName: string) {
    return new MikroORM({ driver: NitroSQLiteDriver, dbName, entities: [Note] })
  }

  function seedNote(name: string, id: number, location?: string): void {
    const database = open({ name, location })
    try {
      database.execute('CREATE TABLE note (id INTEGER PRIMARY KEY)')
      database.execute('INSERT INTO note VALUES (?)', [id])
    } finally {
      database.close()
    }
  }

  afterEach(() => {
    beforeClose = undefined
    beforeExecute = undefined
    resetAllDatabases()
  })

  for (const pauseAt of ['hook', 'handoff']) {
    test(`rejects close during first-query ${pauseAt} and lets queued callers finish`, async (t) => {
      const name = `initialization-${pauseAt}.db`
      const started = Promise.withResolvers<void>()
      const resume = Promise.withResolvers<void>()
      const pause = async () => {
        started.resolve()
        await resume.promise
      }
      const orm = new MikroORM({
        driver: NitroSQLiteDriver,
        dbName: name,
        entities: [Note],
        onCreateConnection: pauseAt === 'hook' ? pause : undefined,
      })
      const connection = orm.em.getConnection()
      if (pauseAt === 'handoff') {
        const acquire = GenericSqliteDriver.prototype.acquireConnection
        t.mock.method(
          GenericSqliteDriver.prototype,
          'acquireConnection',
          async function (this: GenericSqliteDriver) {
            await pause()
            return acquire.call(this)
          },
          { times: 1 },
        )
      }
      const client = connection.getClient()
      const queries = [
        client.executeQuery(CompiledQuery.raw('select 42 as value')),
        client.executeQuery(CompiledQuery.raw('select 73 as value')),
      ]
      const result = Promise.all(queries)
      // Attach before attempting close so the regression cannot cause an unhandled rejection.
      void result.catch(() => {})
      try {
        await started.promise
        const closing = assert.rejects(connection.close(), /busy/)
        resume.resolve()
        await closing
        assert.deepEqual(
          (await result).map((query) => query.rows),
          [[{ value: 42 }], [{ value: 73 }]],
        )
      } finally {
        resume.resolve()
        await Promise.allSettled(queries)
        await orm.close()
      }
      open({ name }).delete()
    })
  }

  for (const shouldRetry of [false, true]) {
    test(`releases failed initialization for ${shouldRetry ? 'retry' : 'close'} without leaking a handle`, async () => {
      const name = 'failed-initialization.db'
      const started = Promise.withResolvers<void>()
      const resume = Promise.withResolvers<void>()
      const hookError = new Error('connection setup failed')
      let shouldFail = true
      let closeCalls = 0
      beforeClose = () => {
        closeCalls++
      }
      const orm = new MikroORM({
        driver: NitroSQLiteDriver,
        dbName: name,
        entities: [Note],
        onCreateConnection: async () => {
          if (!shouldFail) return
          started.resolve()
          await resume.promise
          throw hookError
        },
      })
      const connection = orm.em.getConnection()
      const client = connection.getClient()
      const queries = [1, 2].map((value) =>
        assert.rejects(
          client.executeQuery(CompiledQuery.raw(`select ${value}`)),
          (error) => error === hookError,
        ),
      )
      try {
        await started.promise
        await assert.rejects(connection.close(), /busy/)
        resume.resolve()
        await Promise.all(queries)
        assert.equal(closeCalls, 2)
        if (shouldRetry) {
          shouldFail = false
          assert.deepEqual(
            (await client.executeQuery(CompiledQuery.raw('select 42 as value')))
              .rows,
            [{ value: 42 }],
          )
        }
      } finally {
        resume.resolve()
        await Promise.allSettled(queries)
        await orm.close()
      }
      assert.equal(closeCalls, shouldRetry ? 3 : 2)
      open({ name }).delete()
    })
  }

  for (const shouldQuery of [false, true]) {
    test(`can ${shouldQuery ? 'query' : 'close'} after aborting the first caller during initialization`, async () => {
      const name = 'aborted-initialization.db'
      const started = Promise.withResolvers<void>()
      const resume = Promise.withResolvers<void>()
      const finished = Promise.withResolvers<void>()
      const controller = new AbortController()
      let hookCalls = 0
      let closeCalls = 0
      beforeClose = () => {
        closeCalls++
      }
      const orm = new MikroORM({
        driver: NitroSQLiteDriver,
        dbName: name,
        entities: [Note],
        onCreateConnection: async (
          _connection,
          options?: AbortableOperationOptions,
        ) => {
          assert.equal(options?.signal, controller.signal)
          hookCalls++
          started.resolve()
          await resume.promise
          finished.resolve()
        },
      })
      const connection = orm.em.getConnection()
      const client = connection.getClient()
      const query = assert.rejects(
        client
          .connection()
          .execute(
            (connection) =>
              connection.executeQuery(CompiledQuery.raw('select 42')),
            { signal: controller.signal },
          ),
        { name: 'AbortError' },
      )
      let queued: Promise<QueryResult<unknown>> | undefined
      try {
        await started.promise
        controller.abort()
        await query
        await assert.rejects(connection.close(), /busy/)
        if (shouldQuery)
          queued = client.executeQuery(CompiledQuery.raw('select 73 as value'))
        resume.resolve()
        await finished.promise
        if (queued) assert.deepEqual((await queued).rows, [{ value: 73 }])
        // Kysely releases a late acquisition in the background after abort.
        await new Promise<void>((resolve) => setImmediate(resolve))
        await connection.close()
        assert.equal(hookCalls, 1)
        assert.equal(closeCalls, 1)
      } finally {
        resume.resolve()
        await Promise.allSettled([query, queued])
        await orm.close()
      }
      open({ name }).delete()
    })
  }

  test('skips cancelled queued setup after a failed initialization and advances to live work', async () => {
    const started = Promise.withResolvers<void>()
    const resume = Promise.withResolvers<void>()
    const hookError = new Error('first setup failed')
    const controllers = [new AbortController(), new AbortController()]
    let hookCalls = 0
    let cancelledHookCalls = 0
    const orm = new MikroORM({
      driver: NitroSQLiteDriver,
      dbName: 'cancelled-queued-setup.db',
      entities: [Note],
      onCreateConnection: async (
        _connection,
        options?: AbortableOperationOptions,
      ) => {
        hookCalls++
        if (options?.signal?.aborted) cancelledHookCalls++
        if (hookCalls !== 1) return
        started.resolve()
        await resume.promise
        throw hookError
      },
    })
    const connection = orm.em.getConnection()
    const client = connection.getClient()
    const first = assert.rejects(
      client.executeQuery(CompiledQuery.raw('SELECT 1')),
      (error) => error === hookError,
    )
    const queued: Promise<unknown>[] = []
    try {
      await started.promise
      for (const controller of controllers) {
        // Hermes supports aborted/reason but does not require throwIfAborted.
        Object.defineProperty(controller.signal, 'throwIfAborted', {
          value: undefined,
        })
        queued.push(
          assert.rejects(
            client
              .connection()
              .execute(
                (lease) => lease.executeQuery(CompiledQuery.raw('SELECT 2')),
                { signal: controller.signal },
              ),
            { name: 'AbortError' },
          ),
        )
      }
      // Let both acquisitions join the driver's queue before cancelling them.
      await new Promise<void>((resolve) => setImmediate(resolve))
      for (const controller of controllers) controller.abort()
      await Promise.all(queued)
      const live = client.executeQuery(CompiledQuery.raw('SELECT 42 AS value'))
      queued.push(live)
      await assert.rejects(connection.close(), /busy/)
      resume.resolve()
      await first
      assert.deepEqual((await live).rows, [{ value: 42 }])
      assert.equal(cancelledHookCalls, 0)
      assert.equal(hookCalls, 2)
      await connection.close()
    } finally {
      resume.resolve()
      await Promise.allSettled([first, ...queued])
      await orm.close()
    }
  })

  test('awaits the Kysely connection hook once per handle and runs it again after reconnect', async () => {
    let hookCalls = 0
    const orm = new MikroORM({
      driver: NitroSQLiteDriver,
      dbName: 'connection-hook.db',
      entities: [Note],
      onCreateConnection: async (connection) => {
        hookCalls++
        await setBusyTimeout(connection, 42)
      },
    })

    try {
      const connection = orm.em.getConnection()
      assert.equal(hookCalls, 0)
      assert.deepEqual(await connection.execute('pragma busy_timeout'), [
        { timeout: 42 },
      ])
      await connection.execute('select 1')
      assert.equal(hookCalls, 1)

      await orm.reconnect()
      assert.deepEqual(await connection.execute('pragma busy_timeout'), [
        { timeout: 42 },
      ])
      assert.equal(hookCalls, 2)
    } finally {
      await orm.close()
    }
  })

  test('keeps the replica hook through reconnect and retries failed setup', async () => {
    const hookError = new Error('replica setup failed')
    let failReplicaSetup = false
    let replicaHookCalls = 0
    const orm = new MikroORM({
      driver: NitroSQLiteDriver,
      dbName: 'replica-hook.db',
      entities: [Note],
      onCreateConnection: (connection) => setBusyTimeout(connection, 42),
      replicas: [
        {
          name: 'reader',
          onCreateConnection: async (connection) => {
            replicaHookCalls++
            if (failReplicaSetup) throw hookError
            await setBusyTimeout(connection, 73)
          },
        },
      ],
    })

    try {
      await orm.connect()
      const reader = orm.em.getConnection('read')
      const writer = orm.em.getConnection('write')
      assert.deepEqual(await reader.execute('pragma busy_timeout'), [
        { timeout: 73 },
      ])

      await orm.reconnect({
        onCreateConnection: (connection) => setBusyTimeout(connection, 52),
      })
      assert.deepEqual(await reader.execute('pragma busy_timeout'), [
        { timeout: 73 },
      ])
      assert.deepEqual(await writer.execute('pragma busy_timeout'), [
        { timeout: 52 },
      ])

      failReplicaSetup = true
      await assert.rejects(orm.reconnect(), (error) => error === hookError)
      failReplicaSetup = false
      await orm.reconnect()
      assert.deepEqual(await reader.execute('pragma busy_timeout'), [
        { timeout: 73 },
      ])
      assert.equal(replicaHookCalls, 4)
    } finally {
      await orm.close()
    }
  })

  test('uses the current default on replicas without a hook after reconnect', async () => {
    const orm = new MikroORM({
      driver: NitroSQLiteDriver,
      dbName: 'replica-default-hook.db',
      entities: [Note],
      onCreateConnection: (connection) => setBusyTimeout(connection, 42),
      replicas: [{ name: 'reader' }],
    })

    try {
      await orm.connect()
      const reader = orm.em.getConnection('read')
      assert.deepEqual(await reader.execute('pragma busy_timeout'), [
        { timeout: 42 },
      ])
      await orm.reconnect({
        onCreateConnection: (connection) => setBusyTimeout(connection, 52),
      })
      assert.deepEqual(await reader.execute('pragma busy_timeout'), [
        { timeout: 52 },
      ])
    } finally {
      await orm.close()
    }
  })

  test('opens the explicit replica database before and after reconnect', async () => {
    seedNote('writer.db', 1)
    seedNote('reader.db', 2)
    seedNote('new-writer.db', 3)
    const orm = new MikroORM({
      driver: NitroSQLiteDriver,
      dbName: 'writer.db',
      entities: [Note],
      replicas: [{ name: 'reader', dbName: 'reader.db' }],
    })

    try {
      const reader = orm.em.getConnection('read')
      const writer = orm.em.getConnection('write')
      const read = 'SELECT id FROM note'
      assert.deepEqual(await reader.execute(read), [{ id: 2 }])
      assert.deepEqual(await writer.execute(read), [{ id: 1 }])

      await orm.reconnect({ dbName: 'new-writer.db' })
      assert.deepEqual(await reader.execute(read), [{ id: 2 }])
      assert.deepEqual(await writer.execute(read), [{ id: 3 }])
    } finally {
      await orm.close()
    }
  })

  test('keeps explicit read-only replica options across reconnect and failed setup', async () => {
    const dbName = 'replica-location.db'
    seedNote(dbName, 1, 'writer')
    seedNote(dbName, 2, 'reader')
    seedNote(dbName, 3, 'new-writer')
    const hookError = new Error('replica setup failed')
    let shouldFailHook = false
    const orm = new MikroORM({
      driver: NitroSQLiteDriver,
      dbName,
      entities: [Note],
      driverOptions: { location: 'writer' },
      replicas: [
        {
          name: 'reader',
          driverOptions: () => ({ location: 'reader', readOnly: true }),
          onCreateConnection: async () => {
            if (shouldFailHook) throw hookError
          },
        },
      ],
    })

    try {
      const reader = orm.em.getConnection('read')
      const read = 'SELECT id FROM note'
      assert.deepEqual(await reader.execute(read), [{ id: 2 }])
      await assert.rejects(
        reader.execute('INSERT INTO note VALUES (4)'),
        /readonly/,
      )

      shouldFailHook = true
      await assert.rejects(
        orm.reconnect({ driverOptions: { location: 'new-writer' } }),
        (error) => error === hookError,
      )
      shouldFailHook = false
      assert.deepEqual(await reader.execute(read), [{ id: 2 }])
      await assert.rejects(
        reader.execute('INSERT INTO note VALUES (4)'),
        /readonly/,
      )
      assert.deepEqual(await orm.em.getConnection('write').execute(read), [
        { id: 3 },
      ])
    } finally {
      await orm.close()
    }
  })

  test('replicas without overrides use the current database name and options', async () => {
    seedNote('original.db', 1, 'original')
    seedNote('current.db', 2, 'current')
    seedNote('reconnected.db', 3, 'reconnected')
    const orm = new MikroORM({
      driver: NitroSQLiteDriver,
      dbName: 'original.db',
      driverOptions: { location: 'original' },
      entities: [Note],
      replicas: [{ name: 'reader' }],
    })

    try {
      const reader = orm.em.getConnection('read')
      const read = 'SELECT id FROM note'
      orm.config.set('dbName', 'current.db')
      orm.config.set('driverOptions', { location: 'current' })
      assert.deepEqual(await reader.execute(read), [{ id: 2 }])

      await orm.reconnect({
        dbName: 'reconnected.db',
        driverOptions: { location: 'reconnected' },
      })
      assert.deepEqual(await reader.execute(read), [{ id: 3 }])
      assert.deepEqual(await orm.em.getConnection('write').execute(read), [
        { id: 3 },
      ])
    } finally {
      await orm.close()
    }
  })

  test('restores a SQLite dump with triggers, comments, and quoted semicolons', async () => {
    const orm = createOrm('dump.db')
    const reference = new BetterSqlite3(':memory:')
    const dump = [
      '-- sqlite3 .dump; first line',
      'PRAGMA foreign_keys=OFF;',
      'BEGIN TRANSACTION;',
      'CREATE TABLE "note;table"([text;value] TEXT);',
      'CREATE TABLE audit(message TEXT);',
      'CREATE VIRTUAL TABLE search USING fts3(content; extra);',
      '\uFEFFCrEaTe TEMPORARY TRIGGER `audit;trigger` AFTER INSERT ON "note;table"',
      'BEGIN',
      "  INSERT INTO audit VALUES (CASE WHEN new.[text;value] IS NULL THEN 'empty' ELSE new.[text;value] END);",
      "  /* ; END; */ INSERT INTO audit VALUES ('the ''second''; entry');",
      'END; -- ; END;',
      'INSERT INTO "note;table" VALUES (\'a; b\');',
      "INSERT INTO search VALUES ('hello; there');",
      'COMMIT;;;',
      'INSERT INTO "note;table" VALUES (\'line\nbreak; c\')',
      '/* trailing; comment */',
    ].join('\n')

    try {
      reference.exec(dump)
      const connection = orm.em.getConnection()
      await connection.executeDump(dump)
      await connection.executeDump('; -- empty;\n /* empty; */')
      for (const sql of [
        'SELECT * FROM "note;table"',
        'SELECT * FROM audit',
        'SELECT * FROM search',
      ]) {
        assert.deepEqual(
          await connection.execute(sql),
          reference.prepare(sql).all(),
        )
      }
      await assert.rejects(
        connection.execute(
          "INSERT INTO audit VALUES ('must not run'); SELECT 1",
        ),
        /more than one statement/i,
      )
      assert.deepEqual(
        await connection.execute('SELECT * FROM audit'),
        reference.prepare('SELECT * FROM audit').all(),
      )
    } finally {
      reference.close()
      await orm.close()
    }
  })

  test('rolls back a failed dump before queued work acquires the connection', async () => {
    const orm = createOrm('failed-dump.db')
    const connection = orm.em.getConnection()
    const started = Promise.withResolvers<void>()
    const resume = Promise.withResolvers<void>()
    const read = 'SELECT id FROM note ORDER BY id'

    try {
      await orm.schema.create()
      beforeExecute = (sql) => {
        if (!sql.includes('SELECT * FROM missing')) return
        started.resolve()
        return resume.promise
      }
      const failure = assert.rejects(
        connection.executeDump(
          'INSERT INTO note VALUES (1); BEGIN; INSERT INTO note VALUES (3); COMMIT; BEGIN; INSERT INTO note VALUES (2); SELECT * FROM missing; INSERT INTO note VALUES (5); COMMIT;',
        ),
        /no such table: missing/,
      )
      await started.promise
      const outside = connection.execute(read)
      resume.resolve()
      await failure
      assert.deepEqual(await outside, [{ id: 1 }, { id: 3 }])

      await connection.execute('INSERT INTO note VALUES (4)')
      const observer = open({
        name: 'failed-dump.db',
        connection: 'independent',
      })
      try {
        assert.deepEqual(observer.execute(read).results, [
          { id: 1 },
          { id: 3 },
          { id: 4 },
        ])
      } finally {
        observer.close()
      }
    } finally {
      resume.resolve()
      await orm.close()
    }
  })

  for (const previous of ['ON', 'OFF']) {
    for (const { name, sql, expectedIds } of [
      {
        name: 'without a transaction',
        sql: 'INSERT INTO note VALUES (2); SELECT * FROM missing;',
        expectedIds: [1, 2],
      },
      {
        name: 'with an unfinished transaction',
        sql: 'BEGIN; INSERT INTO note VALUES (2); SELECT 99 AS dump_checkpoint;',
        expectedIds: [1],
      },
      {
        name: 'with a failed transaction',
        sql: 'BEGIN; INSERT INTO note VALUES (2); SELECT * FROM missing; COMMIT;',
        expectedIds: [1],
      },
      {
        name: 'after a committed transaction',
        sql: 'BEGIN; INSERT INTO note VALUES (2); COMMIT; SELECT * FROM missing;',
        expectedIds: [1, 2],
      },
    ]) {
      test(`restores foreign_keys ${previous} after a rejected dump ${name} before queued work`, async () => {
        const orm = createOrm('dump-foreign-keys.db')
        const connection = orm.em.getConnection()
        const started = Promise.withResolvers<void>()
        const resume = Promise.withResolvers<void>()
        let queued: Promise<unknown> | undefined
        try {
          await orm.schema.create()
          await connection.execute(
            'CREATE TABLE entry (note_id INTEGER REFERENCES note(id))',
          )
          await connection.execute('INSERT INTO note VALUES (1)')
          await connection.execute(`PRAGMA foreign_keys = ${previous}`)
          beforeExecute = (sql) => {
            if (!sql.includes('missing') && !sql.includes('dump_checkpoint'))
              return
            started.resolve()
            return resume.promise
          }
          const rejected = assert.rejects(
            connection.executeDump(
              `PRAGMA foreign_keys = ${previous === 'ON' ? 'OFF' : 'ON'}; ${sql}`,
            ),
            /no such table: missing|unfinished transaction/,
          )
          assert.equal(
            await Promise.race([
              started.promise.then(() => 'paused'),
              rejected.then(() => 'rejected'),
            ]),
            'paused',
          )
          const insert = connection.execute('INSERT INTO entry VALUES (404)')
          queued =
            previous === 'ON'
              ? assert.rejects(insert, /FOREIGN KEY constraint failed/)
              : assert.doesNotReject(insert)
          resume.resolve()
          await Promise.all([rejected, queued])
          assert.deepEqual(
            await connection.execute('SELECT id FROM note ORDER BY id'),
            expectedIds.map((id) => ({ id })),
          )
        } finally {
          resume.resolve()
          await Promise.allSettled([queued])
          await orm.close()
        }
      })
    }

    test(`keeps successful dump settings when foreign_keys was ${previous}`, async () => {
      const orm = createOrm('successful-foreign-keys.db')
      const connection = orm.em.getConnection()
      try {
        await orm.schema.create()
        await connection.execute(
          'CREATE TABLE entry (note_id INTEGER REFERENCES note(id))',
        )
        await connection.execute(`PRAGMA foreign_keys = ${previous}`)
        await connection.executeDump(
          `PRAGMA foreign_keys = ${previous === 'ON' ? 'OFF' : 'ON'}; BEGIN; COMMIT;`,
        )
        const insert = connection.execute('INSERT INTO entry VALUES (404)')
        if (previous === 'ON') await assert.doesNotReject(insert)
        else await assert.rejects(insert, /FOREIGN KEY constraint failed/)
      } finally {
        await orm.close()
      }
    })

    test(`preserves caller-owned transactions and foreign_keys ${previous} on dump failure`, async () => {
      const orm = createOrm('caller-foreign-keys.db')
      const connection = orm.em.getConnection()
      try {
        await orm.schema.create()
        await connection.execute(
          'CREATE TABLE entry (note_id INTEGER REFERENCES note(id))',
        )
        await connection.execute(`PRAGMA foreign_keys = ${previous}`)
        await connection.execute('BEGIN')
        await connection.execute('INSERT INTO note VALUES (7)')
        await assert.rejects(
          connection.executeDump(
            `PRAGMA foreign_keys = ${previous === 'ON' ? 'OFF' : 'ON'}; SAVEPOINT nested; INSERT INTO note VALUES (8); SELECT * FROM missing;`,
          ),
          /no such table: missing/,
        )
        await connection.execute('ROLLBACK TO nested')
        await connection.execute('COMMIT')
        assert.deepEqual(await connection.execute('SELECT id FROM note'), [
          { id: 7 },
        ])
        const insert = connection.execute('INSERT INTO entry VALUES (404)')
        if (previous === 'ON')
          await assert.rejects(insert, /FOREIGN KEY constraint failed/)
        else await assert.doesNotReject(insert)
      } finally {
        await orm.close()
      }
    })
  }

  test('does not rewrite an unchanged foreign_keys setting after a failed dump', async () => {
    const orm = createOrm('unchanged-foreign-keys.db')
    const connection = orm.em.getConnection()
    try {
      await orm.schema.create()
      beforeExecute = async (sql) => {
        if (sql === 'PRAGMA foreign_keys = ON')
          throw new Error('unnecessary setter')
      }
      await assert.rejects(
        connection.executeDump('SELECT * FROM missing;'),
        /no such table: missing/,
      )
      assert.deepEqual(await connection.execute('PRAGMA foreign_keys'), [
        { foreign_keys: 1 },
      ])
      assert.deepEqual(await connection.execute('SELECT id FROM note'), [])
    } finally {
      await orm.close()
    }
  })

  for (const previous of ['ON', 'OFF']) {
    for (const [scope, sql, ids] of [
      ['before a transaction', 'SELECT * FROM missing;', [1]],
      [
        'autocommit',
        'INSERT INTO note VALUES (2); SELECT * FROM missing;',
        [1, 2],
      ],
      [
        'failed transaction',
        'BEGIN; INSERT INTO note VALUES (2); SELECT * FROM missing;',
        [1],
      ],
      [
        'unfinished transaction',
        'BEGIN; INSERT INTO note VALUES (2); SELECT 99 AS dump_checkpoint;',
        [1],
      ],
      [
        'committed transaction',
        'BEGIN; INSERT INTO note VALUES (2); COMMIT; SELECT * FROM missing;',
        [1, 2],
      ],
    ] as const) {
      test(`restores defer_foreign_keys ${previous} after a rejected ${scope} dump before queued work`, async () => {
        const orm = createOrm('rejected-deferred-dump.db')
        const connection = orm.em.getConnection()
        const started = Promise.withResolvers<void>()
        const resume = Promise.withResolvers<void>()
        let queued: Promise<unknown> | undefined
        let rejected: Promise<void> | undefined
        try {
          await orm.schema.create()
          await connection.execute(
            'CREATE TABLE entry (note_id REFERENCES note(id))',
          )
          await connection.execute('INSERT INTO note VALUES (1)')
          await connection.execute(`PRAGMA defer_foreign_keys = ${previous}`)
          beforeExecute = (statement) => {
            if (
              !statement.includes('missing') &&
              !statement.includes('dump_checkpoint')
            )
              return
            started.resolve()
            return resume.promise
          }
          rejected = assert.rejects(
            connection.executeDump(
              `PRAGMA defer_foreign_keys = ${previous === 'ON' ? 'OFF' : 'ON'}; PRAGMA busy_timeout = 37; ${sql}`,
            ),
            /no such table: missing|unfinished transaction/,
          )
          assert.equal(
            await Promise.race([
              started.promise.then(() => 'paused'),
              rejected.then(() => 'rejected'),
            ]),
            'paused',
          )
          queued = connection.execute('PRAGMA defer_foreign_keys')
          resume.resolve()
          await rejected
          assert.deepEqual(await queued, [
            { defer_foreign_keys: previous === 'ON' ? 1 : 0 },
          ])
          await connection.execute('BEGIN')
          const insert = connection.execute('INSERT INTO entry VALUES (404)')
          if (previous === 'ON') await assert.doesNotReject(insert)
          else await assert.rejects(insert, /FOREIGN KEY constraint failed/)
          await connection.execute('ROLLBACK')
          assert.deepEqual(
            await connection.execute('SELECT id FROM note ORDER BY id'),
            ids.map((id) => ({ id })),
          )
          assert.deepEqual(await connection.execute('PRAGMA busy_timeout'), [
            { timeout: 37 },
          ])
        } finally {
          resume.resolve()
          await Promise.allSettled([rejected, queued])
          await orm.close()
        }
      })
    }

    test(`keeps successful dump changes to defer_foreign_keys ${previous} for queued work`, async () => {
      const orm = createOrm('successful-deferred-dump.db')
      const connection = orm.em.getConnection()
      const started = Promise.withResolvers<void>()
      const resume = Promise.withResolvers<void>()
      let dump: Promise<void> | undefined
      let queued: Promise<unknown> | undefined
      try {
        await orm.schema.create()
        await connection.execute(`PRAGMA defer_foreign_keys = ${previous}`)
        beforeExecute = (sql) => {
          if (!sql.includes('dump_checkpoint')) return
          started.resolve()
          return resume.promise
        }
        dump = connection.executeDump(
          `BEGIN; INSERT INTO note VALUES (1); COMMIT; PRAGMA defer_foreign_keys = ${previous === 'ON' ? 'OFF' : 'ON'}; SELECT 99 AS dump_checkpoint;`,
        )
        assert.equal(
          await Promise.race([
            started.promise.then(() => 'paused'),
            dump.then(() => 'finished'),
          ]),
          'paused',
        )
        queued = connection.execute('PRAGMA defer_foreign_keys')
        resume.resolve()
        await dump
        assert.deepEqual(await queued, [
          { defer_foreign_keys: previous === 'ON' ? 0 : 1 },
        ])
        assert.deepEqual(await connection.execute('SELECT id FROM note'), [
          { id: 1 },
        ])
      } finally {
        resume.resolve()
        await Promise.allSettled([dump, queued])
        await orm.close()
      }
    })

    test(`restores defer_foreign_keys ${previous} in a caller transaction without violations`, async () => {
      const orm = createOrm('caller-deferred-dump.db')
      const connection = orm.em.getConnection()
      try {
        await orm.schema.create()
        await connection.execute('BEGIN')
        await connection.execute('INSERT INTO note VALUES (1)')
        await connection.execute(`PRAGMA defer_foreign_keys = ${previous}`)
        await assert.rejects(
          connection.executeDump(
            `SAVEPOINT nested; PRAGMA defer_foreign_keys = ${previous === 'ON' ? 'OFF' : 'ON'}; INSERT INTO note VALUES (2); SELECT * FROM missing;`,
          ),
          /no such table: missing/,
        )
        assert.deepEqual(
          await connection.execute('PRAGMA defer_foreign_keys'),
          [{ defer_foreign_keys: previous === 'ON' ? 1 : 0 }],
        )
        await connection.execute('ROLLBACK TO nested')
        await connection.execute('COMMIT')
        assert.deepEqual(await connection.execute('SELECT id FROM note'), [
          { id: 1 },
        ])
      } finally {
        await orm.close()
      }
    })
  }

  for (const failure of ['error', 'ignored']) {
    test(`blocks queued work when defer_foreign_keys restoration is ${failure}`, async () => {
      const orm = createOrm('deferred-restoration-failure.db')
      const connection = orm.em.getConnection()
      let attemptedRestore = false
      try {
        await orm.schema.create()
        await connection.execute('PRAGMA defer_foreign_keys = ON')
        beforeExecute = async (sql, database) => {
          if (sql === 'PRAGMA defer_foreign_keys = ON') {
            attemptedRestore = true
            if (failure === 'error')
              throw new Error('injected restoration failure')
          }
          if (
            failure === 'ignored' &&
            attemptedRestore &&
            sql === 'PRAGMA defer_foreign_keys'
          ) {
            database.execute('PRAGMA defer_foreign_keys = OFF')
          }
        }
        await assert.rejects(
          connection.executeDump(
            'PRAGMA defer_foreign_keys = OFF; SELECT * FROM missing;',
          ),
          /no such table: missing/,
        )
        assert.equal(attemptedRestore, true)
        await assert.rejects(
          connection.execute('SELECT id FROM note'),
          /failed dump foreign-key restoration/,
        )
        beforeExecute = undefined
        await orm.reconnect()
        assert.deepEqual(await connection.execute('SELECT id FROM note'), [])
      } finally {
        await orm.close()
      }
    })
  }

  test('queues an outside dump behind a managed transaction on the shared driver connection', async () => {
    const name = 'managed-transaction-dump.db'
    const orm = createOrm(name)
    const connection = orm.em.getConnection()
    const started = Promise.withResolvers<void>()
    const resume = Promise.withResolvers<void>()
    let transaction: Promise<unknown> | undefined
    let dump: Promise<void> | undefined
    try {
      await orm.schema.create()
      beforeExecute = async (sql) => {
        if (!sql.includes('VALUES (2)')) return
        const observer = open({ name, connection: 'independent' })
        try {
          assert.deepEqual(observer.execute('SELECT id FROM note').results, [
            { id: 1 },
          ])
        } finally {
          observer.close()
        }
      }
      transaction = orm.em.fork().transactional(async (em) => {
        assert.equal(em.getConnection(), connection)
        await em.execute('INSERT INTO note VALUES (1)')
        started.resolve()
        await resume.promise
      })
      assert.equal(
        await Promise.race([
          started.promise.then(() => 'paused'),
          transaction.then(() => 'finished'),
        ]),
        'paused',
      )
      dump = connection.executeDump('INSERT INTO note VALUES (2);')
      await new Promise<void>((resolve) => setImmediate(resolve))
      await assert.rejects(orm.close(), /busy/)
      resume.resolve()
      await Promise.all([transaction, dump])
      assert.deepEqual(
        await connection.execute('SELECT id FROM note ORDER BY id'),
        [{ id: 1 }, { id: 2 }],
      )
    } finally {
      resume.resolve()
      await Promise.allSettled([transaction, dump])
      await orm.close()
    }
  })

  for (const schema of ['main', 'temp', 'other"db']) {
    for (const previous of ['OFF', 'ON']) {
      test(`blocks unsafe deferral restoration from ${previous} in a caller transaction with unresolved ${schema} violations`, async () => {
        const orm = createOrm('unsafe-deferred-dump.db')
        const connection = orm.em.getConnection()
        const started = Promise.withResolvers<void>()
        const resume = Promise.withResolvers<void>()
        const quotedSchema = `"${schema.replaceAll('"', '""')}"`
        let native: Parameters<NonNullable<typeof beforeExecute>>[1] | undefined
        let rejected: Promise<void> | undefined
        let queued: Promise<unknown> | undefined
        try {
          await orm.schema.create()
          await connection.execute('INSERT INTO main.note VALUES (1)')
          if (schema === 'other"db')
            await connection.execute(`ATTACH ':memory:' AS ${quotedSchema}`)
          if (schema !== 'main')
            await connection.execute(
              `CREATE TABLE ${quotedSchema}.note (id INTEGER PRIMARY KEY)`,
            )
          await connection.execute(
            `CREATE TABLE ${quotedSchema}.entry (note_id REFERENCES note(id))`,
          )
          await connection.execute('BEGIN')
          await connection.execute('INSERT INTO main.note VALUES (2)')
          if (previous === 'ON') {
            await connection.execute('PRAGMA defer_foreign_keys = ON')
            await connection.execute(
              `INSERT INTO ${quotedSchema}.entry VALUES (404)`,
            )
          }
          beforeExecute = (sql, database) => {
            if (!sql.includes('missing')) return
            native = database
            started.resolve()
            return resume.promise
          }
          rejected = assert.rejects(
            connection.executeDump(
              previous === 'OFF'
                ? `PRAGMA defer_foreign_keys = ON; INSERT INTO ${quotedSchema}.entry VALUES (404); SELECT * FROM missing;`
                : 'PRAGMA defer_foreign_keys = OFF; SELECT * FROM missing;',
            ),
            /no such table: missing/,
          )
          assert.equal(
            await Promise.race([
              started.promise.then(() => 'paused'),
              rejected.then(() => 'rejected'),
            ]),
            'paused',
          )
          queued = assert.rejects(
            connection.execute('SELECT id FROM note'),
            /failed dump foreign-key restoration/,
          )
          resume.resolve()
          await Promise.all([rejected, queued])
          assert.ok(native)
          const retainedNative = native
          assert.deepEqual(
            native.execute('PRAGMA defer_foreign_keys').results,
            [{ defer_foreign_keys: previous === 'OFF' ? 1 : 0 }],
          )
          if (previous === 'OFF')
            assert.throws(
              () => retainedNative.execute('COMMIT'),
              /FOREIGN KEY constraint failed/,
            )
          assert.deepEqual(
            native.execute('SELECT id FROM main.note ORDER BY id').results,
            [{ id: 1 }, { id: 2 }],
          )
          native.execute('ROLLBACK')
          beforeExecute = undefined
          await orm.reconnect()
          assert.deepEqual(await connection.execute('SELECT id FROM note'), [
            { id: 1 },
          ])
        } finally {
          resume.resolve()
          await Promise.allSettled([rejected, queued])
          await orm.close()
        }
      })
    }
  }

  for (const failure of ['error', 'ignored']) {
    test(`preserves the SQL error and blocks queued work when foreign-key restoration is ${failure}`, async () => {
      const orm = createOrm('foreign-key-restoration-failure.db')
      const connection = orm.em.getConnection()
      const started = Promise.withResolvers<void>()
      const resume = Promise.withResolvers<void>()
      try {
        await orm.schema.create()
        await connection.execute(
          'CREATE TABLE entry (note_id INTEGER REFERENCES note(id))',
        )
        beforeExecute = async (sql, database) => {
          if (sql !== 'PRAGMA foreign_keys = ON') return
          started.resolve()
          await resume.promise
          if (failure === 'error')
            throw new Error('injected restoration failure')
          database.execute('BEGIN')
        }
        const rejected = assert.rejects(
          connection.executeDump(
            'PRAGMA foreign_keys = OFF; INSERT INTO note VALUES (1); SELECT * FROM missing;',
          ),
          /no such table: missing/,
        )
        assert.equal(
          await Promise.race([
            started.promise.then(() => 'paused'),
            rejected.then(() => 'rejected'),
          ]),
          'paused',
        )
        const queued = assert.rejects(
          connection.execute('INSERT INTO entry VALUES (404)'),
          /failed dump foreign-key restoration/,
        )
        resume.resolve()
        await Promise.all([rejected, queued])
        await assert.rejects(
          connection.execute('SELECT id FROM note'),
          /failed dump foreign-key restoration/,
        )
        beforeExecute = undefined
        await orm.reconnect()
        assert.deepEqual(await connection.execute('SELECT id FROM note'), [
          { id: 1 },
        ])
        await assert.rejects(
          connection.execute('INSERT INTO entry VALUES (404)'),
          /FOREIGN KEY constraint failed/,
        )
      } finally {
        resume.resolve()
        await orm.close()
      }
    })
  }

  for (const start of ['BEGIN', 'SAVEPOINT unfinished']) {
    test(`rejects an unfinished ${start} and rolls it back before queued work`, async () => {
      const name = 'unfinished-dump.db'
      const orm = createOrm(name)
      const connection = orm.em.getConnection()
      const started = Promise.withResolvers<void>()
      const resume = Promise.withResolvers<void>()
      const read = 'SELECT id FROM note ORDER BY id'
      let waitingQuery: Promise<unknown> | undefined

      try {
        await orm.schema.create()
        beforeExecute = (sql) => {
          if (!sql.includes('VALUES (2)')) return
          started.resolve()
          return resume.promise
        }
        const dump = connection.executeDump(
          `BEGIN; INSERT INTO note VALUES (1); COMMIT; ${start}; INSERT INTO note VALUES (2);`,
        )
        const rejected = assert.rejects(dump, /unfinished transaction/)
        assert.equal(
          await Promise.race([
            started.promise.then(() => 'paused'),
            rejected.then(() => 'rejected'),
          ]),
          'paused',
        )
        waitingQuery = connection.execute('INSERT INTO note VALUES (3)')
        resume.resolve()
        await Promise.all([rejected, waitingQuery])

        const observer = open({ name, connection: 'independent' })
        try {
          assert.deepEqual(observer.execute(read).results, [
            { id: 1 },
            { id: 3 },
          ])
        } finally {
          observer.close()
        }
      } finally {
        resume.resolve()
        await Promise.allSettled([waitingQuery])
        await orm.close()
      }
    })
  }

  test('rejects a dump containing NUL before running SQL', async () => {
    const orm = createOrm('nul-dump.db')
    const connection = orm.em.getConnection()
    try {
      await orm.schema.create()
      const dump =
        'INSERT INTO note VALUES (1); BEGIN; INSERT INTO note VALUES (2);\0COMMIT;'
      await assert.rejects(connection.executeDump(dump), /NUL/)
      assert.deepEqual(await connection.execute('SELECT id FROM note'), [])
    } finally {
      await orm.close()
    }
  })

  test('leaves a caller-owned transaction and savepoint open after a successful dump', async () => {
    const orm = createOrm('caller-savepoint.db')
    const connection = orm.em.getConnection()
    try {
      await orm.schema.create()
      await connection.execute('BEGIN')
      await connection.execute('INSERT INTO note VALUES (1)')
      await connection.executeDump(
        'SAVEPOINT nested; INSERT INTO note VALUES (2);',
      )
      await connection.execute('ROLLBACK TO nested')
      await connection.execute('COMMIT')
      assert.deepEqual(await connection.execute('SELECT id FROM note'), [
        { id: 1 },
      ])
    } finally {
      await orm.close()
    }
  })

  test('rejects streaming and releases the connection for ordinary queries', async () => {
    const name = 'streaming.db'
    seedNote(name, 1)
    const orm = createOrm(name)
    const em = orm.em.fork()
    try {
      const stream = em.stream(Note)
      await assert.rejects(stream.next(), /streamQuery\(\) is not supported/)
      assert.deepEqual(
        await em.getConnection().execute('SELECT id FROM note'),
        [{ id: 1 }],
      )
    } finally {
      await orm.close()
    }
  })

  test('identifies unsupported raw query parameter types without exposing their values', async () => {
    const orm = createOrm('raw-parameters.db')
    try {
      const client = orm.em.getKysely()
      for (const [type, value] of [
        ['Date', new Date('2026-03-19T13:02:54.000Z')],
        ['bigint', 9007199254740993n],
      ]) {
        await assert.rejects(
          client.executeQuery(CompiledQuery.raw('SELECT ? AS value', [value])),
          {
            name: 'TypeError',
            message: `Unsupported Nitro SQLite query parameter type: ${type}`,
          },
        )
      }
    } finally {
      await orm.close()
    }
  })

  test('preserves a caller-owned transaction after a failed dump', async () => {
    const orm = createOrm('caller-transaction.db')
    const connection = orm.em.getConnection()
    try {
      await orm.schema.create()
      await connection.execute('BEGIN')
      await connection.execute('INSERT INTO note VALUES (1)')
      await assert.rejects(
        connection.executeDump('BEGIN; INSERT INTO note VALUES (2); COMMIT;'),
        /cannot start a transaction within a transaction/,
      )
      await assert.rejects(
        connection.executeDump(
          'SAVEPOINT nested; INSERT INTO note VALUES (2); SELECT * FROM missing;',
        ),
        /no such table: missing/,
      )

      await connection.execute('ROLLBACK TO nested')
      await connection.execute('COMMIT')
      assert.deepEqual(await connection.execute('SELECT id FROM note'), [
        { id: 1 },
      ])
    } finally {
      await orm.close()
    }
  })

  test('rolls back an outermost savepoint left open by a failed dump', async () => {
    const orm = createOrm('dump-savepoint.db')
    const connection = orm.em.getConnection()
    try {
      await orm.schema.create()
      await assert.rejects(
        connection.executeDump(
          '/* SAVEPOINT fake */ SAVEPOINT "outer; name"; INSERT INTO note VALUES (1); SELECT * FROM missing;',
        ),
        /no such table: missing/,
      )
      assert.deepEqual(await connection.execute('SELECT id FROM note'), [])
    } finally {
      await orm.close()
    }
  })

  test('preserves deferred foreign keys when a dump opens and releases a savepoint', async () => {
    const orm = createOrm('dump-deferred-foreign-keys.db')
    const connection = orm.em.getConnection()
    try {
      await orm.schema.create()
      await connection.execute(
        'CREATE TABLE entry (note_id INTEGER REFERENCES note(id))',
      )
      await connection.execute('PRAGMA defer_foreign_keys = ON')
      await connection.executeDump(
        'SAVEPOINT restore; INSERT INTO entry VALUES (1); INSERT INTO note VALUES (1); RELEASE restore;',
      )
      assert.deepEqual(await connection.execute('SELECT note_id FROM entry'), [
        { note_id: 1 },
      ])
    } finally {
      await orm.close()
    }
  })

  test('preserves deferred foreign keys set after a completed dump transaction', async () => {
    const orm = createOrm('dump-after-commit.db')
    const connection = orm.em.getConnection()
    try {
      await connection.executeDump(
        'BEGIN; COMMIT; PRAGMA defer_foreign_keys = ON;',
      )
      assert.deepEqual(await connection.execute('PRAGMA defer_foreign_keys'), [
        { defer_foreign_keys: 1 },
      ])
    } finally {
      await orm.close()
    }
  })

  test('leaves the connection usable after SQLite automatically rolls back a failed dump', async () => {
    const orm = createOrm('dump-auto-rollback.db')
    const connection = orm.em.getConnection()
    try {
      await orm.schema.create()
      await assert.rejects(
        connection.executeDump(
          'BEGIN; INSERT INTO note VALUES (1); INSERT OR ROLLBACK INTO note VALUES (1); COMMIT;',
        ),
        /UNIQUE constraint failed/,
      )
      assert.deepEqual(await connection.execute('SELECT id FROM note'), [])
    } finally {
      await orm.close()
    }
  })

  test('preserves the dump error and blocks waiting queries if rollback fails', async () => {
    const orm = createOrm('dump-rollback-failure.db')
    const connection = orm.em.getConnection()
    const rollbackStarted = Promise.withResolvers<void>()
    const resume = Promise.withResolvers<void>()
    const read = 'SELECT id FROM note ORDER BY id'
    try {
      await orm.schema.create()
      beforeExecute = async (sql) => {
        if (sql === 'ROLLBACK') {
          rollbackStarted.resolve()
          await resume.promise
          throw new Error('injected rollback failure')
        }
      }
      const failedDump = assert.rejects(
        connection.executeDump(
          'INSERT INTO note VALUES (1); BEGIN; INSERT INTO note VALUES (2); SELECT * FROM missing;',
        ),
        /no such table: missing/,
      )
      await Promise.race([rollbackStarted.promise, failedDump])
      const waitingQuery = assert.rejects(
        connection.execute(read),
        /failed dump rollback/,
      )
      resume.resolve()
      await Promise.all([failedDump, waitingQuery])
      await assert.rejects(connection.execute(read), /failed dump rollback/)

      await orm.reconnect()
      assert.deepEqual(await connection.execute(read), [{ id: 1 }])
    } finally {
      resume.resolve()
      await orm.close()
    }
  })

  test('reserves the connection across a dump and rejects close until the queued work finishes', async () => {
    const orm = createOrm('concurrent-dump.db')
    const connection = orm.em.getConnection()
    const started = Promise.withResolvers<void>()
    const resume = Promise.withResolvers<void>()
    let dump: Promise<void> | undefined
    let outside: Promise<unknown> | undefined
    try {
      await orm.schema.create()
      beforeExecute = (sql) => {
        if (!sql.includes('VALUES (10)')) return
        started.resolve()
        return resume.promise
      }
      dump = connection.executeDump(
        'INSERT INTO note VALUES (10); INSERT INTO note VALUES (20);',
      )
      outside = started.promise.then(() =>
        connection.execute('SELECT id FROM note ORDER BY id'),
      )
      await Promise.race([started.promise, dump])
      await assert.rejects(orm.close(), /busy/)
      resume.resolve()
      await dump
      assert.deepEqual(await outside, [{ id: 10 }, { id: 20 }])
      await orm.close()
    } finally {
      resume.resolve()
      await Promise.allSettled([dump, outside])
      await orm.close()
    }
  })

  test('close can be retried after a pending ordinary query', async () => {
    const orm = createOrm('query-close.db')
    const connection = orm.em.getConnection()
    const started = Promise.withResolvers<void>()
    const resume = Promise.withResolvers<void>()
    let query: Promise<unknown> | undefined
    try {
      await orm.schema.create()
      beforeExecute = (sql) => {
        if (sql !== 'select 42 as value') return
        started.resolve()
        return resume.promise
      }
      query = connection.execute('select 42 as value')
      await started.promise
      await assert.rejects(orm.close(), /busy/)
      resume.resolve()
      assert.deepEqual(await query, [{ value: 42 }])
      await orm.close()
    } finally {
      resume.resolve()
      await Promise.allSettled([query])
      await orm.close()
    }
  })

  test('close leaves an idle transaction and its queued work on the same connection', async () => {
    const orm = createOrm('transaction-close.db')
    const connection = orm.em.getConnection()
    let transaction: Awaited<ReturnType<typeof connection.begin>> | undefined
    let outside: Promise<unknown> | undefined
    try {
      await orm.schema.create()
      transaction = await connection.begin()
      await connection.execute(
        'INSERT INTO note VALUES (7)',
        [],
        'run',
        transaction,
      )
      outside = connection.execute('INSERT INTO note VALUES (8)')
      await assert.rejects(orm.close(), /busy/)
      await connection.rollback(transaction)
      transaction = undefined
      await outside
      assert.deepEqual(await connection.execute('SELECT id FROM note'), [
        { id: 8 },
      ])
      await orm.close()
    } finally {
      if (transaction) await connection.rollback(transaction)
      await Promise.allSettled([outside])
      await orm.close()
    }
  })

  test('close propagates native errors and can be retried', async () => {
    const orm = createOrm('native-close-error.db')
    try {
      await orm.connect()
      const nativeError = new Error('native close failed')
      beforeClose = () => {
        throw nativeError
      }
      await assert.rejects(orm.close(), (error) => error === nativeError)
    } finally {
      beforeClose = undefined
      await orm.close()
    }
  })

  test('a closed, unused Kysely client cannot open a native handle', async () => {
    const name = 'closed-unused-client.db'
    const orm = createOrm(name)
    const connection = orm.em.getConnection()
    const client = connection.getClient()

    await connection.close()
    await assert.rejects(
      client.executeQuery(CompiledQuery.raw('select 1')),
      /closing/,
    )

    open({ name }).delete()
  })

  test('rejects close while Kysely hands the connection to queued work', async (t) => {
    const orm = createOrm('lease-handoff.db')
    const connection = orm.em.getConnection()
    const client = connection.getClient()
    const started = Promise.withResolvers<void>()
    const resume = Promise.withResolvers<void>()
    const closeAttempt = Promise.withResolvers<void>()
    let first: Promise<unknown> | undefined
    let next: Promise<QueryResult<unknown>> | undefined

    try {
      await orm.connect()
      let scheduleClose = true
      const release = GenericSqliteDriver.prototype.releaseConnection
      t.mock.method(
        GenericSqliteDriver.prototype,
        'releaseConnection',
        function (this: GenericSqliteDriver) {
          if (scheduleClose) {
            scheduleClose = false
            queueMicrotask(() =>
              queueMicrotask(() => {
                closeAttempt.resolve(connection.close())
              }),
            )
          }
          return release.call(this)
        },
      )

      first = client.connection().execute(async () => {
        started.resolve()
        await resume.promise
      })
      await started.promise
      next = client
        .connection()
        .execute(
          (connection) =>
            connection.executeQuery(CompiledQuery.raw('select 42 as value')),
          { signal: new AbortController().signal },
        )
      const result = Promise.all([
        first,
        next,
        assert.rejects(closeAttempt.promise, /busy/),
      ])
      resume.resolve()
      const [, query] = await result
      assert.deepEqual(query.rows, [{ value: 42 }])
    } finally {
      resume.resolve()
      await Promise.allSettled([first, next])
      await orm.close()
    }
  })

  test('releases the lease after acquisition fails so queued work and close can finish', async (t) => {
    const orm = createOrm('acquire-failure.db')
    const client = orm.em.getConnection().getClient()
    const failure = new Error('acquire failed')
    try {
      await orm.connect()
      t.mock.method(
        GenericSqliteDriver.prototype,
        'acquireConnection',
        async () => {
          throw failure
        },
        { times: 1 },
      )
      await Promise.all([
        assert.rejects(
          client.executeQuery(CompiledQuery.raw('select 1')),
          failure,
        ),
        assert.doesNotReject(
          client.executeQuery(CompiledQuery.raw('select 2')),
        ),
      ])
    } finally {
      await orm.close()
    }
  })
}
