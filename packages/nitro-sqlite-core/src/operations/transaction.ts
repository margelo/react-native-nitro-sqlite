import { queueOperationAsync } from '../DatabaseQueue'
import type {
  Transaction,
  SQLiteQueryParams,
  QueryResult,
  QueryResultRow,
  LazyQueryResult,
} from '../types'
import {
  executeAsyncNative,
  executeNative,
  executeRawAsyncNative,
  executeRawNative,
} from './execute'
import { executeLazyAsyncNative, executeLazyNative } from './executeLazy'
import type { NativeRawQueryResult } from '../specs/NativeQueryResult'
import SQLiteError from '../SQLiteError'
import type { DatabaseQueueKey } from '../DatabaseQueue'

/** Queue a transaction for an open managed connection.
 * Use only the supplied `tx` for work on this database inside the callback.
 * A successful callback commits unless it explicitly committed or rolled back;
 * a thrown error rolls back unless the transaction was already finalized.
 * Statements reject before execution if SQLite has implicitly ended the transaction.
 * A caught ABORT constraint error leaves the transaction usable.
 * Failed commits trigger rollback and rejection unless the callback explicitly rolls back.
 * If rollback also fails, the error cause is an AggregateError with both failures.
 * @param dbName Name of the open database.
 * @param transactionCallback Async callback receiving the transaction handle.
 * @param isExclusive Begin an exclusive transaction when true.
 * @param queueKey Managed connection queue identifier; defaults to the database name.
 * @returns The callback's result after the transaction finishes.
 * @throws SQLiteError if BEGIN, the callback, COMMIT, or ROLLBACK fails.
 */
