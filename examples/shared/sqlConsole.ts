import type { Connection, QueryResult, SQLiteValue } from '@example-sqlite/core'

/** Disposable database shared by both example consoles. */
export const CONSOLE_DATABASE_NAME = 'sql-console'

/** Queries against the tables created by {@link initializeDatabase}. */
export const SAMPLE_QUERIES = [
  'SELECT * FROM users;',
  'SELECT * FROM products ORDER BY price DESC;',
  'SELECT category, COUNT(*) AS count FROM products GROUP BY category;',
  'SELECT category, AVG(price) AS avg_price FROM products GROUP BY category;',
]

/** One SQL attempt, its elapsed time, and its result or error. */
export type QueryHistoryEntry = {
  query: string
  result?: QueryResult
  error?: string
  durationMs: number
}

/** Replaces the console's users and products tables with the original sample data. */
export function initializeDatabase(db: Connection) {
  db.execute('DROP TABLE IF EXISTS products;')
  db.execute('DROP TABLE IF EXISTS users;')

  db.execute(`
    CREATE TABLE users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      email TEXT NOT NULL,
      age INTEGER
    ) STRICT;
  `)

  db.execute(`
    CREATE TABLE products (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      price REAL NOT NULL,
      category TEXT NOT NULL
    ) STRICT;
  `)

  const users: [string, string, number][] = [
    ['Alice Johnson', 'alice@example.com', 28],
    ['Bob Smith', 'bob@example.com', 34],
    ['Carol Williams', 'carol@example.com', 22],
    ['David Brown', 'david@example.com', 41],
  ]

  for (const [name, email, age] of users) {
    db.execute('INSERT INTO users (name, email, age) VALUES (?, ?, ?)', [
      name,
      email,
      age,
    ])
  }

  const products: [string, number, string][] = [
    ['Widget Pro', 29.99, 'Gadgets'],
    ['Super Gizmo', 49.5, 'Gadgets'],
    ['Basic Tool', 9.99, 'Tools'],
    ['Deluxe Kit', 99.0, 'Tools'],
    ['Mystery Box', 15.0, 'Misc'],
  ]

  for (const [name, price, category] of products) {
    db.execute(
      'INSERT INTO products (name, price, category) VALUES (?, ?, ?)',
      [name, price, category],
    )
  }
}

function formatSqliteValue(value: SQLiteValue): unknown {
  if (value instanceof ArrayBuffer) {
    return `[ArrayBuffer ${value.byteLength} bytes]`
  }

  return value
}

/** Formats affected rows, insert IDs, and row values, including binary byte lengths. */
export function formatQueryResult(result: QueryResult): string {
  const summary: Record<string, unknown> = {
    rowsAffected: result.rowsAffected,
  }

  if (result.insertId != null) {
    summary.insertId = result.insertId
  }

  const rows = result.rows._array.map((row) => {
    const formattedRow: Record<string, unknown> = {}

    for (const [key, value] of Object.entries(row)) {
      formattedRow[key] = formatSqliteValue(value)
    }

    return formattedRow
  })

  if (rows.length > 0) {
    summary.rows = rows
  }

  return JSON.stringify(summary, null, 2)
}
