import type {
  NativeQueryResult,
  NativeRawQueryResult,
} from './specs/NativeQueryResult'
import type { NitroSQLiteCursorPage } from './specs/NitroSQLiteCursor.nitro'

/** Options for `open()` and `NitroSQLite.open()`. */
export interface ConnectionOptions {
  /** Database file name. Only one managed connection may use a name at a time. */
  name: string
  /** Directory relative to the platform's database directory. */
  location?: string
  /**
   * Choose a connection to the database file. The default connection is addressed
   * by `name`, so opening it twice throws. Each `independent` connection has its
   * own native handle and operation queue and can share a file with other connections.
   * Defaults to `'default'`.
   */
  connection?: 'default' | 'independent'
  /**
   * Open an existing database without write access. Opening fails if the file does
   * not exist. A read-only connection cannot write, attach, or delete a database.
   * Defaults to `false`.
   */
  readOnly?: boolean
  /**
   * Key for a database built with the licensed SQLite Encryption Extension (SEE).
   * Supply the same nonempty key on every connection to an encrypted file.
   * Passing a key to an existing plaintext database throws; it does not encrypt
   * or migrate that file. A build without SEE rejects any supplied key.
   * @see [Encryption guide](https://sqlite.margelo.com/docs/guides/encryption)
   */
  encryptionKey?: string
}

/** A managed connection bound to one database name. Do not use it after closing or deleting it. */
export interface Connection {
  /** Close the connection. Throws if a queued operation is running or pending. */
  close(): void
  /** Delete the database file and end this connection. Throws if the connection is busy.
   * This also closes the native handle if it is open.
   */
  delete(): void
  /** Attach another database under `alias` for queries against this connection.
   * @param dbNameToAttach File name of the database to attach.
   * @param alias SQL schema name for the attached database.
   * @param location Directory relative to the platform database directory.
   */
  attach(dbNameToAttach: string, alias: string, location?: string): void
  /** Detach the database identified by `alias`.
   * @param alias SQL schema name used when attaching the database.
   */
  detach(alias: string): void
  /** Run a callback in a queued transaction. The callback must use `tx` for database work.
   * It commits on success and rolls back on error unless explicitly finalized.
   * A failed commit triggers rollback and rejection unless the callback explicitly rolls back.
   * If rollback also fails, the error cause is an AggregateError of both failures.
   * Awaiting another queued operation for this database inside the callback deadlocks.
   * Synchronous connection methods throw while this transaction is active.
   * @param transactionCallback Async callback receiving the transaction handle.
   * @returns The callback's result after the transaction finishes.
   */
  transaction: <Result = void>(
    transactionCallback: (tx: Transaction) => Promise<Result>,
  ) => Promise<Result>
  /** Execute one SQL statement synchronously. Throws while the connection is busy. */
  execute: ExecuteQuery
  /** Queue one SQL statement and resolve with its result. */
  executeAsync: ExecuteAsyncQuery
  /** Execute one SQL statement synchronously, returning rows as arrays of column values. Throws while the connection is busy. */
  executeRaw: ExecuteRawQuery
  /** Queue one SQL statement and resolve with rows as arrays of column values. */
  executeRawAsync: ExecuteRawAsyncQuery
  /**
   * Prepare one SQL statement on this connection for repeated execution.
   * Finalize the returned statement before closing the connection.
   * @param query SQL statement with optional positional placeholders.
   */
  prepare(query: string): PreparedStatement
  /** Prepare one read-only SQL query on a private connection to this database's main file.
   * The cursor sees committed data from its first page until it closes. The cursor can
   * outlive this connection and prevents file deletion while open. Requires a thread-safe build.
   * @param query SQL query that returns rows, with optional positional placeholders.
   * @param options Bound values and maximum rows per page.
   * Opening waits for operations already submitted to the native source worker.
   * Await writes or transactions whose results the cursor must include; work queued
   * in JavaScript is not covered by this ordering. Page reads then use a private worker.
   * In rollback-journal mode, a partial read can make writes fail with SQLITE_BUSY.
   * A managed connection retains its original SEE key. Reopen with the new key after rekeying.
   * @returns A cursor. Call `close()` in a `finally` block to release a partial read.
   * @throws SQLiteError if the connection is closed, the options are invalid, or SQLite cannot prepare or bind the query.
   */
  openCursor<Row extends QueryResultRow = QueryResultRow>(
    query: string,
    options?: QueryCursorOptions,
  ): Promise<QueryCursor<Row>>
  /** Execute commands in one exclusive transaction. Throws while the connection is busy.
   * @param commands SQL commands and optional parameter sets.
   * @returns Total affected row count.
   */
  executeBatch(commands: BatchQueryCommand[]): BatchQueryResult
  /** Queue commands in one exclusive transaction.
   * @param commands SQL commands and optional parameter sets.
   * @returns A promise of the total affected row count.
   */
  executeBatchAsync(commands: BatchQueryCommand[]): Promise<BatchQueryResult>
  /** Execute one non-empty SQL command per file line in an exclusive transaction.
   * `location` is a path to the SQL file; multi-line statements are unsupported.
   * @param location Path to the SQL file.
   * @returns Number of executed commands and affected rows.
   * @throws SQLiteError with native category CouldNotLoadFile on an import
   * failure, including the path, failing SQL/line, and any rollback failure.
   * Completed commands are discarded when rollback succeeds.
   */
  loadFile(location: string): FileLoadResult
  /** Queue the file import and resolve with its command and row counts.
   * @param location Path to the SQL file.
   * @returns A promise of the command and affected row counts.
   * @throws SQLiteError with native category CouldNotLoadFile, preserving
   * the original import error and any rollback failure. Rejects asynchronously.
   */
  loadFileAsync(location: string): Promise<FileLoadResult>
  /** Listen for rows that this connection inserts, updates, or deletes.
   * SQLite reports each change through its update hook. NitroSQLite holds the changes until their
   * transaction commits, then calls the listener once with all of them, asynchronously on the JS
   * thread. Notifications wait for earlier work on the connection, so a listener can query it
   * synchronously. When the last listener is removed, buffered changes are dropped before they can
   * reach a replacement listener. Rolled-back changes and changes from a failed statement are not
   * reported.
   * Changes made on other connections, `WITHOUT ROWID` tables, and rows deleted by
   * `ON CONFLICT REPLACE` are not reported either. Changes undone with `ROLLBACK TO` a savepoint
   * are still reported when the outer transaction commits.
   * Closing the connection removes its listeners.
   * @param listener Receives the committed changes in the order SQLite made them.
   * @returns A subscription whose `remove()` stops this listener.
   * @see [Change listeners guide](https://sqlite.margelo.com/docs/guides/change-listeners)
   */
  addChangeListener(
    listener: DatabaseChangeListener,
  ): DatabaseChangeSubscription
}

