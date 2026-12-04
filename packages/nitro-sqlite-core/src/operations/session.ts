import { HybridNitroSQLite } from '../nitro'
import { transaction } from './transaction'
import type {
  BatchQueryCommand,
  Connection,
  ConnectionOptions,
  Transaction,
  SQLiteQueryParams,
  QueryResultRow,
  QueryResult,
  LazyQueryResult,
} from '../types'
import { callNativeAsync } from '../nativePromise'
import {
  executeAsyncManaged,
  executeManaged,
  executeRawAsyncManaged,
  executeRawManaged,
} from './execute'
import { executeLazyAsyncManaged, executeLazyManaged } from './executeLazy'
import { executeBatch, executeBatchAsync } from './executeBatch'
import { prepare } from './prepare'
import { createChangeListeners } from './changeListeners'
import SQLiteError from '../SQLiteError'
import {
  closeDatabaseQueue,
  getDatabaseQueue,
  isDatabaseOpen,
  openDatabaseQueue,
  queueStatementAsync,
  startOperationSync,
} from '../DatabaseQueue'
import type { DatabaseQueueKey } from '../DatabaseQueue'

/**
 * Open a database and return a managed connection. The default connection is
 * addressed by its name, and opening it twice throws. Set `connection` to
 * `'independent'` to open another native handle to the same file. Async calls
 * on each connection run in call order. An optional `encryptionKey` requires
 * a native build with SQLite SEE; it does not encrypt an existing plaintext file.
 * @param options Database name, optional directory, connection mode, read-only setting, and SEE key.
 * @returns A connection bound to the opened native handle.
 * @throws `SQLiteError` with type `EncryptionNotEnabled` when a key is
 * supplied without SEE, or `DatabaseCannotBeDecrypted` for an invalid key,
 * wrong key, or existing plaintext database.
 * @see [Encryption guide](https://sqlite.margelo.com/docs/guides/encryption)
 */
