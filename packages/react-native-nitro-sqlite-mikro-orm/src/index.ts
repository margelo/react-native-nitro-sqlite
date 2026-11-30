import {
  AbstractSqlDriver,
  BaseSqliteConnection,
  SqlitePlatform,
  type Configuration,
  type ConnectionOptions,
} from '@mikro-orm/sql'
import {
  CompiledQuery,
  SqliteAdapter,
  type AbortableOperationOptions,
  type Kysely,
} from 'kysely'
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
 * A replica keeps its explicit database name, driver options, and connection
 * setup hook across reconnects. Omitted settings use the current ORM defaults.
 * The Nitro SQLite 10.4 API returns complete results, so this driver cannot
 * stream query rows.
 */
export class NitroSQLiteDriver extends AbstractSqlDriver<NitroSQLiteConnection> {
  /** @param config The MikroORM configuration for this database. */
  constructor(config: Configuration) {
    super(config, new SqlitePlatform(), NitroSQLiteConnection, ['kysely'])
  }

  /** @internal */
  protected override createReplicas(
    createConnection: (options: ConnectionOptions) => NitroSQLiteConnection,
  ): NitroSQLiteConnection[] {
    const replicas = this.config.get('replicas') ?? []
    let index = 0
    // MikroORM visits replicas in configuration order and fills in defaults.
    // These two settings must retain the distinction between an override and inheritance.
    return super.createReplicas((options) => {
      const replica = replicas[index++]
      return createConnection({
        ...options,
        dbName: replica?.dbName,
        driverOptions: replica?.driverOptions,
      })
    })
  }
}

/** Nitro SQLite options accepted in MikroORM's `driverOptions`. */
export type NitroSQLiteDriverOptions = Pick<
  NitroSQLiteConnectionOptions,
  'location' | 'readOnly' | 'encryptionKey'
>

class NitroSQLiteConnection extends BaseSqliteConnection {
  // MikroORM clears connection options on close but reuses the replica object.
  readonly #replicaOptions =
    this.type === 'read'
      ? {
          dbName: this.options.dbName,
          driverOptions: this.options.driverOptions,
          onCreateConnection: this.options.onCreateConnection,
        }
      : undefined
  #dialectDriver?: NitroSQLiteKyselyDriver

  /** @internal */
  override createKysely(): ReturnType<BaseSqliteConnection['createKysely']> {
    this.options.driverOptions = this.#replicaOptions?.driverOptions
    return super.createKysely()
  }