/** Kind of row change reported by SQLite's update hook. */
export type DatabaseChangeOperation = 'insert' | 'update' | 'delete'

/** One row change committed on a connection. */
export interface DatabaseChange {
  /** Whether the row was inserted, updated, or deleted. */
  operation: DatabaseChangeOperation
  /** Schema of the changed table: `main`, `temp`, or the alias of an attached database. */
  database: string
  /** Name of the changed table. */
  table: string
  /** SQLite rowid of the changed row. It equals an `INTEGER PRIMARY KEY` column, but not other primary keys. */
  rowId: number
}

/** Receives the row changes of one committed transaction. */
export type DatabaseChangeListener = (changes: DatabaseChange[]) => void

/** A registered change listener. */
export interface DatabaseChangeSubscription {
  /** Stop calling the listener, including for pending notifications. Repeated calls do nothing. */
  remove(): void
}

/** SQLite value categories reported in query column metadata. */
export enum ColumnType {
  /** Boolean declaration. */
  BOOLEAN,
  /** Floating point declaration. */
  NUMBER,
  /** Integer declaration. */
  INT64,
  /** Text declaration. */
  TEXT,
  /** Blob declaration. */
  ARRAY_BUFFER,
  /** Missing or unrecognized declaration. */
  NULL_VALUE,
}