export function open(options: ConnectionOptions): Connection {
  const { name, location: databaseLocation, connection, readOnly } = options
  const { connectionId, queueKey } = openNativeConnection(options)
  const connectionQueue = getDatabaseQueue(queueKey)
  const changeListeners = createChangeListeners(connectionId, connectionQueue)

  const assertCurrentConnection = () => {
    if (
      !isDatabaseOpen(queueKey) ||
      getDatabaseQueue(queueKey) !== connectionQueue
    ) {
      throw new SQLiteError(
        `Database ${name} is not open. There is no connection to the database.`,
      )
    }
  }

  const assertNoReplacement = () => {
    if (
      isDatabaseOpen(queueKey) &&
      getDatabaseQueue(queueKey) !== connectionQueue
    ) {
      throw new SQLiteError(
        `Database ${name} has been reopened with another connection.`,
      )
    }
  }

  const runSyncOperation = <Result>(
    callback: () => Result,
    queueOptions?: Parameters<typeof startOperationSync>[2],
  ): Result => {
    try {
      assertCurrentConnection()
      return startOperationSync(queueKey, callback, queueOptions)
    } catch (error) {
      throw SQLiteError.fromError(error)
    }
  }

  const runOperation = <Result>(callback: () => Result): Result => {
    assertCurrentConnection()
    return callback()
  }

  // Like an `async` wrapper, reports a closed connection as a rejection, without its extra promise.
  const runAsyncOperation = <Result>(
    callback: () => Promise<Result>,
  ): Promise<Result> => {
    try {
      assertCurrentConnection()
    } catch (error) {
      return Promise.reject(error)
    }
    return callback()
  }

  return {
    close: () => {
      runSyncOperation(() => HybridNitroSQLite.close(connectionId), {
        requiresEmptyQueue: true,
      })
      closeDatabaseQueue(queueKey)
      changeListeners.clear()
    },
    delete: () => {
      if (readOnly) {
        throw new SQLiteError(`Cannot delete read-only database ${name}.`)
      }

      let dropFailed = false
      try {
        assertNoReplacement()
        const drop = () => {
          try {
            if (connection === 'independent') {
              HybridNitroSQLite.drop(name, databaseLocation, connectionId)
            } else {
              HybridNitroSQLite.drop(name, databaseLocation)
            }
            changeListeners.clear()
          } catch (error) {
            dropFailed = true
            throw error
          }
        }

        if (!isDatabaseOpen(queueKey)) {
          drop()
          return
        }

        startOperationSync(queueKey, drop, { requiresEmptyQueue: true })
        closeDatabaseQueue(queueKey)
      } catch (error) {
        if (
          dropFailed &&
          isDatabaseOpen(queueKey) &&
          getDatabaseQueue(queueKey) === connectionQueue &&
          !HybridNitroSQLite.isConnectionOpen(connectionId)
        ) {
          closeDatabaseQueue(queueKey)
          changeListeners.clear()
        }
        throw SQLiteError.fromError(error)
      }
    },
    attach: (dbNameToAttach: string, alias: string, location?: string) =>
      runSyncOperation(() =>
        HybridNitroSQLite.attach(connectionId, dbNameToAttach, alias, location),
      ),
    detach: (alias: string) =>
      runSyncOperation(() => HybridNitroSQLite.detach(connectionId, alias)),
    transaction: <Result = void>(fn: (tx: Transaction) => Promise<Result>) =>
      runAsyncOperation(() => transaction(connectionId, fn, false, queueKey)),
    execute: <Row extends QueryResultRow = never>(
      query: string,
      params?: SQLiteQueryParams,
    ): QueryResult<Row> =>
      runOperation(() => executeManaged(connectionId, query, params, queueKey)),
    executeAsync: <Row extends QueryResultRow = never>(
      query: string,
      params?: SQLiteQueryParams,
    ): Promise<QueryResult<Row>> =>
      runAsyncOperation(() =>
        executeAsyncManaged<Row>(connectionId, query, params, queueKey),
      ),
    executeLazy: <Row extends QueryResultRow>(
      query: string,
      params?: SQLiteQueryParams,
    ): LazyQueryResult<Row> =>
      runOperation(() =>
        executeLazyManaged<Row>(connectionId, query, params, queueKey),
      ),
    executeLazyAsync: <Row extends QueryResultRow>(
      query: string,
      params?: SQLiteQueryParams,
    ): Promise<LazyQueryResult<Row>> =>
      runAsyncOperation(() =>
        executeLazyAsyncManaged<Row>(connectionId, query, params, queueKey),
      ),
    executeRaw: (query: string, params?: SQLiteQueryParams) =>
      runOperation(() =>
        executeRawManaged(connectionId, query, params, queueKey),
      ),
    executeRawAsync: (query: string, params?: SQLiteQueryParams) =>
      runAsyncOperation(() =>
        executeRawAsyncManaged(connectionId, query, params, queueKey),
      ),
    prepare: (query: string) =>
      runOperation(() => prepare(connectionId, query, queueKey)),
    executeBatch: (commands: BatchQueryCommand[]) =>
      runOperation(() => executeBatch(connectionId, commands, queueKey)),
    executeBatchAsync: (commands: BatchQueryCommand[]) =>
      runAsyncOperation(() =>
        executeBatchAsync(connectionId, commands, queueKey),
      ),
    loadFile: (location: string) =>
      runSyncOperation(() =>
        HybridNitroSQLite.loadFile(connectionId, location),
      ),
    loadFileAsync: (location: string) =>
      runAsyncOperation(() =>
        queueStatementAsync(queueKey, () =>
          callNativeAsync(() =>
            HybridNitroSQLite.loadFileAsync(connectionId, location),
          ),
        ),
      ),
    addChangeListener: (listener) =>
      runOperation(() => changeListeners.add(listener)),
  }
}

function openNativeConnection(options: ConnectionOptions): {
  connectionId: string
  queueKey: DatabaseQueueKey
} {
  // Older native builds accept at most three arguments for unkeyed opens.
  if (options.connection === 'independent') {
    let connectionId: string
    try {
      if (options.encryptionKey !== undefined) {
        connectionId = HybridNitroSQLite.openConnection(
          options.name,
          options.location,
          options.readOnly,
          options.encryptionKey,
        )
      } else {
        connectionId = HybridNitroSQLite.openConnection(
          options.name,
          options.location,
          options.readOnly,
        )
      }
      const queueKey = Symbol(options.name)
      openDatabaseQueue(queueKey)
      return { connectionId, queueKey }
    } catch (error) {
      throw SQLiteError.fromError(error)
    }
  }

  openDatabaseQueue(options.name)
  try {
    if (options.encryptionKey !== undefined) {
      HybridNitroSQLite.open(
        options.name,
        options.location,
        options.readOnly,
        options.encryptionKey,
      )
    } else {
      HybridNitroSQLite.open(options.name, options.location, options.readOnly)
    }
  } catch (error) {
    closeDatabaseQueue(options.name)
    throw SQLiteError.fromError(error)
  }
  return { connectionId: options.name, queueKey: options.name }
}
