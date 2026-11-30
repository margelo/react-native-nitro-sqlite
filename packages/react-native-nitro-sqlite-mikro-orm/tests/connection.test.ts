import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
import { extname } from 'node:path'
import { afterEach, mock, test } from 'node:test'
import { defineEntity, MikroORM, p } from '@mikro-orm/sql'
import BetterSqlite3 from 'better-sqlite3'
import { CompiledQuery } from 'kysely'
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

test('prefers the replica connection hook over the ORM default', async () => {
  const orm = new MikroORM({
    driver: NitroSQLiteDriver,
    dbName: 'replica-hook.db',
    entities: [Note],
    onCreateConnection: (connection) => setCacheSize(connection, 42),
    replicas: [
      {
        name: 'reader',
        onCreateConnection: (connection) => setCacheSize(connection, 73),
      },
    ],
  })

  try {
    await orm.connect()
    assert.deepEqual(
      await orm.em.getConnection('write').execute('pragma cache_size'),
      [{ cache_size: 42 }],
    )
    assert.deepEqual(
      await orm.em.getConnection('read').execute('pragma cache_size'),
      [{ cache_size: 73 }],
    )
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

test('stops at a dump error and leaves explicit transaction control to SQLite', async () => {
  const orm = createOrm('failed-dump.db')
  const reference = new BetterSqlite3(':memory:')
  const connection = orm.em.getConnection()
  const read = 'SELECT id FROM note ORDER BY id'
  const dump =
    'INSERT INTO note VALUES (1); BEGIN; INSERT INTO note VALUES (2); SELECT * FROM missing; INSERT INTO note VALUES (3); COMMIT;'

  try {
    await orm.schema.create()
    reference.exec('CREATE TABLE note(id INTEGER PRIMARY KEY)')
    assert.throws(() => reference.exec(dump), /no such table: missing/)
    assert.equal(reference.inTransaction, true)
    await assert.rejects(connection.executeDump(dump), /no such table: missing/)
    assert.deepEqual(
      await connection.execute(read),
      reference.prepare(read).all(),
    )

    await connection.executeDump('ROLLBACK')
    reference.exec('ROLLBACK')
    assert.deepEqual(
      await connection.execute(read),
      reference.prepare(read).all(),
    )
  } finally {
    reference.close()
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
