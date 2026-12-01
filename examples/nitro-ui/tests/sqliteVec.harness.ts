import { expect, it } from 'nitro-ui-harness'
import { registerVectorExtensions } from 'nitro-sqlite-vec'
import { open } from 'nitro-sqlite'

it('registers vec0 against the same SQLite engine before opening connections', () => {
  registerVectorExtensions()
  registerVectorExtensions()
  const database = open({ name: 'standalone-vector-registration.sqlite' })
  try {
    const version = database
      .execute<{ version: string }>('SELECT vec_version() AS version')
      .rows.item(0)?.version
    expect(typeof version).toBe('string')
    database.execute(
      'CREATE VIRTUAL TABLE IF NOT EXISTS vectors USING vec0(embedding float[2])',
    )
    database.execute('DELETE FROM vectors')
    database.execute(
      "INSERT INTO vectors (rowid, embedding) VALUES (1, '[1,2]'), (2, '[4,6]')",
    )
    expect(
      database.execute(
        'SELECT rowid, distance FROM vectors WHERE embedding MATCH ? AND k = 1',
        ['[4,6]'],
      ).results,
    ).toEqual([{ rowid: 2, distance: 0 }])
  } finally {
    database.close()
    database.delete()
  }
})
