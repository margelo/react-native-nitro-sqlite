import { it, expect } from '../../../TestApi'
import { testDb } from '../../../db'
import { SQLiteError as NitroSQLiteError, open } from '@example-sqlite/core'

async function expectCursorError(request: Promise<unknown>, message: string) {
  try {
    await request
  } catch (error) {
    if (!(error instanceof NitroSQLiteError)) throw error
    expect(error.message).toContain(message)
    return
  }
  throw new Error(`Expected a cursor error containing "${message}"`)
}

export default function registerCursorUnitTests() {
  it('reads bounded pages with ordered metadata and retains BLOBs after close', async () => {
    testDb.execute(
      'CREATE TABLE cursor_rows (id INTEGER PRIMARY KEY, data BLOB)',
    )
    testDb.execute(
      "INSERT INTO cursor_rows VALUES (1, X'0102'), (2, X'03'), (3, X'')",
    )
    const value = Uint8Array.of(42)
    const opening = testDb.openCursor<{
      id: number
      data: ArrayBuffer
      input: ArrayBuffer
    }>(
      'SELECT -id AS id, id, data, ? AS input FROM cursor_rows ORDER BY cursor_rows.id',
      { pageSize: 2, params: [value.buffer] },
    )
    value[0] = 99
    const cursor = await opening

    try {
      const first = await cursor.readPage()
      expect(first.rows.map((row) => row.id)).toEqual([1, 2])
      expect(
        first.columns.map((column) => [column.name, column.index]),
      ).toEqual([
        ['id', 0],
        ['id', 1],
        ['data', 2],
        ['input', 3],
      ])
      expect(first.done).toBe(false)
      const last = await cursor.readPage()
      expect(last.rows.map((row) => row.id)).toEqual([3])
      expect(last.rows[0]?.data.byteLength).toBe(0)
      expect(last.columns).toEqual(first.columns)
      expect(last.done).toBe(true)
      await cursor.close()
      expect(
        Array.from(new Uint8Array(first.rows[0]?.data ?? new ArrayBuffer(0))),
      ).toEqual([1, 2])
      expect(
        Array.from(new Uint8Array(first.rows[0]?.input ?? new ArrayBuffer(0))),
      ).toEqual([42])
    } finally {
      await cursor.close()
    }
  })

  it('returns metadata for empty and exact-boundary results', async () => {
    testDb.execute('CREATE TABLE cursor_rows (id INTEGER PRIMARY KEY)')
    testDb.execute('INSERT INTO cursor_rows VALUES (1), (2)')
    const cursor = await testDb.openCursor(
      'SELECT id FROM cursor_rows ORDER BY id',
      { pageSize: 2 },
    )
    try {
      expect((await cursor.readPage()).done).toBe(false)
      const end = await cursor.readPage()
      expect(end.done).toBe(true)
      expect(end.rows).toEqual([])
      expect(end.columns.map((column) => column.name)).toEqual(['id'])
      await expectCursorError(cursor.readPage(), 'closed')
    } finally {
      await cursor.close()
    }

    const empty = await testDb.openCursor('SELECT id FROM cursor_rows WHERE 0')
    try {
      const page = await empty.readPage()
      expect(page.done).toBe(true)
      expect(page.rows).toEqual([])
      expect(page.columns.map((column) => column.name)).toEqual(['id'])
    } finally {
      await empty.close()
    }
  })

  it('reads a committed snapshot and releases the WAL on early close', async () => {
    testDb.execute('PRAGMA journal_mode = WAL')
    testDb.execute('CREATE TABLE cursor_rows (id INTEGER PRIMARY KEY)')
    testDb.execute('INSERT INTO cursor_rows VALUES (1), (2), (3)')
    const cursor = await testDb.openCursor(
      'SELECT id FROM cursor_rows ORDER BY id',
      { pageSize: 1 },
    )
    try {
      // This commit occurs after open but before the first read.
      testDb.execute('UPDATE cursor_rows SET id = 0 WHERE id = 1')
      await testDb.transaction(async (tx) => {
        tx.execute('UPDATE cursor_rows SET id = 9 WHERE id = 2')
        expect((await cursor.readPage()).rows).toEqual([{ id: 0 }])
      })
      expect((await cursor.readPage()).rows).toEqual([{ id: 2 }])
      expect(
        testDb.execute('PRAGMA wal_checkpoint(TRUNCATE)').results[0]?.busy,
      ).toBe(1)
    } finally {
      await cursor.close()
    }
    expect(
      testDb.execute('PRAGMA wal_checkpoint(TRUNCATE)').results[0]?.busy,
    ).toBe(0)
  })

  it('reports busy cursor preparation and stepping under an exclusive writer', async () => {
    testDb.execute('PRAGMA journal_mode = DELETE')
    testDb.execute('CREATE TABLE cursor_rows (id INTEGER PRIMARY KEY)')
    testDb.execute('INSERT INTO cursor_rows VALUES (1), (2)')
    const expectBusy = async (request: Promise<unknown>) => {
      try {
        await request
      } catch (error) {
        if (!(error instanceof NitroSQLiteError)) throw error
        expect(error.sqliteCode).toBe(5)
        return
      }
      throw new Error('Expected SQLITE_BUSY')
    }

    testDb.execute('BEGIN EXCLUSIVE')
    try {
      await expectBusy(testDb.openCursor('SELECT id FROM cursor_rows'))
    } finally {
      testDb.execute('ROLLBACK')
    }
    const cursor = await testDb.openCursor('SELECT id FROM cursor_rows')
    testDb.execute('BEGIN EXCLUSIVE')
    try {
      await expectBusy(cursor.readPage())
    } finally {
      testDb.execute('ROLLBACK')
      await cursor.close()
    }
    await expectCursorError(cursor.readPage(), 'closed')
    const retry = await testDb.openCursor(
      'SELECT id FROM cursor_rows ORDER BY id',
    )
    try {
      expect((await retry.readPage()).rows).toEqual([{ id: 1 }, { id: 2 }])
    } finally {
      await retry.close()
    }
  })

  it('releases rollback-journal write contention when a partial cursor closes', async () => {
    testDb.execute('PRAGMA journal_mode = DELETE')
    testDb.execute('CREATE TABLE cursor_rows (id INTEGER PRIMARY KEY)')
    testDb.execute('INSERT INTO cursor_rows VALUES (1), (2)')
    const cursor = await testDb.openCursor(
      'SELECT id FROM cursor_rows ORDER BY id',
      { pageSize: 1 },
    )
    try {
      expect((await cursor.readPage()).rows).toEqual([{ id: 1 }])
      await expectCursorError(
        Promise.resolve().then(() =>
          testDb.execute('INSERT INTO cursor_rows VALUES (3)'),
        ),
        'database is locked',
      )
    } finally {
      await cursor.close()
    }
    testDb.execute('INSERT INTO cursor_rows VALUES (3)')
    expect(
      testDb.execute('SELECT id FROM cursor_rows ORDER BY id').results,
    ).toEqual([{ id: 1 }, { id: 2 }, { id: 3 }])
  })

  it('closes after a submitted page and prevents later requests', async () => {
    const cursor = await testDb.openCursor('SELECT 1 AS value', { pageSize: 1 })
    try {
      const pending = cursor.readPage()
      const overlapping = expectCursorError(
        cursor.readPage(),
        'already pending',
      )
      const firstClose = cursor.close()
      const [page] = await Promise.all([
        pending,
        overlapping,
        firstClose,
        cursor.close(),
      ])
      expect(page.rows).toEqual([{ value: 1 }])
      await expectCursorError(cursor.readPage(), 'closed')
    } finally {
      await cursor.close()
    }
  })

  it('keeps the file open after the source closes and releases it on a stepping error', async () => {
    const db = open({
      name: 'cursor-lifecycle-test.sqlite',
      connection: 'independent',
    })
    let deleted = false
    try {
      db.execute(
        'CREATE TABLE IF NOT EXISTS cursor_rows (id INTEGER PRIMARY KEY)',
      )
      db.execute('INSERT OR IGNORE INTO cursor_rows VALUES (1), (2)')
      await expectCursorError(
        db.openCursor('DELETE FROM cursor_rows RETURNING id'),
        'read-only',
      )
      const cursor = await db.openCursor(
        'SELECT CASE WHEN id = 2 THEN abs(-9223372036854775808) ELSE id END AS value FROM cursor_rows ORDER BY id',
        { pageSize: 1 },
      )
      try {
        db.close()
        try {
          db.delete()
          deleted = true
        } catch (error) {
          if (!(error instanceof NitroSQLiteError)) throw error
          expect(error.message).toContain('in use')
        }
        expect(deleted).toBe(false)
        expect((await cursor.readPage()).rows).toEqual([{ value: 1 }])
        await expectCursorError(cursor.readPage(), 'integer overflow')
        db.delete()
        deleted = true
      } finally {
        await cursor.close()
      }
    } finally {
      if (!deleted) db.delete()
    }
  })
}