/** SQL value. `undefined` binds as SQL NULL; result rows return `null`. */
export type SQLiteValue =
  | boolean
  | number
  | string
  | ArrayBuffer
  | null
  | undefined

/** Positional values for SQL placeholders.
 * Omitted placeholders bind as SQL NULL; an exact count is not required.
 * Extra values and other binding failures throw or reject with the one-based
 * parameter index and SQLite error code/text, without including parameter values.
 * This applies to regular, batch, and prepared statement execution.
 */
export type SQLiteQueryParams = SQLiteValue[]

/** A row keyed by result column names. */
export type QueryResultRow = Record<string, SQLiteValue>

/** Options for opening a query cursor. */
export interface QueryCursorOptions {
  /** Values bound to positional SQL placeholders. */
  readonly params?: SQLiteQueryParams
  /** Maximum rows per page. Must be an integer from 1 to 4096. Defaults to 256. */
  readonly pageSize?: number
}

/** One page of typed rows and their column metadata. */
export interface QueryCursorPage<Row extends QueryResultRow = QueryResultRow>
  extends Omit<NitroSQLiteCursorPage, 'rows'> {
  /** Rows keyed by column name. When names repeat, the last value wins. */
  readonly rows: readonly Row[]
}

/** A paged read over one SQLite snapshot. Consume or close it to release the reader. */
export interface QueryCursor<Row extends QueryResultRow = QueryResultRow> {
  /** Read the next page. If a page fills exactly, the next page can be empty with `done: true`.
   * @returns Up to `pageSize` rows, column metadata, and whether SQLite reached the end.
   * @throws SQLiteError if another page is pending, the cursor is closed or exhausted, or SQLite fails.
   * A SQLite page error closes the cursor and exposes `SQLiteError.sqliteCode`.
   * A submission failure can leave the reader open; always close in a finally block.
   */
  readPage(): Promise<QueryCursorPage<Row>>
  /** Wait for any pending read and release the cursor. Safe to call more than once.
   * If submission fails, retry close; rejection does not guarantee the reader was released.
   */
  close(): Promise<void>
}

/** Query result with a row adapter for TypeORM-style consumers. */
export type QueryResult<Row extends QueryResultRow = QueryResultRow> =
  NativeQueryResult & {
    /** Query rows in a TypeORM-compatible collection. */
    rows: QueryResultRows<Row>
  }

/** Indexable view of query rows. */
export type QueryResultRows<
  Row extends Record<string, SQLiteValue> = Record<string, SQLiteValue>,
> = {
  /** All returned rows. */
  _array: Row[]

  /** Number of returned rows. */
  length: number

  /** Get a row by zero-based index; returns `undefined` when out of range.
   * @param idx Row index.
   */
  item: (idx: number) => Row | undefined
}

/** Execute one SQL statement synchronously and return its typed rows.
 * @param query SQL statement with optional positional placeholders.
 * @param params Values bound to the placeholders.
 */
export type ExecuteQuery = <Row extends QueryResultRow = QueryResultRow>(
  query: string,
  params?: SQLiteQueryParams,
) => QueryResult<Row>

/** Queue one SQL statement and resolve with its typed rows.
 * @param query SQL statement with optional positional placeholders.
 * @param params Values bound to the placeholders.
 */
export type ExecuteAsyncQuery = <Row extends QueryResultRow = QueryResultRow>(
  query: string,
  params?: SQLiteQueryParams,
) => Promise<QueryResult<Row>>

/** Execute one SQL statement synchronously and return rows as arrays of column values.
 * Repeated column names are kept, in the order of `columnNames`.
 * @param query SQL statement with optional positional placeholders.
 * @param params Values bound to the placeholders.
 */
export type ExecuteRawQuery = (
  query: string,
  params?: SQLiteQueryParams,
) => NativeRawQueryResult

/** Queue one SQL statement and resolve with rows as arrays of column values.
 * @param query SQL statement with optional positional placeholders.
 * @param params Values bound to the placeholders.
 */
export type ExecuteRawAsyncQuery = (
  query: string,
  params?: SQLiteQueryParams,
) => Promise<NativeRawQueryResult>

/**
 * A reusable SQL statement bound to the connection that prepared it. Each
 * execution resets the statement and its bindings before applying new values.
 * Finalize it before closing the connection.
 */
