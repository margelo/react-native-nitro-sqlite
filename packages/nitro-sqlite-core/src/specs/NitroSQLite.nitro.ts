import { Android, iOS, type HybridObject } from 'nitro-core'
import type {
  BatchQueryCommand,
  BatchQueryResult,
  DatabaseChange,
  FileLoadResult,
  SQLiteQueryParams,
} from '../types'
import type {
  NativeQueryResultBinding,
  NativeQueryRows,
  NativeRawQueryResult,
} from './NativeQueryResult'
import type { PreparedStatement } from './PreparedStatement.nitro'

export * from '#nitro/NitroSQLite'
import type { NitroSQLiteCursor } from './NitroSQLiteCursor.nitro'

/** Native database operations exposed through `NitroSQLite.native`.
 * These calls bypass the managed connection queue. Coordinate them with any
 * transaction or pending operation on the same database yourself.
 */
@iOS({
  language: 'c++',
  implementation: {
    className: 'HybridNitroSQLite',
    include: '"hybridObjects/HybridNitroSQLite.hpp"',
  },
})
@Android({
  language: 'c++',
  implementation: {
    className: 'HybridNitroSQLite',
    include: '"hybridObjects/HybridNitroSQLite.hpp"',
  },
})
export declare class NitroSQLite extends HybridObject {
  /** Create a root with its own default and independent connections.
   * @param databaseDirectory Directory that database names and relative
   * locations resolve against, usually `PlatformContext.databaseDirectory`.
   * @param temporaryDirectory Directory for SQLite's temporary files. SQLite
   * reads it once per process, so the first root that passes one sets it.
   * @param legacyDatabaseDirectory Directory that databases are moved out of
   * when they are opened, attached, or dropped.
   * @throws If SQLite's temporary directory can't be configured.
   */
  constructor(
    databaseDirectory: string,
    temporaryDirectory?: string,
    legacyDatabaseDirectory?: string,
  )

  /** Open a name-based default connection, creating the database unless `readOnly` is true.
   * @param dbName Database file name and default connection key.
   * @param location Directory relative to the platform database directory.
   * @param readOnly Open an existing database without write access.
   * @param encryptionKey Optional key for a licensed SEE build. Without SEE, a
   * supplied key throws `EncryptionNotEnabled`. An invalid or wrong key or an
   * existing plaintext database throws `DatabaseCannotBeDecrypted`.
   */
  open(
    dbName: string,
    location?: string,
    readOnly?: boolean,
    encryptionKey?: string,
  ): void
  /** Open a separate native handle, even when the database file is already open.
   * Independent connections require a thread-safe SQLite build.
   * @param dbName Database file name.
   * @param location Directory relative to the platform database directory.
   * @param readOnly Open an existing database without write access.
   * @param encryptionKey Optional SEE key for this handle. Supply the same key
   * on every connection to an encrypted file. Without SEE, a supplied key
   * throws `EncryptionNotEnabled`. An invalid or wrong key or an existing
   * plaintext database throws `DatabaseCannotBeDecrypted`.
   * @returns An opaque ID to pass to native connection operations.
   */
  openConnection(
    dbName: string,
    location?: string,
    readOnly?: boolean,
    encryptionKey?: string,
  ): string
  /** Check whether a native connection ID is still open.
   * @param connectionId ID returned by `openConnection`.
   */
  isConnectionOpen(connectionId: string): boolean
  /** Close a default connection by name or an independent connection by ID. */
  close(dbName: string): void
  /** Delete a database and close the indicated connection if open.
   * Deletion fails while another connection or attachment uses the database file.
   * @param dbName Database file name.
   * @param location Directory relative to the platform database directory.
   * @param connectionId Optional ID of the independent connection to close.
   */
  drop(dbName: string, location?: string, connectionId?: string): void
  /** Attach a database file to an open main database under an SQL schema alias.
   * @param mainDbName Name of the open main database.
   * @param dbNameToAttach File name of the database to attach.
   * @param alias SQL schema name for the attached database.
   * @param location Directory relative to the platform database directory.
   */

