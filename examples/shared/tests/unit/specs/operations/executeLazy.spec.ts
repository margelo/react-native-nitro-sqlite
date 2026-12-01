import { NitroSQLite } from 'react-native-nitro-sqlite'
import { expect } from '@tests/unit/common'
import { it } from '@tests/TestApi'
import { TEST_DB_NAME } from '@tests/db'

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

  it('converts native async rows only when read and caches them by index', async () => {
    const key = 'nitroSQLiteLazyTestValue'
    let conversions = 0
    Object.defineProperty(Object.prototype, key, {
      configurable: true,
      set(this: object, value: unknown) {
        if (typeof value === 'number') conversions++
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
      expect(conversions).toBe(0)
      const { item } = rows
      const last = item(599)
      expect(last).toEqual({ [key]: 600 })
      expect(rows.item(599)).toBe(last)
      expect(conversions).toBe(1)
      const all = rows.toArray()
      expect(conversions).toBe(600)
      expect(all[0]).toEqual({ [key]: 1 })
      expect(all[599]).toBe(last)
      expect(rows.toArray()[599]).toBe(last)
      expect(conversions).toBe(600)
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

  it('restores a row after conversion throws and handles nested row conversion', () => {
    const key = 'nitroSQLiteLazyReentrantValue'
    const { rows } = NitroSQLite.native.executeLazy(
      TEST_DB_NAME,
      `SELECT 1 AS ${key} UNION ALL SELECT 2`,
    )
    let shouldThrow = true
    // eslint-disable-next-line no-extend-native -- Exercise conversion failure and nested access to the same result.
    Object.defineProperty(Object.prototype, key, {
      configurable: true,
      set(this: object, value: unknown) {
        if (shouldThrow) throw new Error('row conversion failed')
        if (value === 1) expect(rows.item(1)).toEqual({ [key]: 2 })
        Object.defineProperty(this, key, { value, enumerable: true })
      },
    })
    try {
      let conversionError: unknown
      try {
        rows.item(0)
      } catch (error) {
        conversionError = error
      }
      expect(conversionError instanceof Error && conversionError.message).toBe(
        'row conversion failed',
      )
      shouldThrow = false
      const first = rows.item(0)
      expect(rows.toArray()).toEqual([{ [key]: 1 }, { [key]: 2 }])
      expect(rows.item(0)).toBe(first)
      expect(rows.length).toBe(2)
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

  it('keeps native prepared results after reuse and finalization', async () => {
    const statement = NitroSQLite.native.prepare(TEST_DB_NAME, 'SELECT ? AS x')
    const first = statement.executeLazy([1])
    const second = await statement.executeLazyAsync([2])
    statement.finalize()
    expect(first.rows.item(0)).toEqual({ x: 1 })
    expect(second.rows.item(0)).toEqual({ x: 2 })
  })
}
