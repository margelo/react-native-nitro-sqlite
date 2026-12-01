import { chance, expect, isSQLiteError } from '@tests/unit/common'
import { describe, it } from '@tests/TestApi'
import { createArrayBufferTestDb, testDb } from '@tests/db'
import { open } from 'react-native-nitro-sqlite'
import { buildJSQueryResult } from '@nitro-sqlite/operations/execute'
import type { ColumnType } from 'react-native-nitro-sqlite'
import type { NativeQueryResult } from '@nitro-sqlite/specs/NativeQueryResult'

const QUERY_RESULT_SIZES = [60, 1_000, 10_000]
// Asynchronous reads hand rows to JavaScript in batches of 256; cover the batch edges.
const ASYNC_BATCH_EDGE_SIZES = [0, 1, 255, 256, 257, 512, 513]
const metadataQuery = `
  SELECT
    boolean_value,
    float_value,
    integer_value,
    text_value,
    blob_value,
    NULL AS null_value
  FROM ColumnMetadata
`

function expectColumnMetadata(
  metadata: Record<string, { type: ColumnType }> | undefined,
) {
  expect(metadata?.boolean_value?.type).toBe(0)
  expect(metadata?.float_value?.type).toBe(1)
  expect(metadata?.integer_value?.type).toBe(2)
  expect(metadata?.text_value?.type).toBe(3)
  expect(metadata?.blob_value?.type).toBe(4)
  expect(metadata?.null_value?.type).toBe(5)
}

function createQueryResultTestDb(name: string) {
  const db = open({ name })

  db.execute('DROP TABLE IF EXISTS QueryResultRows;')
  db.execute(
    'CREATE TABLE QueryResultRows (id INTEGER PRIMARY KEY, name TEXT NOT NULL, nullable TEXT, payload BLOB) STRICT;',
  )
  db.execute(`
    WITH RECURSIVE counter(id) AS (
      SELECT 1
      UNION ALL
      SELECT id + 1 FROM counter WHERE id < 10000
    )
    INSERT INTO QueryResultRows (id, name, nullable, payload)
    SELECT
      id,
      'row-' || id,
      CASE WHEN id = 1 THEN NULL ELSE 'value-' || id END,
      CASE WHEN id = 1 THEN zeroblob(4) ELSE NULL END
    FROM counter;
  `)

  return db
}

function expectQueryResultRows(
  result: ReturnType<typeof testDb.execute>,
  size: number,
) {
  expect(result.rows._array).toHaveLength(size)
  expect(result.rows.length).toBe(size)

  for (let index = 0; index < size; index++) {
    expect(result.rows.item(index)).toBe(result.rows._array[index])
  }

  expect(result.rows.item(size)).toBe(undefined)
  if (size === 0) return

  expect(result.rows.item(0)?.id).toBe(1)
  expect(result.rows.item(size - 1)?.id).toBe(size)
  expect(result.rows.item(0)?.nullable).toBe(null)

  const payload = result.rows.item(0)?.payload
  expect(payload).toBeInstanceOf(ArrayBuffer)
  expect(Array.from(new Uint8Array(payload as ArrayBuffer))).toEqual([
    0, 0, 0, 0,
  ])
}

