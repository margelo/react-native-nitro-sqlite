import { describe, expect, it } from 'nitro-ui-harness'
import { open } from 'nitro-sqlite'
import {
  initializeDatabase,
  SAMPLE_QUERIES,
  formatQueryResult,
} from '../generated/sqlConsole'

describe('SQL console data and output', () => {
  it('runs samples, arbitrary writes, errors, blob output, and resets seed data', () => {
    const database = open({ name: 'standalone-console-flow-test.sqlite' })
    try {
      initializeDatabase(database)
      expect(database.execute('SELECT * FROM users').rows.length).toBe(4)
      expect(database.execute('SELECT * FROM products').rows.length).toBe(5)
      for (const sample of SAMPLE_QUERIES) {
        expect(database.execute(sample).rows.length > 0).toBe(true)
      }
      database.execute(
        "INSERT INTO users (name, email, age) VALUES ('Test', 'test@example.com', 20)",
      )
      expect(database.execute('SELECT * FROM users').rows.length).toBe(5)
      expect(() =>
        database.execute('SELECT * FROM missing_console_table'),
      ).toThrow()
      const blob = formatQueryResult(
        database.execute("SELECT X'010203' AS payload"),
      )
      expect(blob.includes('[ArrayBuffer 3 bytes]')).toBe(true)
      const output = formatQueryResult(
        database.execute('SELECT name FROM users ORDER BY id LIMIT 1'),
      )
      expect(output.includes('Alice Johnson')).toBe(true)
      initializeDatabase(database)
      expect(database.execute('SELECT * FROM users').rows.length).toBe(4)
    } finally {
      database.close()
      database.delete()
    }
  })
})
