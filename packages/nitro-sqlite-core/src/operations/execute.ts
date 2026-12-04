import type { ReadCancellationSignal } from '../types'
import { HybridNitroSQLite } from '../nitro'
import type {
  ExecuteAsyncOptions,
  QueryResult,
  QueryResultRow,
  SQLiteQueryParams,
} from '../types'
import SQLiteError from '../SQLiteError'
import { callNativeAsync, rejectWithSQLiteError } from '../nativePromise'
import type {
  NativeQueryResult,
  NativeQueryRows,
  NativeRawQueryResult,
} from '../specs/NativeQueryResult'
import {
  isDatabaseOpen,
  queueStatementAsync,
  startOperationSync,
} from '../DatabaseQueue'
import type { DatabaseQueueKey } from '../DatabaseQueue'
import { runWithReadCancellation } from './readCancellation'
import type { ReadCancellation } from '../specs/ReadCancellation.nitro'

/** Execute one SQL statement synchronously by database name.
 * Uses the managed queue when the database has an open managed connection.
 * @param dbName Name of an open native database.
 * @param query SQL statement with optional positional placeholders.
 * @param params Values bound to the placeholders.
 * @returns The query result with typed rows.
 */
export function execute<Row extends QueryResultRow = never>(
  dbName: string,
  query: string,
  params?: SQLiteQueryParams,
): QueryResult<Row> {
  if (!isDatabaseOpen(dbName)) {
    return executeNative(dbName, query, params)
  }

  return executeManaged(dbName, query, params)
}

export function executeManaged<Row extends QueryResultRow = never>(
  dbName: string,
  query: string,
  params?: SQLiteQueryParams,
  queueKey: DatabaseQueueKey = dbName,
): QueryResult<Row> {
  return startOperationSync(queueKey, () =>
    executeNative(dbName, query, params),
  )
}

export function executeNative<Row extends QueryResultRow = never>(
  dbName: string,
  query: string,
  params?: SQLiteQueryParams,
  requireTransaction?: boolean,
): QueryResult<Row> {
  try {
    const nativeResult = requireTransaction
      ? HybridNitroSQLite.execute(dbName, query, params, true)
      : HybridNitroSQLite.execute(dbName, query, params)
    return buildJSQueryResult<Row>(nativeResult)
  } catch (error) {
    throw SQLiteError.fromError(error)
  }
}

/** Execute one SQL statement asynchronously by database name.
 * Uses the managed queue when the database has an open managed connection.
 * @param dbName Name of an open native database.
 * @param query SQL statement with optional positional placeholders.
 * @param params Values bound to the placeholders.
 * @param options Optional cancellation signal for reads.
 * @returns A promise of the query result with typed rows.
 */
export function executeAsync<Row extends QueryResultRow = never>(
  dbName: string,
  query: string,
  params?: SQLiteQueryParams,
  options?: ExecuteAsyncOptions,
): Promise<QueryResult<Row>> {
  const signal = options?.signal
  if (!isDatabaseOpen(dbName)) {
    return executeAsyncNative(dbName, query, params, undefined, signal)
  }

  return executeAsyncManaged(dbName, query, params, dbName, signal)
}

export function executeAsyncManaged<Row extends QueryResultRow = never>(
  dbName: string,
  query: string,
  params?: SQLiteQueryParams,
  queueKey: DatabaseQueueKey = dbName,
  signal?: ReadCancellationSignal,
): Promise<QueryResult<Row>> {
  return queueStatementAsync(
    queueKey,
    () => executeAsyncNative<Row>(dbName, query, params, undefined, signal),
    signal,
  )
}

export function executeAsyncNative<Row extends QueryResultRow = never>(
  dbName: string,
  query: string,
  params?: SQLiteQueryParams,
  requireTransaction?: boolean,
  signal?: ReadCancellationSignal,
): Promise<QueryResult<Row>> {
  if (signal !== undefined) {
    return runWithReadCancellation(signal, (cancellation) =>
      executeAsyncWithRows<Row>(
        dbName,
        query,
        params,
        requireTransaction,
        cancellation,
      ),
    )
  }
  return executeAsyncWithRows<Row>(dbName, query, params, requireTransaction)
}