  attach(
    mainDbName: string,
    dbNameToAttach: string,
    alias: string,
    location?: string,
  ): void
  /** Detach an attached database by its alias.
   * @param mainDbName Name of the open main database.
   * @param alias SQL schema name used when attaching.
   */
  detach(mainDbName: string, alias: string): void
  /** Execute one SQL statement synchronously on the calling thread.
   * @param dbName Name of an open database.
   * @param query SQL statement with optional positional placeholders.
   * @param params Positional values bound to SQL placeholders.
   * @param requireTransaction Reject before executing SQL if SQLite is in autocommit mode.
   * The check runs under the connection lock, including for queued background calls.
   * Omit for normal execution, including manual BEGIN, COMMIT, and ROLLBACK.
   * @throws If the connection is closed or a required transaction has ended.
   * @returns Native query rows, affected row count, insert ID, and metadata.
   */
  execute(
    dbName: string,
    query: string,
    params?: SQLiteQueryParams,
    requireTransaction?: boolean,
  ): NativeQueryResultBinding
  /** Execute one SQL statement on a background thread.
   * @param dbName Name of an open database.
   * @param query SQL statement with optional positional placeholders.
   * @param params Positional values bound to SQL placeholders.
   * @param onRows Receives leading rows in batches, in order, while SQLite still reads the rest, so
   * JavaScript can convert a batch while the next one is read. Batched rows are not repeated in the
   * result's `results`, which then holds only the rows after the last batch. The promise can settle
   * before the last batches arrive, so wait until `batchedRowCount` rows have arrived.
   * @param rowBatchId Without `onRows`, sends the same batches to the handler set with
   * `setRowBatchHandler`, tagged with this ID. Unlike `onRows`, no function crosses to native code
   * for each query.
   * @param requireTransaction Reject before executing SQL if SQLite is in autocommit mode.
   * The check runs under the connection lock, including for queued background calls.
   * Omit for normal execution, including manual BEGIN, COMMIT, and ROLLBACK.
   * @throws If the connection is closed or a required transaction has ended.
   * @returns A promise of the native query result.
   */
  executeAsync(
    dbName: string,
    query: string,
    params?: SQLiteQueryParams,
    onRows?: (rows: NativeQueryRows) => void,
    rowBatchId?: number,
    requireTransaction?: boolean,
  ): Promise<NativeQueryResultBinding>
  /** Set the function that receives row batches for `executeAsync` calls made with a `rowBatchId`.
   * The managed API sets it on its first async query and relies on it, so replacing it leaves managed
   * async queries with batched rows waiting for rows that never arrive.
   * @param handler Receives the query's row batch ID and its next batch of leading rows, in order.
   * Batches can arrive after the query's promise settles; its `batchedRowCount` says how many rows
   * to expect. A query's next batch is posted to the JS thread only after the handler has returned
   * for the previous one, so frames and other JavaScript work can run between batches. If the query
   * fails, batches that were not posted yet are dropped.
   */
  setRowBatchHandler(
    handler: (rowBatchId: number, rows: NativeQueryRows) => void,
  ): void
  /** Report committed row changes on a connection, or stop reporting them.
   * While a handler is set, SQLite's update hook records each inserted, updated, or deleted row.
   * A rollback discards the recorded changes, and so does a statement that throws. Once no
   * transaction is open, the handler receives the recorded changes, asynchronously on the JS thread.
   * A replacement handler receives only changes recorded after it was set. Closing the
   * connection removes the handler.
   * @param dbName Name or ID of an open database connection.
   * @param handler Receives each batch of committed changes. Omit it to stop reporting changes.
   */
  setChangeHandler(
    dbName: string,
    handler?: (changes: DatabaseChange[]) => void,
  ): void
  /** Execute one SQL statement synchronously on the calling thread, returning rows as arrays of column values.
   * @param dbName Name of an open database.
   * @param query SQL statement with optional positional placeholders.
   * @param params Positional values bound to SQL placeholders.
   * @param requireTransaction Reject before executing SQL if SQLite is in autocommit mode.
   * The check runs under the connection lock, including for queued background calls.
   * Omit for normal execution, including manual BEGIN, COMMIT, and ROLLBACK.
   * @throws If the connection is closed or a required transaction has ended.
   * @returns Column names, rows as value arrays, affected row count, and insert ID.
   */
  executeRaw(
    dbName: string,
    query: string,
    params?: SQLiteQueryParams,
    requireTransaction?: boolean,
  ): NativeRawQueryResult
  /** Execute one SQL statement on a background thread, returning rows as arrays of column values.
   * @param dbName Name of an open database.
   * @param query SQL statement with optional positional placeholders.
   * @param params Positional values bound to SQL placeholders.
   * @param requireTransaction Reject before executing SQL if SQLite is in autocommit mode.
   * The check runs under the connection lock, including for queued background calls.
   * Omit for normal execution, including manual BEGIN, COMMIT, and ROLLBACK.
   * @throws If the connection is closed or a required transaction has ended.
   * @returns A promise of the native raw query result.
   */
  executeRawAsync(
    dbName: string,
    query: string,
    params?: SQLiteQueryParams,
    requireTransaction?: boolean,
  ): Promise<NativeRawQueryResult>
  /** Prepare one SQL statement on an open native connection for repeated execution.
   * Finalize the returned statement before closing its connection.
   * @param dbName Name or ID of an open database connection.
   * @param query SQL statement with optional positional placeholders.
   * @returns A native statement with synchronous and asynchronous execution methods.
   */
  prepare(dbName: string, query: string): PreparedStatement
  /** Prepare a cursor on a private read-only connection to the source's main database file.
   * The cursor can outlive its source, and blocks file deletion while open.
   * Opening waits for operations already submitted to the native source worker.
   * Await writes or transactions whose results the cursor must include; work queued
   * in JavaScript is not covered by this ordering. Page reads use the reader's worker.
   * A partial read can make writes fail with SQLITE_BUSY in rollback-journal mode.
   * The reader has no busy timeout and does not inherit temp tables, attachments, or connection settings.
   * @param dbName Name or ID of an open source connection.
   * @param query One read-only SQL query that returns rows, with optional positional placeholders.
   * @param pageSize Maximum rows per page, from 1 to 4096.
   * @param params Values bound to the placeholders before the first read.
   * @param encryptionKey Current key for a licensed SEE build, if encrypted. The reader
   * does not inherit a key from the source or track SQL rekey operations.
   * @returns A cursor that starts reading when its first page is requested.
   * @throws If the source is closed, SQLite is not thread-safe, or the query cannot be prepared or bound.
   */
  openCursor(
    dbName: string,
    query: string,
    pageSize: number,
    params?: SQLiteQueryParams,
    encryptionKey?: string,
  ): Promise<NitroSQLiteCursor>
  /** Execute commands in one exclusive transaction on the calling thread.
   * An empty batch throws; a failed command rolls back the batch.
   * @param dbName Name of an open database.
   * @param commands SQL commands and optional parameter sets.
   * @returns Total affected row count.
   */
  executeBatch(dbName: string, commands: BatchQueryCommand[]): BatchQueryResult
  /** Execute commands in one exclusive transaction on a background thread.
   * An empty batch rejects; a failed command rolls back the batch.
   * @param dbName Name of an open database.
   * @param commands SQL commands and optional parameter sets.
   * @returns A promise of the total affected row count.
   */
  executeBatchAsync(
    dbName: string,
    commands: BatchQueryCommand[],
  ): Promise<BatchQueryResult>
  /** Import a SQL file in one exclusive transaction on the calling thread.
   * Each non-empty line is treated as one statement.
   * @param dbName Name of an open database.
   * @param location Path to the SQL file.
   * @returns Number of executed commands and affected rows.
   * @throws An Error with native category CouldNotLoadFile on an import
   * failure, including the path, failing SQL/line, and any rollback failure.
   * Completed commands are discarded when rollback succeeds.
   */
  loadFile(dbName: string, location: string): FileLoadResult
  /** Import a SQL file on a background thread.
   * @param dbName Name of an open database.
   * @param location Path to the SQL file.
   * @returns A promise of the command and affected row counts.
   * @throws An Error with native category CouldNotLoadFile, preserving
   * the original import error and any rollback failure. Rejects asynchronously.
   */
  loadFileAsync(dbName: string, location: string): Promise<FileLoadResult>
}
