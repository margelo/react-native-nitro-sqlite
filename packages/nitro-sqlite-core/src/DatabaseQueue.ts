import type { ReadCancellationSignal } from './types'
import SQLiteError from './SQLiteError'
import { readCancellationError } from './readCancellationError'

export interface QueuedOperation {
  kind: 'statement' | 'exclusive' | 'notification'
  /**
   * Starts the operation
   */
  start: () => void
}

export type DatabaseQueue = {
  queue: QueuedOperation[]
  inProgress: boolean
  activeStatements: number
  draining: boolean
  isNotifying: boolean
}

/** Identity of a managed connection's operation queue. Application code should
 * omit the optional queue key on package helpers; connections choose it for you.
 */
export type DatabaseQueueKey = string | symbol

const databaseQueues = new Map<DatabaseQueueKey, DatabaseQueue>()

export function openDatabaseQueue(dbName: DatabaseQueueKey) {
  if (isDatabaseOpen(dbName)) {
    throw new SQLiteError(
      `Database ${String(dbName)} is already open. There is already a connection to the database.`,
    )
  }

  databaseQueues.set(dbName, {
    queue: [],
    inProgress: false,
    activeStatements: 0,
    draining: false,
    isNotifying: false,
  })
}

export function closeDatabaseQueue(dbName: DatabaseQueueKey) {
  const databaseQueue = getDatabaseQueue(dbName)

  if (databaseQueue.inProgress || databaseQueue.queue.length > 0) {
    throw new SQLiteError(
      `Cannot close database ${String(dbName)}. The database is busy with another operation.`,
    )
  }

  databaseQueues.delete(dbName)
}

export function isDatabaseOpen(dbName: DatabaseQueueKey) {
  return databaseQueues.has(dbName)
}

export function throwIfDatabaseIsNotOpen(dbName: DatabaseQueueKey) {
  getDatabaseQueue(dbName)
}

export function getDatabaseQueue(dbName: DatabaseQueueKey) {
  const queue = databaseQueues.get(dbName)
  if (queue === undefined)
    throw new SQLiteError(
      `Database ${String(dbName)} is not open. There is no connection to the database.`,
    )

  return queue
}

export function queueOperationAsync<Result>(
  dbName: DatabaseQueueKey,
  callback: () => Promise<Result>,
  signal?: ReadCancellationSignal,
): Promise<Result> {
  return enqueueOperation(dbName, 'exclusive', callback, signal)
}

export function queueStatementAsync<Result>(
  dbName: DatabaseQueueKey,
  callback: () => Promise<Result>,
  signal?: ReadCancellationSignal,
): Promise<Result> {
  return enqueueOperation(dbName, 'statement', callback, signal)
}

/** Deliver a change batch in queue order once earlier work has finished.
 * A synchronous read by a listener runs in the notification's queue slot.
 */
export function queueNotification(queue: DatabaseQueue, notify: () => void) {
  queue.queue.push({ kind: 'notification', start: notify })
  startNextOperations(queue)
}

function enqueueOperation<Result>(
  dbName: DatabaseQueueKey,
  kind: 'statement' | 'exclusive',
  callback: () => Promise<Result>,
  signal?: ReadCancellationSignal,
): Promise<Result> {
  if (signal?.aborted)
    return Promise.reject(readCancellationError(signal?.reason))
  let databaseQueue: DatabaseQueue
  try {
    databaseQueue = getDatabaseQueue(dbName)
  } catch (error) {
    return Promise.reject(error)
  }

  // Nothing is waiting and no transaction or synchronous call holds the queue.
  const canStartStatementNow =
    kind === 'statement' &&
    !databaseQueue.isNotifying &&
    databaseQueue.queue.length === 0 &&
    (!databaseQueue.inProgress || databaseQueue.activeStatements > 0)
  if (canStartStatementNow) return startStatement(databaseQueue, callback)

  return new Promise<Result>((resolve, reject) => {
    const finish = () => finishOperation(databaseQueue, kind)

    // Chains the operation directly instead of awaiting it in an async function,
    // which saves a promise and several microtask turns per queued query.
    const start = () => {
      signal?.removeEventListener('abort', cancelQueuedOperation)
      let operation: Promise<Result>
      try {
        operation = Promise.resolve(callback())
      } catch (error) {
        reject(error)
        finish()
        return
      }
      operation.then(
        (result) => {
          resolve(result)
          finish()
        },
        (error: unknown) => {
          reject(error)
          finish()
        },
      )
    }

    const operation: QueuedOperation = {
      kind,
      start,
    }

    const cancelQueuedOperation = () => {
      const index = databaseQueue.queue.indexOf(operation)
      if (index === -1) return
      databaseQueue.queue.splice(index, 1)
      reject(readCancellationError(signal?.reason))
      startNextOperations(databaseQueue)
    }
    signal?.addEventListener('abort', cancelQueuedOperation, { once: true })
    databaseQueue.queue.push(operation)
    startNextOperations(databaseQueue)
  })
}

