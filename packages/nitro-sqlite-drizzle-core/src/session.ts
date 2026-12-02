import { entityKind, fillPlaceholders, NoopLogger, sql } from 'drizzle-orm'
import type {
  Logger,
  Query,
  RelationalSchemaConfig,
  TablesRelationalConfig,
} from 'drizzle-orm'
import {
  SQLitePreparedQuery,
  SQLiteSession,
  SQLiteTransaction,
} from 'drizzle-orm/sqlite-core'
import type {
  PreparedQueryConfig,
  SelectedFieldsOrdered,
  SQLiteAsyncDialect,
  SQLiteExecuteMethod,
  SQLiteTransactionConfig,
} from 'drizzle-orm/sqlite-core'
import { mapResultRow } from 'drizzle-orm/utils'
import type {
  NitroSQLiteConnection,
  NitroSQLiteRawQueryResult,
  SQLiteQueryParams,
  Transaction,
} from 'react-native-nitro-sqlite'
import './drizzle-orm'

/** Logging configuration shared by a session and its transactions. */
export interface NitroSQLiteSessionOptions {
  /** Receives SQL and bound parameters before execution. Omit to disable logging. */
  logger?: Logger
}

/**
 * Executes Drizzle queries through a Nitro SQLite connection or transaction.
 * {@link drizzle} creates sessions for normal use. A session does not close its
 * connection; a transaction-bound session is usable only within its callback.
 * @typeParam TFullSchema Full schema object supplied to Drizzle.
 * @typeParam TSchema Relational table configuration extracted from that schema.
 */
export class NitroSQLiteSession<
  TFullSchema extends Record<string, unknown>,
  TSchema extends TablesRelationalConfig,
> extends SQLiteSession<
  'async',
  NitroSQLiteRawQueryResult,
  TFullSchema,
  TSchema
> {
  /** @internal Drizzle entity discriminator. */
  static override readonly [entityKind]: string = 'NitroSQLiteSession'

  private logger: Logger

  /**
   * Bind a session to an existing connection or active transaction.
   * @param connection Open connection used to start managed transactions.
   * @param client The connection, or the active transaction used for queries.
   * @param dialect Asynchronous SQLite dialect used to compile queries.
   * @param schema Relational schema configuration, or `undefined` when none was supplied.
   * @param options Query logging options, inherited by transactions.
   * @param assertActive Internal callback-scope check, run before executing queries.
   */
  constructor(
    private connection: NitroSQLiteConnection,
    // The connection, or the transaction handle while a transaction runs.
    private client: NitroSQLiteConnection | Transaction,
    dialect: SQLiteAsyncDialect,
    private schema: RelationalSchemaConfig<TSchema> | undefined,
    private options: NitroSQLiteSessionOptions = {},
    private assertActive?: () => void,
  ) {
    super(dialect)
    this.logger = options.logger ?? new NoopLogger()
  }

  /**
   * Create a reusable query wrapper without preparing a native SQLite statement.
   * @typeParam T Result types for the query's execution methods.
   * @param query Compiled SQL and positional parameters, including placeholders.
   * @param fields Ordered selected fields used to decode result rows.
   * @param executeMethod Method invoked by the wrapper's `execute()` call.
   * @param isResponseInArrayMode Whether Drizzle expects positional rows.
   * @param customResultMapper Optional decoder for relational query results.
   * @returns A wrapper bound to this session's client. It needs no disposal.
   */
  prepareQuery<T extends PreparedQueryConfig & { type: 'async' }>(
    query: Query,
    fields: SelectedFieldsOrdered | undefined,
    executeMethod: SQLiteExecuteMethod,
    isResponseInArrayMode: boolean,
    customResultMapper?: (rows: unknown[][]) => unknown,
  ): NitroSQLitePreparedQuery<T> {
    return new NitroSQLitePreparedQuery(
      this.client,
      query,
      this.logger,
      fields,
      executeMethod,
      isResponseInArrayMode,
      customResultMapper,
      this.assertActive,
    )
  }

  /** @internal Bind queries, including prepared queries, to one transaction callback's lifetime. */
  withScope(
    assertActive: () => void,
  ): NitroSQLiteSession<TFullSchema, TSchema> {
    return new NitroSQLiteSession(
      this.connection,
      this.client,
      this.dialect,
      this.schema,
      this.options,
      assertActive,
    )
  }

  /**
   * Hold the connection until an asynchronous transaction callback finishes.
   * Await every query through `tx`; awaiting queries through the outer database
   * waits for this transaction and deadlocks the callback.
   * Await each nested transaction before starting another on the same handle or
   * returning from the callback. Overlapping nested calls reject before running SQL.
   * @typeParam T Callback result type.
   * @param transaction Callback that commits on success and rolls back on failure.
   * @param _config Accepted for Drizzle compatibility. `behavior` is ignored;
   * the connection starts the transaction with `BEGIN`.
   * @returns The callback result after the transaction commits.
   * @throws Rejects with `NitroSQLiteError` on query, callback, or finalization failure.
   * An uncaught `tx.rollback()` rejects with the message `Rollback`.
   */
  override async transaction<T>(
    transaction: (
      tx: NitroSQLiteTransaction<TFullSchema, TSchema>,
    ) => Promise<T>,
    _config?: SQLiteTransactionConfig,
  ): Promise<T> {
    return this.connection.transaction(async (nitroTransaction) => {
      const session = new NitroSQLiteSession<TFullSchema, TSchema>(
        this.connection,
        nitroTransaction,
        this.dialect,
        this.schema,
        this.options,
      )
      const tx = new NitroSQLiteTransaction<TFullSchema, TSchema>(
        'async',
        this.dialect,
        session,
        this.schema,
      )
      return tx.runCallback(transaction)
    })
  }
}

