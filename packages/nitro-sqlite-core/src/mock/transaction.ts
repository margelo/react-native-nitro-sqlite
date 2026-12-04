import type BetterSqlite3 from 'better-sqlite3'
import SQLiteError from '../SQLiteError'
import type { QueryResultRow, SQLiteQueryParams, Transaction } from '../types'
import { asLazyQueryResult, executeQuery, executeRawQuery } from './query'

/** @internal Run a callback while the connection's exclusive queue item owns it. */
export async function runTransaction<Result>(
  database: InstanceType<typeof BetterSqlite3>,
  callback: (tx: Transaction) => Promise<Result>,
): Promise<Result> {
  const state: { kind: 'active' | 'finished' | 'ended' } = { kind: 'active' }
  const pending = new Set<Promise<unknown>>()
  const assertActive = () => {
    if (state.kind === 'finished')
      throw new SQLiteError('Transaction is finalized.')
    if (state.kind === 'ended' || !database.inTransaction) {
      state.kind = 'ended'
      throw new SQLiteError(
        'Cannot execute query because SQLite ended the transaction',
      )
    }
  }
  const assertSync = () => {
    assertActive()
    if (pending.size > 0) {
      throw new SQLiteError(
        'Await all tx.executeAsync, tx.executeRawAsync, and tx.executeLazyAsync calls before a synchronous transaction operation.',
      )
    }
  }
  const track = <Value>(operation: Promise<Value>): Promise<Value> => {
    pending.add(operation)
    operation.then(
      () => pending.delete(operation),
      () => pending.delete(operation),
    )
    return operation
  }
  const finish = (query: 'COMMIT' | 'ROLLBACK') => {
    assertSync()
    const result = executeQuery(database, query)
    state.kind = 'finished'
    return result
  }
  const tx: Transaction = {
    execute: (query, params) => {
      assertSync()
      return executeQuery(database, query, params)
    },
    executeAsync: async <Row extends QueryResultRow = QueryResultRow>(
      query: string,
      params?: SQLiteQueryParams,
    ) => {
      assertActive()
      return track(
        Promise.resolve().then(() => {
          assertActive()
          return executeQuery<Row>(database, query, params)
        }),
      )
    },
    executeLazy: (query, params) => {
      assertSync()
      return asLazyQueryResult(executeQuery(database, query, params))
    },
    executeLazyAsync: async (query, params) => {
      assertActive()
      return track(
        Promise.resolve().then(() => {
          assertActive()
          return asLazyQueryResult(executeQuery(database, query, params))
        }),
      )
    },
    executeRaw: (query, params) => {
      assertSync()
      return executeRawQuery(database, query, params)
    },
    executeRawAsync: async (query, params) => {
      assertActive()
      return track(
        Promise.resolve().then(() => {
          assertActive()
          return executeRawQuery(database, query, params)
        }),
      )
    },
    commit: () => finish('COMMIT'),
    rollback: () => finish('ROLLBACK'),
  }

  database.exec('BEGIN TRANSACTION')
  try {
    const result = await callback(tx)
    if (state.kind === 'ended')
      throw new SQLiteError('SQLite ended the transaction')
    if (state.kind === 'active') finish('COMMIT')
    return result
  } catch (error) {
    if (state.kind !== 'finished') {
      state.kind = 'finished'
      await Promise.allSettled(pending)
      if (database.inTransaction) database.exec('ROLLBACK')
    }
    throw error
  }
}