function executeAsyncWithRows<Row extends QueryResultRow = never>(
  dbName: string,
  query: string,
  params?: SQLiteQueryParams,
  requireTransaction?: boolean,
  cancellation?: ReadCancellation,
): Promise<QueryResult<Row>> {
  // Not `async`: every extra promise layer is a measurable part of a short query's cost.
  // Large results arrive in batches, so rows are converted while SQLite reads the rest.
  if (!hasRowBatchHandler && cancellation === undefined) {
    return executeAsyncWithRowCallback<Row>(
      dbName,
      query,
      params,
      requireTransaction,
    )
  }
  const rowBatchId = nextRowBatchId()
  const batches: PendingRowBatches = {}
  pendingRowBatches.set(rowBatchId, batches)
  let nativeResult: Promise<NativeQueryResult>
  try {
    nativeResult =
      cancellation !== undefined
        ? HybridNitroSQLite.executeAsync(
            dbName,
            query,
            params,
            undefined,
            rowBatchId,
            requireTransaction,
            cancellation,
          )
        : requireTransaction
          ? HybridNitroSQLite.executeAsync(
              dbName,
              query,
              params,
              undefined,
              rowBatchId,
              true,
            )
          : HybridNitroSQLite.executeAsync(
              dbName,
              query,
              params,
              undefined,
              rowBatchId,
            )
  } catch (error) {
    pendingRowBatches.delete(rowBatchId)
    return Promise.reject(SQLiteError.fromError(error))
  }
  return nativeResult.then(
    (result) => buildResultAfterRowBatches<Row>(result, rowBatchId, batches),
    (error: unknown) => {
      pendingRowBatches.delete(rowBatchId)
      return rejectWithSQLiteError(error)
    },
  )
}

type PendingRowBatches = {
  rows?: QueryResultRow[]
  waiter?: {
    batchedRowCount: number
    resume: (rows: QueryResultRow[]) => void
  }
}

// Only active queries can receive batches. A native callback already posted to JS can outlive its query.
const pendingRowBatches = new Map<number, PendingRowBatches>()
// Older native builds have no handler and get a callback per query instead.
const hasRowBatchHandler =
  typeof HybridNitroSQLite.setRowBatchHandler === 'function'
let lastRowBatchId = 0

function nextRowBatchId(): number {
  if (lastRowBatchId === 0) {
    HybridNitroSQLite.setRowBatchHandler((rowBatchId, rows) => {
      const batches = pendingRowBatches.get(rowBatchId)
      if (batches === undefined) return
      batches.rows = appendRows(batches.rows, rows)
      if (
        batches.waiter &&
        batches.rows.length >= batches.waiter.batchedRowCount
      ) {
        pendingRowBatches.delete(rowBatchId)
        batches.waiter.resume(batches.rows)
      }
    })
  }
  lastRowBatchId++
  return lastRowBatchId
}

// Nitro returns an already resolved promise when the query finishes before JavaScript receives its
// promise, so the result can arrive before row batches that are still queued for the JS thread.
function buildResultAfterRowBatches<Row extends QueryResultRow>(
  result: NativeQueryResult,
  rowBatchId: number,
  batches: PendingRowBatches,
): QueryResult<Row> | Promise<QueryResult<Row>> {
  const batchedRowCount = result.batchedRowCount ?? 0
  const receivedRowCount = batches.rows?.length ?? 0
  if (receivedRowCount >= batchedRowCount) {
    pendingRowBatches.delete(rowBatchId)
    return buildJSQueryResult<Row>(result, batches.rows as Row[] | undefined)
  }

  return new Promise((resolve, reject) => {
    batches.waiter = {
      batchedRowCount,
      resume: (rows) => {
        try {
          resolve(buildJSQueryResult<Row>(result, rows as Row[]))
        } catch (error) {
          reject(error)
        }
      },
    }
  })
}

function executeAsyncWithRowCallback<Row extends QueryResultRow>(
  dbName: string,
  query: string,
  params?: SQLiteQueryParams,
  requireTransaction?: boolean,
): Promise<QueryResult<Row>> {
  let leadingRows: Row[] | undefined
  let receivedBatchCount = 0
  let receivedRowCount = 0
  let resume: (() => void) | undefined
  const onRows = (rows: NativeQueryRows) => {
    leadingRows = appendRows(leadingRows, rows as Row[])
    receivedBatchCount++
    receivedRowCount += rows.length
    resume?.()
  }
  return callNativeAsync(() =>
    requireTransaction
      ? HybridNitroSQLite.executeAsync(
          dbName,
          query,
          params,
          onRows,
          undefined,
          true,
        )
      : HybridNitroSQLite.executeAsync(dbName, query, params, onRows),
  ).then((result) => {
    const expectedBatchCount = result.rowBatchCount ?? 0
    const expectedRowCount = result.batchedRowCount ?? 0
    const hasReceivedAllRows = () =>
      receivedBatchCount >= expectedBatchCount &&
      receivedRowCount >= expectedRowCount
    const buildResult = () => buildJSQueryResult<Row>(result, leadingRows)
    if (hasReceivedAllRows()) return buildResult()
    return new Promise((resolve) => {
      resume = () => {
        if (hasReceivedAllRows()) resolve(buildResult())
      }
    })
  })
}