  /**
   * Close the ORM connection and release its native handle.
   * Close can win before Kysely submits an acquisition. No native handle opens
   * for that caller. Submitted acquisitions remain busy through setup and release.
   * @param force MikroORM's force-close flag.
   * @throws If any query, dump, or transaction is using or waiting for the
   * connection, including first-use initialization. Retry after the work finishes.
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
   * the dump run as written. Result rows are discarded. Run this outside
   * MikroORM-managed transaction callbacks, which hold the required connection.
   * If the dump fails or leaves its own transaction open, the driver rolls back
   * that transaction before releasing the Nitro SQLite connection. Earlier
   * commits and caller-owned transactions are outside this cleanup.
   * Rejected dumps restore the previous foreign_keys and defer_foreign_keys
   * settings before queued work can run. If restoring deferral encounters
   * unresolved foreign-key violations, cleanup leaves that setting unchanged
   * and blocks handle reuse until reconnect. Successful dumps keep their settings.
   * @param dump Trusted SQLite statements with literal values.
   * @throws If the dump contains a NUL character, a statement fails, or the
   * dump leaves its own transaction open. If cleanup fails, reconnect before
   * using the Nitro SQLite handle again.
   */
  override async executeDump(dump: string): Promise<void> {
    if (dump.includes('\0')) {
      throw new Error('SQLite dump contains a NUL character.')
    }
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
    const dbName = this.#replicaOptions?.dbName ?? this.config.get('dbName')
    if (!dbName) throw new Error('NitroSQLiteDriver requires dbName')
    const onCreateConnection =
      this.#replicaOptions?.onCreateConnection ??
      this.config.get('onCreateConnection')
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
  #initialize?: GenericSqliteDriver['init']
  #isClosing = false
  #cleanupFailure?: Error

  constructor(...args: ConstructorParameters<typeof GenericSqliteDriver>) {
    super(...args)
    this.#initialize = this.init
    // Native setup belongs to an acquired lease, including its abort cleanup.
    this.init = async () => {}
  }

  override async acquireConnection(options?: AbortableOperationOptions) {
    this.assertCanAcquire()
    await new Promise<void>((ready) => {
      this.#leases.push(ready)
      if (this.#leases.length === 1) ready()
    })
    try {
      if (options?.signal?.aborted) {
        throw (
          options.signal.reason ??
          Object.assign(new Error('The operation was aborted.'), {
            name: 'AbortError',
          })
        )
      }
      if (this.#cleanupFailure) throw this.#cleanupFailure
      if (this.#initialize) {
        await this.#initialize(options)
        this.#initialize = undefined
      }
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

  recordCleanupFailure(
    error: unknown,
    operation: 'rollback' | 'foreign-key restoration',
  ): void {
    this.#cleanupFailure ??= new Error(
      `Cannot use the Nitro SQLite connection after a failed dump ${operation}. Reconnect to continue.`,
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
  const previousForeignKeys = await readForeignKeySetting(
    connection,
    'foreign_keys',
  )
  const previousDeferredForeignKeys = await readForeignKeySetting(
    connection,
    'defer_foreign_keys',
  )
  try {
    await executeDumpStatements(connection, dump, driver)
  } catch (error) {
    try {
      await restoreForeignKeySetting(
        connection,
        'foreign_keys',
        previousForeignKeys,
      )
      await restoreForeignKeySetting(
        connection,
        'defer_foreign_keys',
        previousDeferredForeignKeys,
      )
    } catch (cleanupError) {
      driver?.recordCleanupFailure(cleanupError, 'foreign-key restoration')
    }
    throw error
  }
}

async function restoreForeignKeySetting(
  connection: Kysely<unknown>,
  setting: 'foreign_keys' | 'defer_foreign_keys',
  previous: boolean,
): Promise<void> {
  if ((await readForeignKeySetting(connection, setting)) === previous) return
  if (setting === 'defer_foreign_keys') {
    // Turning deferral off clears SQLite's violation tracking. Turning it back
    // on cannot recover that tracking. Include temp and attached schemas.
    const { rows: databases } = await connection.executeQuery<{ name: string }>(
      CompiledQuery.raw('PRAGMA database_list'),
    )
    for (const { name } of databases) {
      const schema = `"${name.replaceAll('"', '""')}"`
      const { rows } = await connection.executeQuery(
        CompiledQuery.raw(`PRAGMA ${schema}.foreign_key_check`),
      )
      if (rows.length > 0) {
        throw new Error(
          'Cannot restore defer_foreign_keys with unresolved foreign-key violations.',
        )
      }
    }
  }
  await connection.executeQuery(
    CompiledQuery.raw(`PRAGMA ${setting} = ${previous ? 'ON' : 'OFF'}`),
  )
  // SQLite can silently ignore a setting, including foreign_keys in a transaction.
  if ((await readForeignKeySetting(connection, setting)) !== previous) {
    throw new Error(`SQLite did not restore the ${setting} setting.`)
  }
}

async function readForeignKeySetting(
  connection: Kysely<unknown>,
  setting: 'foreign_keys' | 'defer_foreign_keys',
): Promise<boolean> {
  const { rows } = await connection.executeQuery<Record<string, number>>(
    CompiledQuery.raw(`PRAGMA ${setting}`),
  )
  const value = rows[0]?.[setting]
  if (value !== 0 && value !== 1) {
    throw new Error(`SQLite did not report the ${setting} setting.`)
  }
  return value === 1
}

async function executeDumpStatements(
  connection: Kysely<unknown>,
  dump: string,
  driver?: NitroSQLiteKyselyDriver,
): Promise<void> {
  const execute = (sql: string) =>
    connection.executeQuery(CompiledQuery.raw(sql))
  const rollbackDumpTransaction = async (): Promise<boolean> => {
    try {
      const restoreDeferredForeignKeys = await readForeignKeySetting(
        connection,
        'defer_foreign_keys',
      )
      try {
        await execute('ROLLBACK')
        return true
      } catch (error) {
        // A dump may already have committed, rolled back, or released its outermost savepoint.
        if (
          !(error instanceof Error) ||
          !error.message.endsWith('cannot rollback - no transaction is active')
        ) {
          throw error
        }
      }
      // Even a ROLLBACK with no open transaction clears defer_foreign_keys.
      if (restoreDeferredForeignKeys) {
        await execute('PRAGMA defer_foreign_keys = ON')
      }
      return false
    } catch (error) {
      driver?.recordCleanupFailure(error, 'rollback')
      throw error
    }
  }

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
          const restoreDeferredForeignKeys = await readForeignKeySetting(
            connection,
            'defer_foreign_keys',
          )
          await execute('ROLLBACK')
          if (restoreDeferredForeignKeys) {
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
        await rollbackDumpTransaction()
      } catch {
        // Cleanup already blocked reuse of the handle. Report the original SQL error.
      }
    }
    throw error
  }

  if (ownsTransaction && (await rollbackDumpTransaction())) {
    throw new Error('SQLite dump left an unfinished transaction or savepoint.')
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
