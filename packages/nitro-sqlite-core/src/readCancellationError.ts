import SQLiteError, { SQLiteExceptionType } from './SQLiteError'

/** @internal Create the cancellation error, preserving an AbortSignal's reason as its cause. */
export function readCancellationError(reason?: unknown): SQLiteError {
  return new SQLiteError('SQLite read was cancelled', {
    type: SQLiteExceptionType.OperationCancelled,
    cause: reason,
  })
}