/**
 * Drizzle transaction handle supplied to a transaction callback.
 * Use it for queries and nested transactions only while the callback is active.
 * Await each nested call before using its parent handle again. Descendants must
 * nest through the handle supplied to their own callback, not an ancestor handle.
 * Queries and prepared queries through a child reject after its callback or an
 * ancestor's callback ends, even while the outer transaction remains active.
 * Inherited `rollback()` throws Drizzle's `TransactionRollbackError`; an error
 * escaping the outer callback becomes a `NitroSQLiteError` with message `Rollback`.
 * @typeParam TFullSchema Full schema object supplied to Drizzle.
 * @typeParam TSchema Relational table configuration extracted from that schema.
 */
export class NitroSQLiteTransaction<
  TFullSchema extends Record<string, unknown>,
  TSchema extends TablesRelationalConfig,
> extends SQLiteTransaction<
  'async',
  NitroSQLiteRawQueryResult,
  TFullSchema,
  TSchema
> {
  /** @internal Drizzle entity discriminator. */
  static override readonly [entityKind]: string = 'NitroSQLiteTransaction'

  private nestedState: 'ready' | 'running' | 'closed' = 'ready'

  private parent?: NitroSQLiteTransaction<TFullSchema, TSchema>

  // Savepoint failures leave the stack uncertain, so the outer transaction must fail.
  private context: { failure?: { error: unknown } } = {}

  /**
   * Bind a Drizzle transaction to its own callback scope.
   * @param resultType Drizzle's asynchronous execution mode.
   * @param dialect SQLite SQL compiler.
   * @param transactionSession Session using the outer managed transaction's connection.
   * @param schema Relational schema configuration, if supplied.
   * @param nestedIndex Savepoint depth, starting at zero for the outer transaction.
   */
  constructor(
    resultType: 'async',
    dialect: SQLiteAsyncDialect,
    private readonly transactionSession: NitroSQLiteSession<
      TFullSchema,
      TSchema
    >,
    schema: RelationalSchemaConfig<TSchema> | undefined,
    nestedIndex = 0,
  ) {
    super(
      resultType,
      dialect,
      transactionSession.withScope(() => {
        if (this.isFinished()) {
          throw new Error(
            'Cannot execute query on a finished transaction handle.',
          )
        }
      }),
      schema,
      nestedIndex,
    )
  }

  /**
   * Run a nested transaction using a SQLite savepoint.
   * Only one nested call can be active on this handle. Await it before starting
   * a sibling or using the parent handle. To nest further, use the child handle.
   * Overlap rejects immediately without invoking the callback or executing SQL;
   * calls are not queued because an ancestor call could wait on its own descendant.
   * @typeParam T Nested callback result type.
   * @param transaction Callback whose changes roll back to the savepoint if it throws.
   * @returns The callback result after releasing the savepoint.
   * @throws Rejects on overlap, a finished handle, or a callback that returns with
   * an active child. That child's handle finishes with the parent callback, so its
   * later queries and its call reject. Callback errors roll back and release the
   * savepoint, then reject with the original error. Catch these errors in the
   * parent to continue. Savepoint failures also force the outer transaction to
   * roll back, even if caught. A cleanup failure preserves both errors in an AggregateError cause.
   */
  override async transaction<T>(
    transaction: (
      tx: NitroSQLiteTransaction<TFullSchema, TSchema>,
    ) => Promise<T>,
  ): Promise<T> {
    if (this.isFinished()) {
      throw new Error(
        'Cannot start a nested transaction on a finished transaction handle.',
      )
    }
    if (this.nestedState === 'running') {
      throw new Error(
        'Overlapping nested transactions are not supported. Await the previous transaction call on this handle; use the child handle for deeper nesting.',
      )
    }
    if (this.context.failure) throw this.context.failure.error

    // Reserve the handle before SQL logging or execution can reenter caller code.
    this.nestedState = 'running'
    try {
      return await Promise.resolve().then(() =>
        this.runNestedTransaction(transaction),
      )
    } finally {
      if (this.nestedState === 'running') {
        this.nestedState = 'ready'
      }
    }
  }

  /** @internal Close the callback scope before its savepoint or transaction ends. */
  async runCallback<T>(
    callback: (tx: NitroSQLiteTransaction<TFullSchema, TSchema>) => Promise<T>,
  ): Promise<T> {
    try {
      const result = await callback(this)
      this.finishCallback()
      if (this.context.failure) throw this.context.failure.error
      return result
    } catch (error) {
      try {
        this.finishCallback()
      } catch (cleanupError) {
        throw new Error(
          'Transaction callback and nested transaction cleanup failed',
          {
            cause: new AggregateError([error, cleanupError]),
          },
        )
      }
      throw error
    }
  }

  private finishCallback(): void {
    const hasActiveChild = this.nestedState === 'running'
    // Closing this scope also finishes every descendant, so cleanup need not wait for them.
    this.nestedState = 'closed'
    if (hasActiveChild) {
      throw new Error(
        'Await every nested transaction call before its parent callback finishes.',
      )
    }
  }

  private isFinished(): boolean {
    return this.nestedState === 'closed' || (this.parent?.isFinished() ?? false)
  }

  private async runNestedTransaction<T>(
    transaction: (
      tx: NitroSQLiteTransaction<TFullSchema, TSchema>,
    ) => Promise<T>,
  ): Promise<T> {
    const savepointName = `sp${this.nestedIndex}`
    const tx = new NitroSQLiteTransaction<TFullSchema, TSchema>(
      'async',
      this.dialect,
      this.transactionSession,
      this.schema,
      this.nestedIndex + 1,
    )
    tx.context = this.context
    tx.parent = this
    await this.runSavepoint(`savepoint ${savepointName}`)
    try {
      const result = await tx.runCallback(transaction)
      await this.runSavepoint(`release savepoint ${savepointName}`)
      return result
    } catch (error) {
      // A finished parent already ended or will roll back past this savepoint.
      if (this.isFinished()) throw error
      try {
        await this.runSavepoint(`rollback to savepoint ${savepointName}`)
        await this.runSavepoint(`release savepoint ${savepointName}`)
      } catch (cleanupError) {
        throw new Error('Nested transaction rollback or release failed', {
          cause: new AggregateError([error, cleanupError]),
        })
      }
      throw error
    }
  }

  private async runSavepoint(query: string): Promise<void> {
    if (this.isFinished()) {
      throw new Error('Cannot execute query on a finished transaction handle.')
    }
    try {
      await this.transactionSession.run(sql.raw(query))
    } catch (error) {
      this.context.failure ??= { error }
      throw error
    }
  }
}

