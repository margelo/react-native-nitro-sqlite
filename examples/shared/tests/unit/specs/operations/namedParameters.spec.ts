import {
  NitroSQLite,
  NitroSQLiteError,
  NitroSQLiteExceptionType,
} from 'react-native-nitro-sqlite'
import { TEST_DB_NAME, testDb } from '@tests/db'
import { expect, it } from '@tests/TestApi'

export default function registerNamedParameterUnitTests() {
  it('binds repeated, prefixed and numbered placeholders by exact name', async () => {
    const query =
      'SELECT :value AS first, @value AS second, $value AS third, :value AS repeated, ?6 AS numbered, ? AS anonymous'
    const params = {
      '?6': 6,
      '$value': 3.5,
      '@value': 'second',
      ':value': true,
    }
    const expected = {
      first: 1,
      second: 'second',
      third: 3.5,
      repeated: 1,
      numbered: 6,
      anonymous: null,
    }

    expect(testDb.execute(query, params).results).toEqual([expected])
    expect((await testDb.executeAsync(query, params)).results).toEqual([
      expected,
    ])
    expect(testDb.executeRaw(query, params).rows).toEqual([
      [1, 'second', 3.5, 1, 6, null],
    ])
    expect((await testDb.executeRawAsync(query, params)).rows).toEqual([
      [1, 'second', 3.5, 1, 6, null],
    ])
    expect(
      testDb.executeRaw(query, [10, 20, 30, null, null, 60, 70]).rows,
    ).toEqual([[10, 20, 30, 10, 60, 70]])
    expect(
      testDb.executeRaw('SELECT :value, ?1', { ':value': 7 }).rows,
    ).toEqual([[7, 7]])
    expect(testDb.executeRaw('SELECT ?, ?1', { '?1': 8 }).rows).toEqual([
      [8, 8],
    ])
    expect(testDb.executeRaw(query, {}).rows).toEqual([
      [null, null, null, null, null, null],
    ])
  })

  for (const [query, name] of [
    ['SELECT \uFEFF$x', '$x'],
    ['SELECT :a𐍊', ':a𐍊'],
    ['SELECT $x(\uFEFF)', '$x(\uFEFF)'],
    ['SELECT $x(\u00A0)', '$x(\u00A0)'],
    ['SELECT ?0000012', '?0000012'],
  ] as const) {
    it(`binds the exact SQLite token ${JSON.stringify(name)}`, async () => {
      const params = { [name]: 7 }
      expect(testDb.executeRaw(query, params).rows).toEqual([[7]])
      expect((await testDb.executeRawAsync(query, params)).rows).toEqual([[7]])
      const statement = testDb.prepare(query)
      try {
        expect(statement.executeRaw(params).rows).toEqual([[7]])
        expect((await statement.executeRawAsync(params)).rows).toEqual([[7]])
      } finally {
        statement.finalize()
      }
    })
  }

  it('preserves SQLite token boundaries around BOM characters', () => {
    expect(testDb.executeRaw('SELECT \uFEFF$x', [7]).rows).toEqual([[7]])
    expect(testDb.executeRaw('SELECT 1 AS a\uFEFF$x', []).rows).toEqual([[1]])
    expect(
      testDb.executeRaw('SELECT :a\uFEFF$x', { ':a\uFEFF$x': 9 }).rows,
    ).toEqual([[9]])
  })

  it('clears prior bindings when reusing a prepared statement', async () => {
    const statement = testDb.prepare('SELECT :one AS one, :two AS two')
    try {
      expect(statement.execute({ ':one': 1, ':two': 2 }).results).toEqual([
        { one: 1, two: 2 },
      ])
      const next = await statement.executeAsync({ ':one': 3 })
      expect(next.results).toEqual([{ one: 3, two: null }])
      expect(
        statement.executeRaw({ ':one': undefined, ':two': null }).rows,
      ).toEqual([[null, null]])
      expect((await statement.executeRawAsync({ ':two': 4 })).rows).toEqual([
        [null, 4],
      ])
      expect(statement.executeRaw([5, 6]).rows).toEqual([[5, 6]])
    } finally {
      statement.finalize()
    }
  })

  it('binds named values inside a managed transaction', async () => {
    await testDb.transaction(async (tx) => {
      tx.execute('INSERT INTO User (id, name) VALUES (:id, $name)', {
        ':id': 1,
        '$name': 'Ada',
      })
      const result = await tx.executeRawAsync(
        'SELECT name FROM User WHERE id = @id',
        { '@id': 1 },
      )
      expect(result.rows).toEqual([['Ada']])
    })
  })

  it('copies named BLOB values before native background execution', async () => {
    const bytes = new Uint8Array([0, 255, 16])
    const params = { ':blob': bytes.buffer }
    const query = 'SELECT hex(:blob) AS value'
    const native = NitroSQLite.native

    expect(native.execute(TEST_DB_NAME, query, params).results).toEqual([
      { value: '00FF10' },
    ])
    const ordinary = native.executeAsync(TEST_DB_NAME, query, params)
    const statement = native.prepare(TEST_DB_NAME, query)
    try {
      const prepared = statement.executeAsync(params)
      bytes.fill(1)
      expect((await ordinary).results).toEqual([{ value: '00FF10' }])
      expect((await prepared).results).toEqual([{ value: '00FF10' }])
    } finally {
      statement.finalize()
    }

    testDb.execute('CREATE TABLE data (blob BLOB)')
    const batch = native.executeBatchAsync(TEST_DB_NAME, [
      { query: 'INSERT INTO data VALUES (:blob)', params: [params] },
    ])
    bytes.fill(2)
    await batch
    expect(
      testDb.executeRaw('SELECT typeof(blob), hex(blob) FROM data').rows,
    ).toEqual([['blob', '010101']])
  })

  it('preserves empty BLOBs separately from NULL in both binding forms', async () => {
    const query = 'SELECT typeof(:blob), length(:blob), :missing IS NULL'
    const statement = testDb.prepare(query)
    try {
      for (const params of [
        [new ArrayBuffer(0), null],
        { ':blob': new ArrayBuffer(0), ':missing': null },
      ]) {
        expect(testDb.executeRaw(query, params).rows).toEqual([['blob', 0, 1]])
        expect((await testDb.executeRawAsync(query, params)).rows).toEqual([
          ['blob', 0, 1],
        ])
        expect(statement.executeRaw(params).rows).toEqual([['blob', 0, 1]])
        expect((await statement.executeRawAsync(params)).rows).toEqual([
          ['blob', 0, 1],
        ])
      }
    } finally {
      statement.finalize()
    }
  })

  it('keeps a flat batch of BLOB values as one positional binding set', async () => {
    testDb.execute('CREATE TABLE blob_batch (first BLOB, second BLOB)')
    const result = NitroSQLite.native.executeBatch(TEST_DB_NAME, [
      {
        query: 'INSERT INTO blob_batch VALUES (?, ?)',
        params: [new ArrayBuffer(0), new Uint8Array([0, 255]).buffer],
      },
    ])
    expect(result.rowsAffected).toBe(1)
    expect(
      testDb.executeRaw(
        'SELECT typeof(first), hex(first), typeof(second), hex(second) FROM blob_batch',
      ).rows,
    ).toEqual([['blob', '', 'blob', '00FF']])
    await NitroSQLite.native.executeBatchAsync(TEST_DB_NAME, [
      {
        query: 'INSERT INTO blob_batch VALUES (:first, :second)',
        params: [
          {
            ':first': new ArrayBuffer(0),
            ':second': new Uint8Array([0, 255]).buffer,
          },
        ],
      },
    ])
    expect(
      testDb.executeRaw('SELECT typeof(first), length(first) FROM blob_batch')
        .rows,
    ).toEqual([
      ['blob', 0],
      ['blob', 0],
    ])
  })

  it('rejects unknown keys without disclosing parameter values', async () => {
    const value = 'private-value'
    const query = 'SELECT :known, ?1, ?'
    for (const key of [
      'known',
      ':KNOWN',
      '@known',
      '?1',
      '?',
      ':known\0suffix',
    ]) {
      try {
        testDb.execute(query, { [key]: value })
        throw new Error('Expected a binding error')
      } catch (error) {
        if (!(error instanceof NitroSQLiteError)) throw error
        expect(error.type).toBe(NitroSQLiteExceptionType.SqlExecutionError)
        expect(error.message.includes(value)).toBe(false)
        expect(error.message.includes('including its prefix.')).toBe(true)
        expect(error.message.includes('\0')).toBe(false)
      }
    }

    const statement = testDb.prepare(query)
    try {
      try {
        await statement.executeAsync({ ':unknown': value })
        throw new Error('Expected a binding error')
      } catch (error) {
        if (!(error instanceof NitroSQLiteError)) throw error
        expect(error.type).toBe(NitroSQLiteExceptionType.SqlExecutionError)
        expect(error.message.includes(value)).toBe(false)
      }
      expect(statement.executeRaw({ ':known': 42 }).rows).toEqual([
        [42, 42, null],
      ])
    } finally {
      statement.finalize()
    }
  })

  it('runs single records and mixed groups and rolls back on unknown keys', async () => {
    const query = 'INSERT INTO User (id, name, age) VALUES (:id, @name, $age)'
    testDb.executeBatch([
      { query, params: { ':id': 1, '@name': 'one', '$age': 5 } },
    ])
    await testDb.executeBatchAsync([
      { query: 'CREATE TABLE skipped (id INTEGER)', params: [] },
      { query: 'CREATE TABLE executed (id INTEGER)', params: {} },
      {
        query,
        params: [
          { ':id': 2, '@name': 'two', '$age': 9 },
          { ':id': 3, '@name': 'three' },
          [4, 'four', undefined],
        ],
      },
    ])

    try {
      await testDb.executeBatchAsync([
        {
          query,
          params: [
            { ':id': 5, '@name': 'rolled-back' },
            { ':id': 6, '@name': 'bad', ':unknown': 'private-value' },
          ],
        },
      ])
      throw new Error('Expected the batch to fail')
    } catch (error) {
      if (!(error instanceof NitroSQLiteError)) throw error
      expect(error.type).toBe(NitroSQLiteExceptionType.SqlExecutionError)
      expect(error.message.includes('private-value')).toBe(false)
    }

    expect(
      testDb.executeRaw('SELECT id, name, age FROM User ORDER BY id').rows,
    ).toEqual([
      [1, 'one', 5],
      [2, 'two', 9],
      [3, 'three', null],
      [4, 'four', null],
    ])
    expect(
      testDb.executeRaw(
        "SELECT name FROM sqlite_schema WHERE name IN ('executed', 'skipped')",
      ).rows,
    ).toEqual([['executed']])
  })
}
