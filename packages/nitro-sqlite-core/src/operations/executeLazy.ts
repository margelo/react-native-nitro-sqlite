import {
  isDatabaseOpen,
  queueStatementAsync,
  startOperationSync,
} from '../DatabaseQueue'
import type { DatabaseQueueKey } from '../DatabaseQueue'
import SQLiteError from '../SQLiteError'
import { HybridNitroSQLite } from '../nitro'
import { callNativeAsync } from '../nativePromise'
import type {
  LazyQueryResult,
  QueryResultRow,
  SQLiteQueryParams,
} from '../types'

/** Execute one SQL statement synchronously with on-demand row conversion.
 * Uses the managed queue when the database was opened through `open()`.
 * @param dbName Name of an open database.
 * @param query SQL statement with optional positional placeholders.
 * @param params Values bound to the placeholders.
 * @returns The completed result with typed rows.
 * @throws SQLiteError if the managed connection is busy or the statement fails.
 */
export function executeLazy<Row extends QueryResultRow = QueryResultRow>(
  dbName: string,
  query: string,
  params?: SQLiteQueryParams,
): LazyQueryResult<Row> {
  return isDatabaseOpen(dbName)
    ? executeLazyManaged<Row>(dbName, query, params, dbName)
    : executeLazyNative<Row>(dbName, query, params)
}

/** Execute one SQL statement on a background thread with on-demand row conversion.
 * Uses the managed queue when the database was opened through `open()`.
 * @param dbName Name of an open database.
 * @param query SQL statement with optional positional placeholders.
 * @param params Values bound to the placeholders.
 * @returns A promise of the completed result with typed rows.
 * @throws SQLiteError as a rejected promise if the statement fails.
 */
export function executeLazyAsync<Row extends QueryResultRow = QueryResultRow>(
  dbName: string,
  query: string,
  params?: SQLiteQueryParams,
): Promise<LazyQueryResult<Row>> {
  return isDatabaseOpen(dbName)
    ? executeLazyAsyncManaged<Row>(dbName, query, params, dbName)
    : executeLazyAsyncNative<Row>(dbName, query, params)
}

export function executeLazyManaged<Row extends QueryResultRow>(
  dbName: string,
  query: string,
  params: SQLiteQueryParams | undefined,
  queueKey: DatabaseQueueKey,
): LazyQueryResult<Row> {
  return startOperationSync(queueKey, () =>
    executeLazyNative<Row>(dbName, query, params),
  )
}

export function executeLazyAsyncManaged<Row extends QueryResultRow>(
  dbName: string,
  query: string,
  params: SQLiteQueryParams | undefined,
  queueKey: DatabaseQueueKey,
): Promise<LazyQueryResult<Row>> {
  return queueStatementAsync(queueKey, () =>
    executeLazyAsyncNative<Row>(dbName, query, params),
  )
}

export function executeLazyNative<Row extends QueryResultRow>(
  dbName: string,
  query: string,
  params?: SQLiteQueryParams,
  requireTransaction?: boolean,
): LazyQueryResult<Row> {
  try {
    return (
      requireTransaction
        ? HybridNitroSQLite.executeLazy(dbName, query, params, true)
        : HybridNitroSQLite.executeLazy(dbName, query, params)
    ) as LazyQueryResult<Row>
  } catch (error) {
    throw SQLiteError.fromError(error)
  }
}

export function executeLazyAsyncNative<Row extends QueryResultRow>(
  dbName: string,
  query: string,
  params?: SQLiteQueryParams,
  requireTransaction?: boolean,
): Promise<LazyQueryResult<Row>> {
  return callNativeAsync(() =>
    requireTransaction
      ? HybridNitroSQLite.executeLazyAsync(dbName, query, params, true)
      : HybridNitroSQLite.executeLazyAsync(dbName, query, params),
  ) as Promise<LazyQueryResult<Row>>
}
