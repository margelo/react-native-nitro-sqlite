import { HybridNitroSQLite } from '../nitro'
import SQLiteError from '../SQLiteError'
import type {
  ExecuteAsyncOptions,
  PreparedStatement,
  QueryResult,
  QueryResultRow,
  SQLiteQueryParams,
} from '../types'
import type { NativeRawQueryResult } from '../specs/NativeQueryResult'
import { buildJSQueryResult } from './execute'
import { rejectWithSQLiteError } from '../nativePromise'
import { queueStatementAsync, startOperationSync } from '../DatabaseQueue'
import type { DatabaseQueueKey } from '../DatabaseQueue'
import { runWithReadCancellation } from './readCancellation'

/**
 * Prepare one SQL statement on an open managed connection for repeated execution.
 * Synchronous preparation throws if the connection is busy. Finalize the returned
 * statement before closing the connection.
 * @param dbName Database name or independent connection ID.
 * @param query SQL statement with optional positional placeholders.
 * @param queueKey Internal managed queue key; omit when using the public API.
 * @returns A statement whose executions use the same connection queue.
 */
export function prepare(
  dbName: string,
  query: string,
  queueKey: DatabaseQueueKey = dbName,
): PreparedStatement {
  try {
    const nativeStatement = startOperationSync(queueKey, () =>
      HybridNitroSQLite.prepare(dbName, query),
    )

    return {
      get isFinalized() {
        return nativeStatement.isFinalized
      },
      execute: <Row extends QueryResultRow = QueryResultRow>(
        params?: SQLiteQueryParams,
      ): QueryResult<Row> => {
        try {
          return startOperationSync(queueKey, () =>
            buildJSQueryResult(nativeStatement.execute(params)),
          )
        } catch (error) {
          throw SQLiteError.fromError(error)
        }
      },
      // Chained instead of `async`, which would add promise layers to every execution.
      // Native code runs executions on the connection's worker in call order, so they
      // queue as statements and several can be submitted without waiting for each result.
      executeAsync: <Row extends QueryResultRow = QueryResultRow>(
        params?: SQLiteQueryParams,
        options?: ExecuteAsyncOptions,
      ): Promise<QueryResult<Row>> => {
        const signal = options?.signal
        return queueStatementAsync(
          queueKey,
          () => {
            const pending =
              signal === undefined
                ? nativeStatement.executeAsync(params)
                : runWithReadCancellation(signal, (cancellation) =>
                    nativeStatement.executeAsync(params, cancellation),
                  )
            return pending.then((result) => buildJSQueryResult<Row>(result))
          },
          signal,
        ).catch(rejectWithSQLiteError)
      },
      executeRaw: (params?: SQLiteQueryParams): NativeRawQueryResult => {
        try {
          return startOperationSync(queueKey, () =>
            nativeStatement.executeRaw(params),
          )
        } catch (error) {
          throw SQLiteError.fromError(error)
        }
      },
      executeRawAsync: (
        params?: SQLiteQueryParams,
        options?: ExecuteAsyncOptions,
      ): Promise<NativeRawQueryResult> => {
        const signal = options?.signal
        return queueStatementAsync(
          queueKey,
          () =>
            signal === undefined
              ? nativeStatement.executeRawAsync(params)
              : runWithReadCancellation(signal, (cancellation) =>
                  nativeStatement.executeRawAsync(params, cancellation),
                ),
          signal,
        ).catch(rejectWithSQLiteError)
      },
      finalize: () => {
        try {
          startOperationSync(queueKey, () => nativeStatement.finalize())
        } catch (error) {
          throw SQLiteError.fromError(error)
        }
      },
    }
  } catch (error) {
    throw SQLiteError.fromError(error)
  }
}
