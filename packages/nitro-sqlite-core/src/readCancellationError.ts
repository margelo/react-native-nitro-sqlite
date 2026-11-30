import SQLiteError, { SQLiteExceptionType } from './SQLiteError'

export function readCancellationError(): SQLiteError {
  return new SQLiteError('SQLite read was cancelled', {
    type: SQLiteExceptionType.OperationCancelled,
  })
}
