import {
  AbstractSqlDriver,
  BaseSqliteConnection,
  SqlitePlatform,
  type Configuration,
} from '@mikro-orm/sql'
import { CompiledQuery } from 'kysely'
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
import { readDumpStatements } from './sqlDump'

/**
 * MikroORM SQLite driver for React Native. Set `dbName` to the database file
 * name and use `driverOptions` to pass Nitro SQLite open options.
 *
 * Each ORM connection opens a dedicated native handle on first use and releases
 * it when the ORM closes. SQLite queries run asynchronously. Use the entity
 * manager passed to a transaction callback for every operation in that transaction.
 * Await outstanding queries, dumps and transactions before closing the ORM.
 */
export class NitroSQLiteDriver extends AbstractSqlDriver<NitroSQLiteConnection> {
  /** @param config The MikroORM configuration for this database. */
  constructor(config: Configuration) {
    super(config, new SqlitePlatform(), NitroSQLiteConnection, ['kysely'])
  }
}

/** Nitro SQLite options accepted in MikroORM's `driverOptions`. */
export type NitroSQLiteDriverOptions = Pick<
  NitroSQLiteConnectionOptions,
  'location' | 'readOnly' | 'encryptionKey'
>

class NitroSQLiteConnection extends BaseSqliteConnection {
  #dialectDriver?: NitroSQLiteKyselyDriver

  /**
   * Close the ORM connection and release its native handle.
   * @param force MikroORM's force-close flag.
   * @throws If the driver still has a query, dump, or transaction using the
   * connection. Retry after the work finishes.
   */
  override async close(force?: boolean): Promise<void> {
    // MikroORM clears the connection options before it asks Kysely to destroy it.
    this.#dialectDriver?.assertCanClose()
    await super.close(force)
    this.#dialectDriver = undefined
  }

  /**
   * Execute an SQLite dump on the ORM connection. Any transaction commands in
   * the dump run as written. Result rows are discarded.
   * @param dump SQLite statements with literal values.
   * @throws On the first SQLite error. Later statements do not run.
   */
  override async executeDump(dump: string): Promise<void> {
    await this.ensureConnection()
    try {
      await this.getClient()
        .connection()
        .execute(async (connection) => {
          for (const statement of readDumpStatements(dump)) {
            await connection.executeQuery(CompiledQuery.raw(statement))
          }
        })
    } catch (error) {
      if (!(error instanceof Error)) throw error
      throw this.platform.getExceptionConverter().convertException(error)
    }
  }

  /**
   * Creates a dialect whose lifetime controls one Nitro SQLite connection.
   * Open or query errors propagate through MikroORM.
   * @param options Nitro SQLite options from the ORM configuration.
   * @returns The async Kysely dialect used by this connection.
   * @throws If the configuration has no database file name.
   */
  override createKyselyDialect(options: NitroSQLiteDriverOptions) {
    const { location, readOnly, encryptionKey } = options
    const dbName = this.config.get('dbName')
    if (!dbName) throw new Error('NitroSQLiteDriver requires dbName')
    const onCreateConnection =
      this.options.onCreateConnection ?? this.config.get('onCreateConnection')
    const createExecutor = (): IGenericSqlite => {
      const db = open({
        name: dbName,
        location,
        readOnly,
        encryptionKey,
        connection: 'independent',
      })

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

          // Row-producing statements can leave SQLite's change and rowid counters untouched.
          // MikroORM uses the row count for writes with RETURNING.
          if (result.metadata) return { rows }

          return {
            rows,
            numAffectedRows: BigInt(result.rowsAffected),
            insertId:
              result.insertId == null ? undefined : BigInt(result.insertId),
          }
        },
      }
    }

    return new BaseSqliteDialect(() => {
      const driver = new NitroSQLiteKyselyDriver(
        createExecutor,
        onCreateConnection,
      )
      this.#dialectDriver = driver
      return driver
    })
  }
}

class NitroSQLiteKyselyDriver extends GenericSqliteDriver {
  #hasLease = false

  override acquireConnection() {
    // Kysely's SQLite adapter serializes leases for this driver.
    this.#hasLease = true
    return super.acquireConnection()
  }

  override async releaseConnection(): Promise<void> {
    await super.releaseConnection()
    this.#hasLease = false
  }

  assertCanClose(): void {
    if (this.#hasLease) {
      throw new Error(
        'Cannot close the Nitro SQLite connection while it is busy.',
      )
    }
  }

  override async destroy(): Promise<void> {
    this.assertCanClose()
    await super.destroy()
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

  throw new TypeError('Unsupported Nitro SQLite query parameter type')
}