function appendRows<Row>(leadingRows: Row[] | undefined, rows: Row[]): Row[] {
  if (leadingRows === undefined) return rows
  Array.prototype.push.apply(leadingRows, rows)
  return leadingRows
}

/** Execute one SQL statement synchronously by database name, returning rows as arrays.
 * Uses the default managed connection's queue when the database was opened through `open()`.
 * Otherwise, calls the open native database directly.
 * @param dbName Name of an open database.
 * @param query SQL statement with optional positional placeholders.
 * @param params Values bound to the placeholders.
 * @returns Rows and column names in SQL column order, with affected row count and insert ID.
 * @throws SQLiteError if the managed connection is busy or the query fails.
 */
export function executeRaw(
  dbName: string,
  query: string,
  params?: SQLiteQueryParams,
): NativeRawQueryResult {
  if (!isDatabaseOpen(dbName)) {
    return executeRawNative(dbName, query, params)
  }

  return executeRawManaged(dbName, query, params)
}

export function executeRawManaged(
  dbName: string,
  query: string,
  params?: SQLiteQueryParams,
  queueKey: DatabaseQueueKey = dbName,
): NativeRawQueryResult {
  return startOperationSync(queueKey, () =>
    executeRawNative(dbName, query, params),
  )
}

export function executeRawNative(
  dbName: string,
  query: string,
  params?: SQLiteQueryParams,
  requireTransaction?: boolean,
): NativeRawQueryResult {
  try {
    return requireTransaction
      ? HybridNitroSQLite.executeRaw(dbName, query, params, true)
      : HybridNitroSQLite.executeRaw(dbName, query, params)
  } catch (error) {
    throw SQLiteError.fromError(error)
  }
}

/** Execute one SQL statement asynchronously by database name, returning rows as arrays.
 * Uses the default managed connection's queue when the database was opened through `open()`.
 * Otherwise, calls the open native database directly.
 * @param dbName Name of an open database.
 * @param query SQL statement with optional positional placeholders.
 * @param params Values bound to the placeholders.
 * @param options Optional cancellation signal for reads.
 * @returns A promise of rows and column names in SQL column order, with affected row count and insert ID.
 * @throws SQLiteError as a rejected promise if the query fails.
 */
export function executeRawAsync(
  dbName: string,
  query: string,
  params?: SQLiteQueryParams,
  options?: ExecuteAsyncOptions,
): Promise<NativeRawQueryResult> {
  const signal = options?.signal
  if (!isDatabaseOpen(dbName)) {
    return executeRawAsyncNative(dbName, query, params, undefined, signal)
  }

  return executeRawAsyncManaged(dbName, query, params, dbName, signal)
}

export function executeRawAsyncManaged(
  dbName: string,
  query: string,
  params: SQLiteQueryParams | undefined,
  queueKey: DatabaseQueueKey,
  signal?: ReadCancellationSignal,
): Promise<NativeRawQueryResult> {
  return queueStatementAsync(
    queueKey,
    () => executeRawAsyncNative(dbName, query, params, undefined, signal),
    signal,
  )
}

export function executeRawAsyncNative(
  dbName: string,
  query: string,
  params?: SQLiteQueryParams,
  requireTransaction?: boolean,
  signal?: ReadCancellationSignal,
): Promise<NativeRawQueryResult> {
  if (signal !== undefined) {
    return runWithReadCancellation(signal, (cancellation) =>
      HybridNitroSQLite.executeRawAsync(
        dbName,
        query,
        params,
        requireTransaction,
        cancellation,
      ),
    )
  }
  return callNativeAsync(() =>
    requireTransaction
      ? HybridNitroSQLite.executeRawAsync(dbName, query, params, true)
      : HybridNitroSQLite.executeRawAsync(dbName, query, params),
  )
}

export function buildJSQueryResult<Row extends QueryResultRow = never>(
  result: NativeQueryResult,
  leadingRows?: Row[],
): QueryResult<Row> {
  const resultWithRows = result as QueryResult<Row> & { results: Row[] }
  if (leadingRows !== undefined) {
    Array.prototype.push.apply(leadingRows, result.results as Row[])
    resultWithRows.results = leadingRows
  }
  const results = resultWithRows.results

  resultWithRows.rows = {
    _array: results,
    length: results.length,
    item: (idx: number) => results[idx],
  }

  return resultWithRows
}
