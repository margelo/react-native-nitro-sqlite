import {
  AbstractSqlDriver,
  BaseSqliteConnection,
  SqlitePlatform,
  type Configuration,
} from '@mikro-orm/sql'
import { CompiledQuery, SqliteAdapter, type Kysely } from 'kysely'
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
 * A replica's connection setup hook overrides the current ORM default on every
 * reconnect.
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
  // MikroORM clears connection options on close but reuses the replica object.
  readonly #replicaHook = this.options.onCreateConnection
  #dialectDriver?: NitroSQLiteKyselyDriver

  /**
   * Close the ORM connection and release its native handle.
   * @param force MikroORM's force-close flag.
   * @throws If any query, dump, or transaction is using or waiting for the
   * connection. Retry after the work finishes.
   */
  override async close(force?: boolean): Promise<void> {
    const driver = this.#dialectDriver
    driver?.startClosing()
    try {
      await super.close(force)
    } catch (error) {
      driver?.cancelClosing()
      throw error
    }
    this.#dialectDriver = undefined
  }

  /**
   * Execute an SQLite dump on the ORM connection. Any transaction commands in
   * the dump run as written. Result rows are discarded. On failure, roll back
   * any open transaction started by the dump on the Nitro SQLite connection
   * before releasing it. Earlier commits and caller-owned transactions are
   * outside this cleanup.
   * @param dump SQLite statements with literal values.
   * @throws On the first SQLite error. Later statements do not run. If cleanup
   * fails, reconnect before using the Nitro SQLite handle again.
   */
  override async executeDump(dump: string): Promise<void> {
    await this.ensureConnection()
    try {
      await this.getClient()
        .connection()
        .execute((connection) =>
          executeSqlDump(connection, dump, this.#dialectDriver),
        )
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
  override createKyselyDialect(
    options: NitroSQLiteDriverOptions,
  ): BaseSqliteDialect {
    const { location, readOnly, encryptionKey } = options
    const dbName = this.config.get('dbName')
    if (!dbName) throw new Error('NitroSQLiteDriver requires dbName')
    const onCreateConnection =
      this.#replicaHook ?? this.config.get('onCreateConnection')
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

    return new NitroSQLiteDialect(() => {
      const driver = new NitroSQLiteKyselyDriver(() => {
        driver.assertCanAcquire()
        return createExecutor()
      }, onCreateConnection)
      this.#dialectDriver = driver
      return driver
    })
  }
}

class NitroSQLiteDialect extends BaseSqliteDialect {
  override createAdapter() {
    return new NitroSQLiteAdapter()
  }
}

class NitroSQLiteAdapter extends SqliteAdapter {
  override get supportsMultipleConnections() {
    // Queue leases in the driver so close can see waiters as well as the owner.
    return true
  }
}

class NitroSQLiteKyselyDriver extends GenericSqliteDriver {
  readonly #leases: Array<() => void> = []
  #isClosing = false
  #rollbackFailure?: Error

  override async acquireConnection() {
    this.assertCanAcquire()
    await new Promise<void>((ready) => {
      this.#leases.push(ready)
      if (this.#leases.length === 1) ready()
    })
    try {
      if (this.#rollbackFailure) throw this.#rollbackFailure
      return await super.acquireConnection()
    } catch (error) {
      this.#advanceLease()
      throw error
    }
  }

  override async releaseConnection(): Promise<void> {
    try {
      await super.releaseConnection()
    } finally {
      this.#advanceLease()
    }
  }

  #advanceLease(): void {
    this.#leases.shift()
    this.#leases[0]?.()
  }

  assertCanAcquire(): void {
    if (this.#isClosing) {
      throw new Error('The Nitro SQLite connection is closing.')
    }
  }

  startClosing(): void {
    if (this.#leases.length > 0) {
      throw new Error(
        'Cannot close the Nitro SQLite connection while it is busy.',
      )
    }
    this.#isClosing = true
  }

  cancelClosing(): void {
    this.#isClosing = false
  }

  recordRollbackFailure(error: unknown): void {
    this.#rollbackFailure = new Error(
      'Cannot use the Nitro SQLite connection after a failed dump rollback. Reconnect to continue.',
      { cause: error },
    )
  }

  override async destroy(): Promise<void> {
    this.startClosing()
    try {
      await super.destroy()
    } catch (error) {
      this.cancelClosing()
      throw error
    }
  }
}

async function executeSqlDump(
  connection: Kysely<unknown>,
  dump: string,
  driver?: NitroSQLiteKyselyDriver,
): Promise<void> {
  const execute = (sql: string) =>
    connection.executeQuery(CompiledQuery.raw(sql))
  let ownsTransaction = false
  try {
    for (const { sql, transactionStart } of readDumpStatements(dump)) {
      if (driver && transactionStart === 'savepoint' && !ownsTransaction) {
        // Nitro SQLite 10.4 has no autocommit API. A deferred BEGIN succeeds
        // only outside a transaction. End the probe before the real SAVEPOINT.
        try {
          await execute('BEGIN')
          ownsTransaction = true
        } catch (error) {
          if (
            !(error instanceof Error) ||
            !error.message.endsWith(
              'cannot start a transaction within a transaction',
            )
          ) {
            throw error
          }
        }
        if (ownsTransaction) {
          const { rows } = await connection.executeQuery<{
            defer_foreign_keys: number
          }>(CompiledQuery.raw('PRAGMA defer_foreign_keys'))
          await execute('ROLLBACK')
          if (rows[0]?.defer_foreign_keys === 1) {
            await execute('PRAGMA defer_foreign_keys = ON')
          }
        }
      }
      await execute(sql)
      // Only a successful BEGIN proves that there was no caller transaction.
      // With the lease held, any later transaction also belongs to this dump.
      if (driver && transactionStart === 'begin') ownsTransaction = true
    }
  } catch (error) {
    if (ownsTransaction) {
      try {
        await execute('ROLLBACK')
      } catch (rollbackError) {
        // The dump may have committed earlier or SQLite may have rolled it back.
        if (
          !(rollbackError instanceof Error) ||
          !rollbackError.message.endsWith(
            'cannot rollback - no transaction is active',
          )
        ) {
          driver?.recordRollbackFailure(rollbackError)
        }
      }
    }
    throw error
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
