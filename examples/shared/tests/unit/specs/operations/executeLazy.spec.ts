import { NitroSQLite } from 'react-native-nitro-sqlite'
import { expect } from '@tests/unit/common'
import { it } from '@tests/TestApi'
import { TEST_DB_NAME } from '@tests/db'

export default function registerExecuteLazyUnitTests() {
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
