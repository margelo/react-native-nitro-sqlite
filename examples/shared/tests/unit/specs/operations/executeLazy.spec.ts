import { NitroSQLite, open } from '@example-sqlite/core'
import { expect } from '../../common'
import { it } from '../../../TestApi'
import { TEST_DB_NAME, testDb } from '../../../db'

export default function registerExecuteLazyUnitTests() {
  it('keeps metadata and row access valid for an empty native result', () => {
    const query = 'SELECT 1 AS value WHERE 0'
    const eager = NitroSQLite.native.execute(TEST_DB_NAME, query)
    const lazy = NitroSQLite.native.executeLazy(TEST_DB_NAME, query)
    expect(lazy.metadata).toEqual(eager.metadata)
    expect(lazy.rows.length).toBe(0)
    expect(lazy.rows.item(0)).toBe(undefined)
    expect(lazy.rows.toArray()).toEqual([])
    expect(lazy.rows.toArray()).toEqual([])
  })

  it('caches native async rows by index without invoking inherited setters', async () => {
    const key = 'nitroSQLiteLazyTestValue'
    let setterCalls = 0
    // eslint-disable-next-line no-extend-native -- Exercise inherited column setters.
    Object.defineProperty(Object.prototype, key, {
      configurable: true,
      set(this: object, value: unknown) {
        if (typeof value === 'number') setterCalls++
        Object.defineProperty(this, key, {
          value,
          enumerable: true,
          writable: true,
          configurable: true,
        })
      },
    })

    try {
      const { rows } = await NitroSQLite.native.executeLazyAsync(
        TEST_DB_NAME,
        `WITH RECURSIVE seq(n) AS (
          VALUES (1) UNION ALL SELECT n + 1 FROM seq WHERE n < 600
        ) SELECT n AS ${key} FROM seq ORDER BY n`,
      )
      expect(rows.length).toBe(600)
      for (const index of [-1, 0.5, 600, NaN, Infinity]) {
        expect(rows.item(index)).toBe(undefined)
      }
      expect(setterCalls).toBe(0)
      const { item } = rows
      const last = item(599)
      expect(last).toEqual({ [key]: 600 })
      expect(rows.item(599)).toBe(last)
      expect(setterCalls).toBe(0)
      const all = rows.toArray()
      expect(setterCalls).toBe(0)
      expect(all[0]).toEqual({ [key]: 1 })
      expect(all[599]).toBe(last)
      expect(rows.toArray()[599]).toBe(last)
      expect(setterCalls).toBe(0)
    } finally {
      Reflect.deleteProperty(Object.prototype, key)
    }
  })

  it('ignores inherited caches and setters on its row accessors', () => {
    const keys = ['cache', 'item', 'toArray', 'length']
    const inherited = { cache: { 0: { value: 'inherited' } } }
    let setterCalls = 0
    try {
      for (const key of keys) {
        // eslint-disable-next-line no-extend-native -- Exercise inherited cache values and swallowed assignments.
        Object.defineProperty(Object.prototype, key, {
          configurable: true,
          get() {
            return key === 'cache' ? inherited.cache : undefined
          },
          set() {
            setterCalls++
          },
        })
      }
      const { rows } = NitroSQLite.native.executeLazy(
        TEST_DB_NAME,
        'SELECT 42 AS value UNION ALL SELECT 7',
      )
      const first = rows.item(0)
      const all = rows.toArray()
      expect(first).toEqual({ value: 42 })
      expect(rows.item(0)).toBe(first)
      expect(all[0]).toBe(first)
      expect(rows.item(1)).toBe(all[1])
      expect(rows.length).toBe(2)
      expect(rows.toArray()).toEqual(all)
      expect(setterCalls).toBe(0)
    } finally {
      for (const key of keys) Reflect.deleteProperty(Object.prototype, key)
    }
  })

  it('keeps inherited columns as own properties without invoking setters', () => {
    const key = 'nitroSQLiteLazyReentrantValue'
    const query = `SELECT 1 AS ${key}, x'00ff' AS "__proto__" UNION ALL SELECT 2, x'01'`
    let setterCalls = 0
    // eslint-disable-next-line no-extend-native -- Match eager conversion of inherited column names.
    Object.defineProperty(Object.prototype, key, {
      configurable: true,
      set() {
        setterCalls++
        throw new Error('inherited setter must not run')
      },
    })
    try {
      const eager = NitroSQLite.native.execute(TEST_DB_NAME, query)
      const { rows } = NitroSQLite.native.executeLazy(TEST_DB_NAME, query)
      const first = rows.item(0)
      expect(rows.toArray()).toEqual(eager.results)
      expect(rows.item(0)).toBe(first)
      expect(Object.getPrototypeOf(first)).toBe(Object.prototype)
      expect(Object.prototype.hasOwnProperty.call(first, '__proto__')).toBe(
        true,
      )
      expect(Object.prototype.hasOwnProperty.call(first, key)).toBe(true)
      expect(setterCalls).toBe(0)
    } finally {
      Reflect.deleteProperty(Object.prototype, key)
    }
  })

  it('matches native eager values and metadata, including duplicate aliases and BLOBs', async () => {
    const query = `
      SELECT id, 'old' AS label, ? AS label, 1.5 AS "café", NULL AS nullable,
        x'00ff' AS payload, zeroblob(0) AS empty
      FROM User ORDER BY id
    `
    NitroSQLite.native.execute(
      TEST_DB_NAME,
      "INSERT INTO User (id, name, age, networth) VALUES (1, 'Ada', 37, 1)",
    )
    const params = ['a\0b']
    const eager = NitroSQLite.native.execute(TEST_DB_NAME, query, params)
    const lazy = NitroSQLite.native.executeLazy(TEST_DB_NAME, query, params)
    expect(lazy.metadata).toEqual(eager.metadata)
    expect(lazy.rowsAffected).toBe(eager.rowsAffected)
    expect(lazy.insertId).toBe(eager.insertId)
    expect(lazy.rows.toArray()).toEqual(eager.results)
    const row = lazy.rows.item(0)
    expect(row?.label).toBe('a\0b')
    expect(Array.from(new Uint8Array(row?.payload as ArrayBuffer))).toEqual([
      0, 255,
    ])
    expect((row?.empty as ArrayBuffer).byteLength).toBe(0)
    expect(lazy.rows.item(0)?.payload).toBe(row?.payload)
  })

  for (const method of ['executeLazy', 'executeLazyAsync'] as const) {
    it(`rejects ${method} writes after SQLite rolls back the transaction`, async () => {
      let guardError: unknown
      let transactionError: unknown
      try {
        await testDb.transaction(async (tx) => {
          tx.execute(
            "INSERT INTO User (id, name, age, networth) VALUES (1, 'Ada', 37, 1)",
          )
          try {
            tx.execute(
              "INSERT OR ROLLBACK INTO User (id, name, age, networth) VALUES (1, 'Ada', 37, 1)",
            )
          } catch {
            // SQLite has rolled back, while the callback still owns the JS transaction.
          }
          try {
            await tx[method](
              "INSERT INTO User (id, name, age, networth) VALUES (2, 'Grace', 40, 2)",
            )
          } catch (error) {
            guardError = error
          }
        })
      } catch (error) {
        transactionError = error
      }
      expect(
        guardError instanceof Error &&
          guardError.message.includes('ended the transaction'),
      ).toBe(true)
      expect(transactionError instanceof Error).toBe(true)
      expect(testDb.execute('SELECT * FROM User').rows.length).toBe(0)
    })
  }

  it('keeps native prepared results after reuse and finalization', async () => {
    const statement = NitroSQLite.native.prepare(TEST_DB_NAME, 'SELECT ? AS x')
    const first = statement.executeLazy([1])
    const second = await statement.executeLazyAsync([2])
    statement.finalize()
    expect(first.rows.item(0)).toEqual({ x: 1 })
    expect(second.rows.item(0)).toEqual({ x: 2 })
  })

  it('supports managed transactions and leaves the eager result adapter intact', async () => {
    const result = await testDb.transaction(async (tx) => {
      const inserted = tx.executeLazy(
        'INSERT INTO User (id, name) VALUES (?, ?) RETURNING name',
        [1, 'Ada'],
      )
      expect(inserted.rowsAffected).toBe(1)
      expect(inserted.rows.item(0)).toEqual({ name: 'Ada' })
      return tx.executeLazyAsync<{ name: string }>('SELECT name FROM User')
    })
    expect(result.rows.item(0)?.name).toBe('Ada')
    expect(result.rows.toArray()[0]).toBe(result.rows.item(0))

    const eager = await testDb.executeAsync('SELECT name FROM User')
    expect(eager.results).toBe(eager.results)
    expect(eager.rows._array).toBe(eager.results)
    expect(eager.rows.item(0)).toBe(eager.rows._array[0])
    expect(result.rows.toArray()).toEqual(eager.results)
  })

  it('keeps managed results after independent connections close', async () => {
    const db = open({ name: TEST_DB_NAME, connection: 'independent' })
    const statement = db.prepare('SELECT ? AS value')
    let fromStatement
    let fromConnection
    try {
      fromStatement = await statement.executeLazyAsync([42])
      fromConnection = db.executeLazy('SELECT ? AS value', [7])
      expect(db.executeLazy('SELECT 1 WHERE 0').rows.toArray()).toEqual([])
    } finally {
      statement.finalize()
      db.close()
    }
    expect(fromStatement.rows.item(0)).toEqual({ value: 42 })
    expect(fromConnection.rows.item(0)).toEqual({ value: 7 })
  })

  it('runs name-based lazy queries on a managed connection', async () => {
    const query = 'SELECT ? AS value'
    const sync = NitroSQLite.executeLazy(TEST_DB_NAME, query, [1])
    const async = await NitroSQLite.executeLazyAsync(TEST_DB_NAME, query, [2])
    expect(sync.rows.item(0)).toEqual({ value: 1 })
    expect(async.rows.item(0)).toEqual({ value: 2 })
  })
}