/** Starts a statement right away and chains the queue update onto its promise,
 * without the queued path's extra promise, entry object and closures.
 */
function startStatement<Result>(
  databaseQueue: DatabaseQueue,
  callback: () => Promise<Result>,
): Promise<Result> {
  databaseQueue.inProgress = true
  databaseQueue.activeStatements++
  let operation: Promise<Result>
  try {
    operation = Promise.resolve(callback())
  } catch (error) {
    finishOperation(databaseQueue, 'statement')
    return Promise.reject(error)
  }
  return operation.then(
    (result) => {
      finishOperation(databaseQueue, 'statement')
      return result
    },
    (error: unknown) => {
      finishOperation(databaseQueue, 'statement')
      throw error
    },
  )
}

function finishOperation(
  databaseQueue: DatabaseQueue,
  kind: 'statement' | 'exclusive',
) {
  if (kind === 'statement') {
    databaseQueue.activeStatements--
    if (databaseQueue.activeStatements === 0) {
      databaseQueue.inProgress = false
    }
  } else {
    databaseQueue.inProgress = false
  }
  startNextOperations(databaseQueue)
}

function startNextOperations(queue: DatabaseQueue) {
  if (queue.draining || (queue.inProgress && queue.activeStatements === 0)) {
    return
  }

  queue.draining = true
  try {
    while (queue.queue.length > 0) {
      const barrierIndex = queue.queue.findIndex(
        (operation) => operation.kind !== 'statement',
      )
      const statementCount =
        barrierIndex === -1 ? queue.queue.length : barrierIndex

      if (statementCount > 0) {
        const statements = queue.queue.splice(0, statementCount)
        queue.inProgress = true
        queue.activeStatements += statements.length
        for (const statement of statements) statement.start()
        continue
      }

      if (queue.activeStatements > 0) return

      const operation = queue.queue.shift()!
      if (operation.kind === 'notification') {
        queue.isNotifying = true
        try {
          operation.start()
        } finally {
          queue.isNotifying = false
        }
        continue
      }

      queue.inProgress = true
      operation.start()
      if (queue.inProgress) return
    }
  } finally {
    queue.draining = false
  }
}

export function startOperationSync<Result>(
  dbName: DatabaseQueueKey,
  callback: () => Result,
  options?: { requiresEmptyQueue?: boolean },
): Result {
  const databaseQueue = getDatabaseQueue(dbName)

  const canUseNotificationSlot =
    databaseQueue.isNotifying && !options?.requiresEmptyQueue
  if (
    databaseQueue.inProgress ||
    (databaseQueue.queue.length > 0 && !canUseNotificationSlot)
  ) {
    throw new SQLiteError(
      `Cannot run synchronous operation on database. Database ${String(dbName)} is busy with another operation.`,
    )
  }

  // Execute synchronously
  databaseQueue.inProgress = true
  try {
    return callback()
  } finally {
    databaseQueue.inProgress = false
    if (databaseQueue.queue.length > 0) startNextOperations(databaseQueue)
  }
}
