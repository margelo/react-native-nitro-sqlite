import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
import { extname } from 'node:path'
import { afterEach, mock, test } from 'node:test'
import { defineEntity, MikroORM, p } from '@mikro-orm/sql'
import BetterSqlite3 from 'better-sqlite3'
import { CompiledQuery, type QueryResult } from 'kysely'
import { GenericSqliteDriver } from 'kysely-generic-sqlite'
const mockUrl = new URL(
  '../../react-native-nitro-sqlite/src/mock.ts',
  import.meta.url,
)
const packagesUrl = new URL('../../', import.meta.url).href

// Metro resolves extensionless TypeScript imports. Give Node the same source
// entry points and redirect the native module to the existing SQLite mock.
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === 'react-native-nitro-sqlite') {
      return nextResolve(mockUrl.href, context)
    }
    if (
      context.parentURL?.startsWith(packagesUrl) &&
      (specifier.startsWith('./') || specifier.startsWith('../')) &&
      extname(specifier) === ''
    ) {
      return nextResolve(`${specifier}.ts`, context)
    }
    return nextResolve(specifier, context)
  },
})

const { open, resetAllDatabases } = await import(
  '../../react-native-nitro-sqlite/src/mock.ts'
)

let beforeExecute: ((sql: string) => Promise<void> | undefined) | undefined
let beforeClose: (() => void) | undefined
mock.module(mockUrl, {
  exports: {
    open: (options: Parameters<typeof open>[0]) => {
      const database = open(options)
      const executeAsync: typeof database.executeAsync = async (
        sql,
        params,
      ) => {
        await beforeExecute?.(sql)
        return database.executeAsync(sql, params)
      }
      return {
        ...database,
        executeAsync,
        close: () => {
          beforeClose?.()
          database.close()
        },
      }
    },
  },
})
const { NitroSQLiteDriver } = await import('../src/index.ts')

async function setCacheSize(connection: unknown, size: number): Promise<void> {
  if (
    typeof connection !== 'object' ||
    connection === null ||
    !('executeQuery' in connection) ||
    typeof connection.executeQuery !== 'function'
  ) {
    throw new Error('Expected a Kysely connection')
  }
  await connection.executeQuery(
    CompiledQuery.raw(`pragma cache_size = ${size}`),
  )
}

const Note = defineEntity({
  name: 'Note',
  properties: { id: p.integer().primary() },
})

function createOrm(dbName: string) {
  return new MikroORM({ driver: NitroSQLiteDriver, dbName, entities: [Note] })
}

afterEach(() => {
  beforeClose = undefined
  beforeExecute = undefined
  resetAllDatabases()
})

test('awaits the Kysely connection hook once per handle and runs it again after reconnect', async () => {
  let hookCalls = 0
  const orm = new MikroORM({
    driver: NitroSQLiteDriver,
    dbName: 'connection-hook.db',
    entities: [Note],
    onCreateConnection: async (connection) => {
      hookCalls++
      await setCacheSize(connection, 42)
    },
  })

  try {
    const connection = orm.em.getConnection()
    assert.equal(hookCalls, 0)
    assert.deepEqual(await connection.execute('pragma cache_size'), [
      { cache_size: 42 },
    ])
    await connection.execute('select 1')
    assert.equal(hookCalls, 1)

    await orm.reconnect()
    assert.deepEqual(await connection.execute('pragma cache_size'), [
      { cache_size: 42 },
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
    onCreateConnection: (connection) => setCacheSize(connection, 42),
    replicas: [
      {
        name: 'reader',
        onCreateConnection: async (connection) => {
          replicaHookCalls++
          if (failReplicaSetup) throw hookError
          await setCacheSize(connection, 73)
        },
      },
    ],
  })

  try {
    await orm.connect()
    const reader = orm.em.getConnection('read')
    const writer = orm.em.getConnection('write')
    assert.deepEqual(await reader.execute('pragma cache_size'), [
      { cache_size: 73 },
    ])

    await orm.reconnect({
      onCreateConnection: (connection) => setCacheSize(connection, 52),
    })
    assert.deepEqual(await reader.execute('pragma cache_size'), [
      { cache_size: 73 },
    ])
    assert.deepEqual(await writer.execute('pragma cache_size'), [
      { cache_size: 52 },
    ])

    failReplicaSetup = true
    await assert.rejects(orm.reconnect(), (error) => error === hookError)
    failReplicaSetup = false
    await orm.reconnect()
    assert.deepEqual(await reader.execute('pragma cache_size'), [
      { cache_size: 73 },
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
    onCreateConnection: (connection) => setCacheSize(connection, 42),
    replicas: [{ name: 'reader' }],
  })

  try {
    await orm.connect()
    const reader = orm.em.getConnection('read')
    assert.deepEqual(await reader.execute('pragma cache_size'), [
      { cache_size: 42 },
    ])
    await orm.reconnect({
      onCreateConnection: (connection) => setCacheSize(connection, 52),
    })
    assert.deepEqual(await reader.execute('pragma cache_size'), [
      { cache_size: 52 },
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
      connection.execute("INSERT INTO audit VALUES ('must not run'); SELECT 1"),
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
    const observer = open({ name: 'failed-dump.db', connection: 'independent' })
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
      assert.doesNotReject(client.executeQuery(CompiledQuery.raw('select 2'))),
    ])
  } finally {
    await orm.close()
  }
})