/**
 * Reusable compiled Drizzle query with asynchronous execution and row decoding.
 * Each execution binds fresh placeholder values. No native prepared statement is
 * retained, so no finalization is needed. A transaction-bound query must finish
 * before its callback returns; other queries require an open connection.
 * @typeParam T Result types supplied by Drizzle for each execution method.
 */
export class NitroSQLitePreparedQuery<
  T extends PreparedQueryConfig = PreparedQueryConfig,
> extends SQLitePreparedQuery<{
  type: 'async'
  run: NitroSQLiteRawQueryResult
  all: T['all']
  get: T['get']
  values: T['values']
  execute: T['execute']
}> {
  /** @internal Drizzle entity discriminator. */
  static override readonly [entityKind]: string = 'NitroSQLitePreparedQuery'

  /**
   * Create a query wrapper without executing SQL.
   * @param client Open connection or active transaction used for execution.
   * @param query Compiled SQL and positional parameters, including placeholders.
   * @param logger Receives each query before execution.
   * @param fields Ordered selected fields used to decode result rows.
   * @param executeMethod Method invoked by `execute()`.
   * @param _isResponseInArrayMode Whether Drizzle expects positional rows.
   * @param customResultMapper Optional decoder for relational query results.
   * @param assertActive Internal transaction callback-scope check, run at execution.
   */
  constructor(
    private client: NitroSQLiteConnection | Transaction,
    query: Query,
    private logger: Logger,
    private fields: SelectedFieldsOrdered | undefined,
    executeMethod: SQLiteExecuteMethod,
    private _isResponseInArrayMode: boolean,
    private customResultMapper?: (rows: unknown[][]) => unknown,
    private assertActive?: () => void,
  ) {
    super('async', executeMethod, query)
  }

  /**
   * Execute SQL and return Nitro SQLite's raw result, including affected rows.
   * @param placeholderValues Values for every named placeholder in the query.
   * @returns Raw positional rows, column names, and execution metadata.
   * @throws Rejects on missing placeholders, invalid bindings, SQLite errors,
   * or a closed connection or finalized transaction.
   */
  async run(
    placeholderValues?: Record<string, unknown>,
  ): Promise<NitroSQLiteRawQueryResult> {
    return this.client.executeRawAsync(
      this.query.sql,
      this.bindParams(placeholderValues),
    )
  }

  /**
   * Execute SQL and decode every row with the selected fields or custom mapper.
   * Without either, rows are objects keyed by SQLite column names.
   * @param placeholderValues Values for every named placeholder in the query.
   * @returns All decoded rows, or the custom mapper's result.
   * @throws Rejects on binding, query, or decoding errors, including an inactive client.
   */
  async all(placeholderValues?: Record<string, unknown>): Promise<T['all']> {
    const { fields, customResultMapper } = this
    if (!fields && !customResultMapper) {
      const result = await this.client.executeAsync(
        this.query.sql,
        this.bindParams(placeholderValues),
      )
      return result.results
    }

    const rows = (await this.values(placeholderValues)) as unknown[][]
    if (customResultMapper) {
      return customResultMapper(rows) as T['all']
    }
    return rows.map((row) =>
      mapResultRow(fields!, row, this.joinsNotNullableMap),
    )
  }

  /**
   * Execute SQL and decode its first row.
   * @param placeholderValues Values for every named placeholder in the query.
   * @returns The first decoded row, `undefined` if empty, or the custom mapper's result.
   * @throws Rejects on binding, query, or decoding errors, including an inactive client.
   */
  async get(placeholderValues?: Record<string, unknown>): Promise<T['get']> {
    const { fields, customResultMapper } = this
    if (!fields && !customResultMapper) {
      const result = await this.client.executeAsync(
        this.query.sql,
        this.bindParams(placeholderValues),
      )
      return result.results[0]
    }

    const rows = (await this.values(placeholderValues)) as unknown[][]
    const row = rows[0]
    if (!row) {
      return undefined
    }
    if (customResultMapper) {
      return customResultMapper(rows) as T['get']
    }
    return mapResultRow(fields!, row, this.joinsNotNullableMap)
  }

  /**
   * Execute SQL and return positional rows without Drizzle field decoding.
   * @param placeholderValues Values for every named placeholder in the query.
   * @returns Row arrays in SQLite's selected-column order.
   * @throws Rejects on binding or query errors, including an inactive client.
   */
  async values(
    placeholderValues?: Record<string, unknown>,
  ): Promise<T['values']> {
    const result = await this.client.executeRawAsync(
      this.query.sql,
      this.bindParams(placeholderValues),
    )
    return result.rows
  }

  /** @internal */
  isResponseInArrayMode(): boolean {
    return this._isResponseInArrayMode
  }

  private bindParams(
    placeholderValues: Record<string, unknown> | undefined,
  ): SQLiteQueryParams {
    this.assertActive?.()
    const params = fillPlaceholders(
      this.query.params,
      placeholderValues ?? {},
    ).map((value) =>
      ArrayBuffer.isView(value)
        ? new Uint8Array(
            value.buffer,
            value.byteOffset,
            value.byteLength,
          ).slice().buffer
        : value,
    )
    this.logger.logQuery(this.query.sql, params)
    // The logger can reenter caller code that finishes the scope.
    this.assertActive?.()
    return params as SQLiteQueryParams
  }
}