export interface PreparedStatement {
  /** Whether `finalize()` has released the native statement. */
  readonly isFinalized: boolean
  /** Execute on the calling thread. Throws if the statement is finalized, its connection is closed, or the managed connection is busy. */
  execute: ExecutePreparedStatement
  /** Queue execution on a background thread and resolve with the query result. */
  executeAsync: ExecutePreparedStatementAsync
  /** Execute on the calling thread like `execute`, returning rows as arrays of column values. */
  executeRaw: ExecuteRawPreparedStatement
  /** Queue execution like `executeAsync` and resolve with rows as arrays of column values. */
  executeRawAsync: ExecuteRawPreparedStatementAsync
  /** Release the native statement. Calling this more than once is safe. */
  finalize(): void
}

/**
 * Execute a prepared statement with optional positional values and return typed rows.
 * Each call replaces the previous parameter bindings.
 * @param params Values bound to the statement's positional placeholders.
 */
export type ExecutePreparedStatement = <
  Row extends QueryResultRow = QueryResultRow,
>(
  params?: SQLiteQueryParams,
) => QueryResult<Row>

/**
 * Queue a prepared statement execution and resolve with typed rows. Calls on the
 * same managed connection run in queue order.
 * @param params Values bound to the statement's positional placeholders.
 */
export type ExecutePreparedStatementAsync = <
  Row extends QueryResultRow = QueryResultRow,
>(
  params?: SQLiteQueryParams,
) => Promise<QueryResult<Row>>

/**
 * Execute a prepared statement and return rows as arrays of column values.
 * Each call replaces the previous parameter bindings.
 * @param params Values bound to the statement's positional placeholders.
 */
export type ExecuteRawPreparedStatement = (
  params?: SQLiteQueryParams,
) => NativeRawQueryResult

/**
 * Queue a prepared statement execution and resolve with rows as arrays of column values.
 * @param params Values bound to the statement's positional placeholders.
 */
export type ExecuteRawPreparedStatementAsync = (
  params?: SQLiteQueryParams,
) => Promise<NativeRawQueryResult>

/** Handle valid only while its transaction callback and SQLite transaction are active.
 * If SQLite implicitly rolls back the transaction, further queries reject before
 * executing SQL, including queries already queued on the background worker.
 * A caught ABORT constraint error leaves the transaction usable.
 */
export interface Transaction {
  /** Commit now. Marks completion only after SQLite accepts COMMIT.
   * On failure, only rollback remains available and the wrapper rejects unless
   * the callback explicitly rolls back. Throws while async queries are pending.
   */
  commit(): NativeQueryResult
  /** Roll back now, including after a failed commit.
   * Marks completion only after SQLite accepts ROLLBACK. A failed rollback
   * rejects the transaction promise even if caught by the callback.
   * Throws while async queries are pending or after successful finalization.
   */
  rollback(): NativeQueryResult
  /** Execute within this transaction on the calling thread. */
  execute: ExecuteQuery
  /** Execute within this transaction on a background thread. */
  executeAsync: ExecuteAsyncQuery
  /** Execute within this transaction on the calling thread, returning rows as arrays of column values. */
  executeRaw: ExecuteRawQuery
  /** Execute within this transaction on a background thread, returning rows as arrays of column values. */
  executeRawAsync: ExecuteRawAsyncQuery
}

/** One command in a batch. A nested `params` array repeats the query for each parameter set. */
export interface BatchQueryCommand {
  /** SQL statement to execute. */
  query: string
  /** One parameter set, or several sets for repeated execution.
   * An empty array skips the command. Omit this field to execute once without bindings.
   */
  params?: SQLiteQueryParams | SQLiteQueryParams[]
}

/** Result of a committed SQL batch. Errors are thrown rather than returned here. */
export interface BatchQueryResult {
  /** Total number of rows changed by the batch. */
  rowsAffected?: number
}

/** Result of importing a SQL file in one transaction. */
export interface FileLoadResult extends BatchQueryResult {
  /** Number of non-empty lines executed as SQL commands. */
  commands?: number
}
