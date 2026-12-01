import { describe, expect, it } from 'nitro-ui-harness'
import { open } from 'nitro-sqlite'

describe('Standalone SQLite', () => {
  it('persists real rows after closing and reopening a native connection', async () => {
    const name = `standalone-${Date.now()}.sqlite`
    const database = open({ name })
    try {
      database.execute(
        'CREATE TABLE entries (id INTEGER PRIMARY KEY, value TEXT NOT NULL, payload BLOB)',
      )
      const payload = new Uint8Array([0, 127, 255]).buffer
      const insert = database.prepare(
        'INSERT INTO entries (value, payload) VALUES (?, ?)',
      )
      try {
        insert.execute(['synchronous', payload])
        await insert.executeAsync(['asynchronous', null])
      } finally {
        insert.finalize()
      }
      const rows = await database.executeAsync<{ id: number; value: string }>(
        'SELECT id, value FROM entries ORDER BY id',
      )
      expect(rows.rows._array).toEqual([
        { id: 1, value: 'synchronous' },
        { id: 2, value: 'asynchronous' },
      ])
      const blob = database.execute<{ payload: ArrayBuffer }>(
        'SELECT payload FROM entries WHERE id = 1',
      )
      const storedPayload = blob.rows.item(0)?.payload
      if (storedPayload === undefined)
        throw new Error('Native query did not return the stored BLOB')
      expect(Array.from(new Uint8Array(storedPayload))).toEqual([0, 127, 255])
    } finally {
      database.close()
    }

    const reopened = open({ name })
    try {
      expect(
        reopened.execute<{ count: number }>(
          'SELECT COUNT(*) AS count FROM entries',
        ).rows._array,
      ).toEqual([{ count: 2 }])
      const locations = reopened.execute<{ file: string }>(
        'PRAGMA database_list',
      )
      expect(locations.rows.item(0)?.file.endsWith(`/${name}`)).toBe(true)
      await reopened.transaction(async (transaction) => {
        await transaction.executeAsync(
          'INSERT INTO entries (value) VALUES (?)',
          ['transaction'],
        )
      })
      expect(
        reopened.execute<{ count: number }>(
          'SELECT COUNT(*) AS count FROM entries',
        ).rows._array,
      ).toEqual([{ count: 3 }])
    } finally {
      reopened.delete()
    }
  })
})