export const transaction = <Result = void>(
  dbName: string,
  transactionCallback: (tx: Transaction) => Promise<Result>,
  isExclusive = false,
  queueKey: DatabaseQueueKey = dbName,
): Promise<Result> => {
  const state: { current: TransactionState } = {
    current: { kind: 'notStarted' },
  }
  const getState = (): TransactionState => state.current
  const pendingAsyncStatements = new Set<Promise<unknown>>()

  const throwIfAsyncPending = () => {
    if (pendingAsyncStatements.size > 0) {
      throw new SQLiteError(
        `Cannot run synchronous operation on transaction ${dbName} while async queries are pending. Await all tx.executeAsync, tx.executeRawAsync, and tx.executeLazyAsync calls first.`,
      )
    }
  }

  const throwIfNotActive = () => {
    if (state.current.kind !== 'active') {
      throw new SQLiteError(
        `Cannot execute query on finalized transaction: ${dbName}`,
      )
    }
  }

  const runOnTransaction = <Value>(run: () => Value): Value => {
    throwIfNotActive()
    throwIfAsyncPending()
    return run()
  }

  const runAsyncOnTransaction = <Value>(
    run: () => Promise<Value>,
  ): Promise<Value> => {
    throwIfNotActive()
    const pending = run()
    pendingAsyncStatements.add(pending)
    pending.then(
      () => pendingAsyncStatements.delete(pending),
      () => pendingAsyncStatements.delete(pending),
    )
    return pending
  }

  const executeOnTransaction = <Row extends QueryResultRow = never>(
    query: string,
    params?: SQLiteQueryParams,
  ): QueryResult<Row> =>
    runOnTransaction(() => executeNative<Row>(dbName, query, params, true))

  const executeAsyncOnTransaction = <Row extends QueryResultRow = never>(
    query: string,
    params?: SQLiteQueryParams,
  ): Promise<QueryResult<Row>> =>
    runAsyncOnTransaction(() =>
      executeAsyncNative<Row>(dbName, query, params, true),
    )

  const executeRawOnTransaction = (
    query: string,
    params?: SQLiteQueryParams,
  ): NativeRawQueryResult =>
    runOnTransaction(() => executeRawNative(dbName, query, params, true))

  const executeRawAsyncOnTransaction = (
    query: string,
    params?: SQLiteQueryParams,
  ): Promise<NativeRawQueryResult> =>
    runAsyncOnTransaction(() =>
      executeRawAsyncNative(dbName, query, params, true),
    )

  const commit = () => {
    if (state.current.kind !== 'active') {
      throw new SQLiteError(
        `Cannot execute commit on finalized transaction: ${dbName}`,
      )
    }
    throwIfAsyncPending()
    try {
      const result = executeNative(dbName, 'COMMIT')
      state.current = { kind: 'committed' }
      return result
    } catch (error) {
      state.current = { kind: 'commitFailed', error }
      throw error
    }
  }

  const rollback = () => {
    if (
      state.current.kind !== 'active' &&
      state.current.kind !== 'commitFailed'
    ) {
      throw new SQLiteError(
        `Cannot execute rollback on finalized transaction: ${dbName}`,
      )
    }
    throwIfAsyncPending()
    const previousState = getState()
    try {
      const result = executeNative(dbName, 'ROLLBACK')
      state.current = { kind: 'rolledBack' }
      return result
    } catch (error) {
      const failure =
        previousState.kind === 'commitFailed'
          ? transactionFinalizationError(previousState.error, error)
          : error
      state.current = { kind: 'rollbackFailed', error: failure }
      throw failure
    }
  }

  // Only the callback below needs `async`; wrapping the queue too would add promise layers.
  // The queue rejects when the database is not open.
  return queueOperationAsync(queueKey, async () => {
    try {
      if (isExclusive) {
        // BEGIN EXCLUSIVE can wait for other connections' locks, so it stays off the JS thread.
        await executeAsyncNative(dbName, 'BEGIN EXCLUSIVE TRANSACTION')
      } else {
        // A deferred BEGIN takes no lock and returns at once, so it runs synchronously
        // like COMMIT instead of making a round trip to the native worker thread.
        executeNative(dbName, 'BEGIN TRANSACTION')
        // The callback still starts after transaction() returns, as it did with an async BEGIN.
        await Promise.resolve()
      }

      state.current = { kind: 'active' }

      const result = await transactionCallback({
        commit,
        execute: executeOnTransaction,
        executeAsync: executeAsyncOnTransaction,
        executeLazy: <Row extends QueryResultRow>(
          query: string,
          params?: SQLiteQueryParams,
        ): LazyQueryResult<Row> =>
          runOnTransaction(() =>
            executeLazyNative<Row>(dbName, query, params, true),
          ),
        executeLazyAsync: <Row extends QueryResultRow>(
          query: string,
          params?: SQLiteQueryParams,
        ): Promise<LazyQueryResult<Row>> =>
          runAsyncOnTransaction(() =>
            executeLazyAsyncNative<Row>(dbName, query, params, true),
          ),
        executeRaw: executeRawOnTransaction,
        executeRawAsync: executeRawAsyncOnTransaction,
        rollback,
      })

      const callbackState = getState()
      if (
        callbackState.kind === 'commitFailed' ||
        callbackState.kind === 'rollbackFailed'
      ) {
        throw callbackState.error
      }
      if (state.current.kind === 'active') commit()

      return result
    } catch (executionError) {
      if (
        state.current.kind === 'active' ||
        state.current.kind === 'commitFailed'
      ) {
        state.current = { kind: 'rollingBack' }
        // All queued native calls must finish before ROLLBACK can run
        // synchronously on this connection.
        await Promise.allSettled(pendingAsyncStatements)
        try {
          executeNative(dbName, 'ROLLBACK')
          state.current = { kind: 'rolledBack' }
        } catch (rollbackError) {
          state.current = { kind: 'rollbackFailed', error: rollbackError }
          throw transactionFinalizationError(executionError, rollbackError)
        }
      }

      throw SQLiteError.fromError(executionError)
    }
  })
}

type TransactionState =
  | {
      kind: 'notStarted' | 'active' | 'committed' | 'rolledBack' | 'rollingBack'
    }
  | { kind: 'commitFailed' | 'rollbackFailed'; error: unknown }

function transactionFinalizationError(
  primary: unknown,
  rollback: unknown,
): SQLiteError {
  const primaryError = SQLiteError.fromError(primary)
  const rollbackError = SQLiteError.fromError(rollback)
  return new SQLiteError(
    `${primaryError.message}\nRollback failed: ${rollbackError.message}`,
    {
      cause: new AggregateError(
        [primaryError, rollbackError],
        'Transaction finalization failed',
      ),
    },
  )
}