export default function registerExecuteUnitTests() {
  describe('execute', () => {
    it('creates a temporary database file', () => {
      testDb.execute("ATTACH DATABASE '' AS temporary_probe")

      try {
        testDb.execute('CREATE TABLE temporary_probe.items (value INTEGER)')
        testDb.execute('INSERT INTO temporary_probe.items VALUES (42)')
        expect(
          testDb.execute('SELECT value FROM temporary_probe.items').results,
        ).toEqual([{ value: 42 }])
      } finally {
        testDb.execute('DETACH DATABASE temporary_probe')
      }
    })

    it('binds undefined positional values as SQL NULL', async () => {
      const query = 'SELECT ? AS missing, ? AS explicit_null, ? AS value'
      const params = [undefined, null, 'text']
      const expected = [{ missing: null, explicit_null: null, value: 'text' }]

      expect(testDb.execute(query, params).results).toEqual(expected)
      expect((await testDb.executeAsync(query, params)).results).toEqual(
        expected,
      )
    })

    it('keeps inherited column names as own properties in sync and batched async rows', async () => {
      const query = `
        WITH RECURSIVE numbers(i) AS (
          SELECT 0 UNION ALL SELECT i + 1 FROM numbers WHERE i < 256
        )
        SELECT
          -1 AS id,
          -1 AS "__proto__",
          'ctor' AS constructor,
          'str' AS toString,
          i AS id,
          CASE i % 4
            WHEN 0 THEN X'0102'
            WHEN 1 THEN 42
            WHEN 2 THEN 'text'
            ELSE NULL
          END AS "__proto__"
        FROM numbers
        ORDER BY i
      `
      const expectedValues = [[1, 2], 42, 'text', null]

      for (const { results } of [
        testDb.execute(query),
        await testDb.executeAsync(query),
      ]) {
        expect(results).toHaveLength(257)
        expect(new Set(results).size).toBe(257)
        for (const [index, row] of results.entries()) {
          expect(Object.getPrototypeOf(row)).toBe(Object.prototype)
          expect(Object.keys(row)).toEqual([
            'id',
            '__proto__',
            'constructor',
            'toString',
          ])
          expect(row.id).toBe(index)
          expect(row.constructor).toBe('ctor')
          expect(row.toString).toBe('str')

          const descriptor = Object.getOwnPropertyDescriptor(row, '__proto__')
          const value: unknown = descriptor?.value
          expect(descriptor).toEqual({
            value,
            writable: true,
            enumerable: true,
            configurable: true,
          })
          const expected = expectedValues[index % expectedValues.length]
          if (Array.isArray(expected)) {
            if (!(value instanceof ArrayBuffer)) {
              throw new Error('Expected the BLOB column to be an ArrayBuffer')
            }
            expect(Array.from(new Uint8Array(value))).toEqual(expected)
          } else {
            expect(value).toBe(expected)
          }
        }
      }
    })

    it('rejects a query that contains more than one statement', async () => {
      const query =
        'CREATE TABLE MultiStatementFirst (id INTEGER); CREATE TABLE MultiStatementSecond (id INTEGER)'

      for (const run of [
        () => testDb.execute(query),
        () => testDb.executeAsync(query),
        () => testDb.prepare(query),
      ]) {
        try {
          await run()
          throw new Error('Expected a multi-statement query to fail')
        } catch (error) {
          if (!isSQLiteError(error)) throw error
          expect(error.message).toContain(
            'Query contains more than one SQL statement',
          )
        }
      }

      expect(
        testDb.execute(
          "SELECT name FROM sqlite_schema WHERE name LIKE 'MultiStatement%'",
        ).results,
      ).toEqual([])
    })

    it('materializes native query results once', () => {
      const sourceRows = [
        { id: 1, nullable: null },
        { id: 2, nullable: 'value' },
      ]
      let resultsReads = 0
      const nativeResult = {
        rowsAffected: sourceRows.length,
        get results() {
          resultsReads += 1
          return [...sourceRows]
        },
      } as unknown as NativeQueryResult

      const result = buildJSQueryResult(nativeResult)

      expect(result.rows._array).toEqual(sourceRows)
      expect(result.rows.length).toBe(sourceRows.length)
      expect(result.rows.item(0)).toEqual(sourceRows[0])
      expect(result.rows.item(1)).toEqual(sourceRows[1])
      expect(result.rows.item(sourceRows.length)).toBe(undefined)
      expect(resultsReads).toBe(1)
    })

    it('preserves row access for large synchronous results', () => {
      const db = createQueryResultTestDb('query_result_rows_sync')

      try {
        for (const size of QUERY_RESULT_SIZES) {
          const result = db.execute(
            'SELECT * FROM QueryResultRows ORDER BY id LIMIT ?',
            [size],
          )

          expectQueryResultRows(result, size)
          expect(result.rowBatchCount).toBe(0)
        }
      } finally {
        db.close()
        db.delete()
      }
    })

    it('preserves row access for large asynchronous results', async () => {
      const db = createQueryResultTestDb('query_result_rows_async')

      try {
        for (const size of [...QUERY_RESULT_SIZES, ...ASYNC_BATCH_EDGE_SIZES]) {
          const result = await db.executeAsync(
            'SELECT * FROM QueryResultRows ORDER BY id LIMIT ?',
            [size],
          )

          expectQueryResultRows(result, size)
          expect(result.rowBatchCount).toBe(Math.floor(size / 256))
          expect(result.results).toBe(result.rows._array)
          expect(
            result.rows._array.every((row, index) => row.id === index + 1),
          ).toBe(true)
        }

        await db.transaction(async (tx) => {
          const result = await tx.executeAsync(
            'SELECT * FROM QueryResultRows ORDER BY id LIMIT ?',
            [1_000],
          )
          expectQueryResultRows(result, 1_000)
          expect(result.rowBatchCount).toBe(3)
          expect(
            result.rows._array.every((row, index) => row.id === index + 1),
          ).toBe(true)
        })
      } finally {
        db.close()
        db.delete()
      }
    })

    it('rejects a large asynchronous read that fails after several row batches', async () => {
      const db = createQueryResultTestDb('query_result_rows_async_failure')

      try {
        try {
          // abs() of the smallest integer overflows, so the read fails at row 2,000.
          await db.executeAsync(
            'SELECT id, CASE WHEN id < 2000 THEN id ELSE abs(-9223372036854775807 - 1) END AS value FROM QueryResultRows ORDER BY id',
          )
          throw new Error('Expected executeAsync to reject')
        } catch (error: unknown) {
          if (!isSQLiteError(error)) throw error
          expect(error.message).toContain('integer overflow')
        }

        const result = await db.executeAsync(
          'SELECT * FROM QueryResultRows ORDER BY id',
        )
        expectQueryResultRows(result, 10_000)
        expect(
          result.rows._array.every((row, index) => row.id === index + 1),
        ).toBe(true)
      } finally {
        db.close()
        db.delete()
      }
    })

    describe('Insert', () => {
      it('Insert', () => {
        const id = chance.integer()
        const name = chance.name()
        const age = chance.integer()
        const networth = chance.floating()
        const res = testDb.execute(
          'INSERT INTO "User" (id, name, age, networth) VALUES(?, ?, ?, ?)',
          [id, name, age, networth],
        )

        expect(res.rowsAffected).toBe(1)
        expect(res.insertId).toBe(1)
        expect(res.rows?._array).toEqual([])
        expect(res.rows?.length).toBe(0)
        expect(res.rows?.item).toBeTypeOf('function')
      })

      it('Insert with null', () => {
        const id = chance.integer()
        const name = chance.name()
        const age = null
        const networth = null
        const res = testDb.execute(
          'INSERT INTO "User" (id, name, age, networth) VALUES(?, ?, ?, ?)',
          [id, name, age, networth],
        )

        expect(res.rowsAffected).toBe(1)
        expect(res.insertId).toBe(1)
        expect(res.rows?._array).toEqual([])
        expect(res.rows?.length).toBe(0)
        expect(res.rows?.item).toBeTypeOf('function')

        const selectRes = testDb.execute('SELECT * FROM User')
        expect(selectRes.rows?._array).toEqual([
          {
            id,
            name,
            age,
            networth,
          },
        ])
      })

      it('Failed insert', () => {
        const id = chance.integer()
        const name = chance.name()
        const age = chance.string()
        const networth = chance.string()

        try {
          testDb.execute(
            'INSERT INTO User (id, name, age, networth) VALUES(?, ?, ?, ?)',
            [id, name, age, networth],
          )
        } catch (e: unknown) {
          if (isSQLiteError(e)) {
            expect(e.message).toContain(
              'cannot store TEXT value in REAL column User.age',
            )
          } else {
            throw new Error('Should have thrown a valid NitroSQLiteException')
          }
        }
      })

      it('Insertion correctly throws', () => {
        const id = chance.string()
        const name = chance.name()
        const age = chance.integer()
        const networth = chance.floating()
        try {
          testDb.execute(
            'INSERT INTO "User" (id, name, age, networth) VALUES(?, ?, ?, ?)',
            [id, name, age, networth],
          )
        } catch (e: unknown) {
          expect(e).not.toBe(null)
        }
      })
    })

    describe('Select', () => {
      it('keeps positional columns in one plain result array', () => {
        const result = testDb.execute(
          'SELECT 1 AS duplicate, 2 AS duplicate, 3.5 AS "café", NULL AS nullable, zeroblob(2) AS payload',
        )

        expect(result.rows.item(0)?.duplicate).toBe(2)
        expect(result.rows.item(0)?.['café']).toBe(3.5)
        expect(result.rows.item(0)?.nullable).toBe(null)
        expect(
          Array.from(
            new Uint8Array(result.rows.item(0)?.payload as ArrayBuffer),
          ),
        ).toEqual([0, 0])
        expect(result.metadata?.duplicate?.index).toBe(0)

        // The native result is a plain object: `results` is one array, shared with `rows`.
        expect(result.results).toBe(result.results)
        expect(result.rows._array).toBe(result.results)
      })

      it('preserves column metadata for empty results', () => {
        const result = testDb.execute('SELECT 1 AS value WHERE 0')
        expect(result.rows._array).toEqual([])
        expect(result.results).toEqual([])
        expect(result.metadata?.value?.index).toBe(0)
      })

      it('preserves SQL-generated text containing embedded NULs', () => {
        const nul = String.fromCharCode(0)
        const expected = `${nul}é${nul}中😀${nul}`

        const result = testDb.execute(
          "SELECT char(0) || 'é' || char(0) || '中😀' || char(0) AS value, '' AS empty, NULL AS nullable",
        )

        expect(result.rows.item(0)).toEqual({
          value: expected,
          empty: '',
          nullable: null,
        })
      })

      it('preserves bound text containing leading, middle, and trailing NULs', () => {
        const nul = String.fromCharCode(0)
        const values = [
          `${nul}leading`,
          `mid${nul}dle`,
          `trailing${nul}`,
          `é${nul}中😀`,
          '',
        ]

        for (const value of values) {
          const result = testDb.execute('SELECT ? AS value', [value])
          expect(result.rows.item(0)?.value).toBe(value)
        }
      })

      it('Query without params', () => {
        const id = chance.integer()
        const name = chance.name()
        const age = chance.integer()
        const networth = chance.floating()
        testDb.execute(
          'INSERT INTO User (id, name, age, networth) VALUES(?, ?, ?, ?)',
          [id, name, age, networth],
        )

        const res = testDb.execute('SELECT * FROM User')

        expect(res.rowsAffected).toBe(1)
        expect(res.insertId).toBe(1)
        expect(res.rows?._array).toEqual([
          {
            id,
            name,
            age,
            networth,
          },
        ])
      })

      it('Query with params', () => {
        const id = chance.integer()
        const name = chance.name()
        const age = chance.integer()
        const networth = chance.floating()
        testDb.execute(
          'INSERT INTO User (id, name, age, networth) VALUES(?, ?, ?, ?)',
          [id, name, age, networth],
        )

        const res = testDb.execute('SELECT * FROM User WHERE id = ?', [id])

        expect(res.rowsAffected).toBe(1)
        expect(res.insertId).toBe(1)
        expect(res.rows?._array).toEqual([
          {
            id,
            name,
            age,
            networth,
          },
        ])
      })
    })

    describe('metadata', () => {
      it('maps declared column types for execute', () => {
        testDb.execute('DROP TABLE IF EXISTS ColumnMetadata')
        testDb.execute(
          'CREATE TABLE ColumnMetadata (boolean_value BOOLEAN, float_value FLOAT, integer_value INTEGER, text_value TEXT, blob_value BLOB)',
        )

        expectColumnMetadata(testDb.execute(metadataQuery).metadata)
      })

      it('maps declared column types for executeAsync', async () => {
        await testDb.executeAsync('DROP TABLE IF EXISTS ColumnMetadata')
        await testDb.executeAsync(
          'CREATE TABLE ColumnMetadata (boolean_value BOOLEAN, float_value FLOAT, integer_value INTEGER, text_value TEXT, blob_value BLOB)',
        )

        expectColumnMetadata(
          (await testDb.executeAsync(metadataQuery)).metadata,
        )
      })
    })

    describe('SQLite extensions', () => {
      it('creates and queries an RTree virtual table', () => {
        testDb.execute('DROP TABLE IF EXISTS SpatialIndex')

        try {
          testDb.execute(`
            CREATE VIRTUAL TABLE SpatialIndex USING rtree(
              id,
              minX, maxX,
              minY, maxY
            )
          `)
          testDb.execute(
            'INSERT INTO SpatialIndex (id, minX, maxX, minY, maxY) VALUES (?, ?, ?, ?, ?)',
            [1, 10, 20, 30, 40],
          )

          const result = testDb.execute(
            'SELECT id, minX, maxX, minY, maxY FROM SpatialIndex WHERE minX <= ? AND maxX >= ?',
            [15, 15],
          )

          expect(result.results).toEqual([
            { id: 1, minX: 10, maxX: 20, minY: 30, maxY: 40 },
          ])
        } finally {
          testDb.execute('DROP TABLE IF EXISTS SpatialIndex')
        }
      })

      for (const module of ['rtree', 'rtree_i32']) {
        it(`reopens and migrates a database containing ${module}`, () => {
          const name = `rtree-migration-${module}`
          let db = open({ name })
          let isOpen = true

          try {
            db.execute('CREATE TABLE Item (id INTEGER PRIMARY KEY)')
            db.execute(
              `CREATE VIRTUAL TABLE SpatialIndex USING ${module}(id, minX, maxX, minY, maxY)`,
            )
            db.execute('INSERT INTO Item VALUES (1)')
            db.execute('INSERT INTO SpatialIndex VALUES (1, 10, 20, 30, 40)')
            db.execute(
              'CREATE VIEW SpatialItems AS SELECT Item.id FROM Item JOIN SpatialIndex USING (id)',
            )
            db.close()
            isOpen = false

            db = open({ name })
            isOpen = true
            db.execute('PRAGMA legacy_alter_table = OFF')
            db.execute('ALTER TABLE Item RENAME TO RenamedItem')
            db.execute('ALTER TABLE SpatialIndex RENAME TO RenamedSpatialIndex')

            expect(db.execute('SELECT id FROM SpatialItems').results).toEqual([
              { id: 1 },
            ])
            expect(
              db.execute(
                'SELECT id FROM RenamedSpatialIndex WHERE minX <= ? AND maxX >= ? AND minY <= ? AND maxY >= ?',
                [15, 15, 35, 35],
              ).results,
            ).toEqual([{ id: 1 }])
          } finally {
            if (isOpen) db.close()
            db.delete()
          }
        })
      }
    })

    describe('Bind errors', () => {
      it('throws when execute receives an extra parameter without exposing it', () => {
        const extraParameter = 'do-not-expose-sync-parameter'

        try {
          testDb.execute('SELECT ?', [1, extraParameter])
          throw new Error('Expected execute to throw for the extra parameter')
        } catch (error: unknown) {
          if (!isSQLiteError(error)) {
            throw new Error('Should have thrown a valid SQLiteError')
          }

          expect(error.message).toContain('parameter 2')
          expect(error.message).toContain('25')
          expect(error.message).toContain('column index out of range')
          expect(error.message.includes(extraParameter)).toBe(false)
        }
      })

      it('rejects when executeAsync receives an extra parameter without exposing it', async () => {
        const extraParameter = 'do-not-expose-async-parameter'

        try {
          await testDb.executeAsync('SELECT ?', [1, extraParameter])
          throw new Error(
            'Expected executeAsync to reject for the extra parameter',
          )
        } catch (error: unknown) {
          if (!isSQLiteError(error)) {
            throw new Error('Should have thrown a valid SQLiteError')
          }

          expect(error.message).toContain('parameter 2')
          expect(error.message).toContain('25')
          expect(error.message).toContain('column index out of range')
          expect(error.message.includes(extraParameter)).toBe(false)
        }
      })
    })

    describe('ArrayBuffer support', () => {
      describe('execute', () => {
        it('stores and reads ArrayBuffer values from BLOB columns', () => {
          const dbName = 'array_buffer_read'
          const db = createArrayBufferTestDb(dbName)

          const originalBytes = new Uint8Array([10, 20, 30, 40])
          const originalBuffer = originalBytes.buffer

          try {
            db.execute('INSERT INTO BlobData (id, data) VALUES (?, ?)', [
              1,
              originalBuffer,
            ])

            const result = db.execute(
              'SELECT data FROM BlobData WHERE id = ?',
              [1],
            )

            expect(result.rowsAffected).toBe(1)
            expect(result.rows?.length).toBe(1)

            const row = result.results[0]
            // const row = result.rows?.item(0)
            expect(row).not.toBe(undefined)

            const value = row?.data
            expect(value).toBeInstanceOf(ArrayBuffer)

            const returnedBytes = new Uint8Array(value as ArrayBuffer)
            expect(Array.from(returnedBytes)).toEqual(Array.from(originalBytes))
          } finally {
            db.close()
            db.delete()
          }
        })
      })

      describe('executeAsync', () => {
        it('stores and reads ArrayBuffer values from BLOB columns', async () => {
          const dbName = 'array_buffer_read'
          const db = createArrayBufferTestDb(dbName)

          const originalBytes = new Uint8Array([10, 20, 30, 40])
          const originalBuffer = originalBytes.buffer

          try {
            await db.executeAsync(
              'INSERT INTO BlobData (id, data) VALUES (?, ?)',
              [1, originalBuffer],
            )

            const result = await db.executeAsync(
              'SELECT data FROM BlobData WHERE id = ?',
              [1],
            )

            expect(result.rowsAffected).toBe(1)
            expect(result.rows?.length).toBe(1)

            const row = result.results[0]
            // const row = result.rows?.item(0)
            expect(row).not.toBe(undefined)

            const value = row?.data
            expect(value).toBeInstanceOf(ArrayBuffer)

            const returnedBytes = new Uint8Array(value as ArrayBuffer)
            expect(Array.from(returnedBytes)).toEqual(Array.from(originalBytes))
          } finally {
            db.close()
            db.delete()
          }
        })
      })

      describe('executeBatchAsync', () => {
        it('stores ArrayBuffer values in BLOB columns', async () => {
          const dbName = 'array_buffer_batch_async'
          const db = createArrayBufferTestDb(dbName)

          const originalBytes = new Uint8Array([1, 2, 3, 4, 5])
          const originalBuffer = originalBytes.buffer

          try {
            await db.executeBatchAsync([
              {
                query: 'INSERT INTO BlobData (id, data) VALUES (?, ?)',
                params: [1, originalBuffer],
              },
            ])

            const result = db.execute(
              'SELECT data FROM BlobData WHERE id = ?',
              [1],
            )

            expect(result.rowsAffected).toBe(1)
            expect(result.rows?.length).toBe(1)

            const row = result.results[0]
            expect(row).not.toBe(undefined)

            const value = row?.data
            expect(value).toBeInstanceOf(ArrayBuffer)

            const returnedBytes = new Uint8Array(value as ArrayBuffer)
            expect(Array.from(returnedBytes)).toEqual(Array.from(originalBytes))
          } finally {
            db.close()
            db.delete()
          }
        })
      })
    })
  })
}
