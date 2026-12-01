import type { DatabaseConnection, Dialect } from 'kysely'
import {
  BaseSqliteDialect,
  GenericSqliteDriver,
  type IGenericSqlite,
} from 'kysely-generic-sqlite'
import {
  open,
  type NitroSQLiteConnectionOptions,
  type SQLiteValue,
} from 'react-native-nitro-sqlite'

/** SQLite file, location, access mode and optional SEE key for one dedicated native handle. */
export type NitroSQLiteDialectOptions = Omit<
  NitroSQLiteConnectionOptions,
  'connection'
>

/**
 * Create a Kysely SQLite dialect for React Native. The first query opens an
 * independent Nitro SQLite handle. Kysely serializes queries and holds the
 * handle for the duration of a transaction or connection callback.
 * Queries reject on open, bind or SQLite errors. Streaming is unsupported.
 * Await outstanding work, then call `Kysely.destroy()` to close the handle.
 * @param options Database name and optional Nitro SQLite file options.
 * @returns A dialect for the `dialect` option of a new Kysely instance.
 * @see [Kysely guide](https://sqlite.margelo.com/docs/integrations/kysely)
 */
export function createNitroSQLiteDialect(
  options: NitroSQLiteDialectOptions,
): Dialect {
  return new BaseSqliteDialect(
    () => new StandaloneDriver(() => openNitroSQLiteExecutor(options)),
  )
}

/**
 * Open the async executor used by the Kysely dialect and MikroORM. Custom
 * kysely-generic-sqlite drivers can use it to manage their own connection leases.
 * @param options Database name and optional Nitro SQLite file options.
 * @returns An executor that owns an independent handle. Its owner must serialize
 * transactions and call `close()` after the last operation.
 * @throws If the file cannot be opened. Queries reject on unsupported binds and SQLite errors.
 */
export function openNitroSQLiteExecutor(
  options: NitroSQLiteDialectOptions,
): IGenericSqlite {
  const db = open({ ...options, connection: 'independent' })
  return {
    db,
    close: () => db.close(),
    query: async (_isSelect, sql, parameters) => {
      const result = await db.executeAsync(sql, parameters.map(bindValue))
      const rows = result.results.map((row) =>
        Object.fromEntries(
          Object.entries(row).map(([column, value]) => [
            column,
            value instanceof ArrayBuffer ? new Uint8Array(value) : value,
          ]),
        ),
      )
      // SELECT, PRAGMA and RETURNING can leave SQLite's change counters untouched.
      if (result.metadata) return { rows }
      return {
        rows,
        numAffectedRows: BigInt(result.rowsAffected),
        insertId: result.insertId == null ? undefined : BigInt(result.insertId),
      }
    },
  }
}

class StandaloneDriver extends GenericSqliteDriver {
  #acquired = false
  #closed = false

  override async acquireConnection(): Promise<DatabaseConnection> {
    // Kysely's SQLite mutex grants one lease at a time, including transactions.
    if (this.#closed) throw new Error('The Nitro SQLite connection is closed.')
    this.#acquired = true
    return super.acquireConnection()
  }

  override async releaseConnection(): Promise<void> {
    this.#acquired = false
  }

  override async destroy(): Promise<void> {
    if (this.#acquired)
      throw new Error(
        'Cannot close the Nitro SQLite connection while it is busy.',
      )
    this.#closed = true
    try {
      await super.destroy()
    } catch (error) {
      this.#closed = false
      throw error
    }
  }
}

function bindValue(value: unknown): SQLiteValue {
  if (
    value == null ||
    typeof value === 'boolean' ||
    typeof value === 'number' ||
    typeof value === 'string' ||
    value instanceof ArrayBuffer
  ) {
    return value
  }

  if (ArrayBuffer.isView(value)) {
    return new Uint8Array(
      value.buffer,
      value.byteOffset,
      value.byteLength,
    ).slice().buffer
  }

  const type = value instanceof Date ? 'Date' : typeof value
  throw new TypeError(`Unsupported Nitro SQLite query parameter type: ${type}`)
}
