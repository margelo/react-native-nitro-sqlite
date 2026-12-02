import { open, resetAllDatabases } from '../mock'

afterEach(resetAllDatabases)

it('preserves joined duplicate columns, BLOBs, and SQL column order', async () => {
  const db = open({ name: 'raw-values' })
  const blob = new Uint8Array([0, 7, 255]).buffer
  const result = await db.executeRawAsync(
    'SELECT ? AS id, ? AS id, NULL AS missing, 3.5 AS number',
    [blob, 2],
  )
  expect(result.columnNames).toEqual(['id', 'id', 'missing', 'number'])
  expect(result.rows).toEqual([[blob, 2, null, 3.5]])
  expect(db.execute('SELECT 1 AS id, 2 AS id').rows.item(0)).toEqual({ id: 2 })
})

it('refreshes raw columns after schema changes, including empty prepared results', async () => {
  const db = open({ name: 'raw-reprepare' })
  db.execute('CREATE TABLE entries (id INTEGER)')
  const statement = db.prepare('SELECT * FROM entries')
  expect(statement.executeRaw()).toMatchObject({
    columnNames: ['id'],
    rows: [],
  })
  db.execute('ALTER TABLE entries ADD COLUMN label TEXT')
  expect(await statement.executeRawAsync()).toMatchObject({
    columnNames: ['id', 'label'],
    rows: [],
  })
  db.execute('INSERT INTO entries VALUES (1, ?)', ['Ada'])
  expect(statement.executeRaw().rows).toEqual([[1, 'Ada']])
  expect(statement.execute().rows.item(0)).toEqual({ id: 1, label: 'Ada' })
  statement.finalize()
  expect(() => statement.executeRaw()).toThrow('finalized')
  await expect(statement.executeRawAsync()).rejects.toThrow('finalized')
})

it('shares queue order, write results, and rollback across positional transaction queries', async () => {
  const db = open({ name: 'raw-transactions' })
  db.execute('CREATE TABLE entries (id INTEGER PRIMARY KEY, label TEXT UNIQUE)')
  const inserted = db.executeRaw('INSERT INTO entries VALUES (1, ?)', ['Ada'])
  expect(inserted).toMatchObject({
    rowsAffected: 1,
    insertId: 1,
    columnNames: [],
    rows: [],
  })
  await db.transaction(async (tx) => {
    await tx.executeRawAsync('INSERT INTO entries VALUES (2, ?)', ['Grace'])
    expect(tx.executeRaw('SELECT label FROM entries ORDER BY id').rows).toEqual(
      [['Ada'], ['Grace']],
    )
  })
  await expect(
    db.transaction(async (tx) => {
      await tx.executeRawAsync('INSERT INTO entries VALUES (3, ?)', [
        'Rolled back',
      ])
      throw new Error('rollback probe')
    }),
  ).rejects.toThrow('rollback probe')
  expect(db.executeRaw('SELECT id FROM entries ORDER BY id').rows).toEqual([
    [1],
    [2],
  ])
  await expect(
    db.transaction(async (tx) => {
      await expect(
        tx.executeRawAsync('INSERT OR ROLLBACK INTO entries VALUES (4, ?)', [
          'Ada',
        ]),
      ).rejects.toMatchObject({ code: 'SQLITE_CONSTRAINT_UNIQUE' })
      await expect(
        tx.executeRawAsync('SAVEPOINT after_rollback'),
      ).rejects.toThrow('SQLite ended the transaction')
    }),
  ).rejects.toThrow('SQLite ended the transaction')
  expect(db.executeRaw('SELECT COUNT(*) FROM entries').rows).toEqual([[2]])
})
