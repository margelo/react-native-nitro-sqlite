import SQLiteError from './SQLiteError'

/** Calls an async native method without an `async` wrapper and its extra promise.
 * Reports a synchronous throw or a rejection as a rejected SQLiteError.
 */
export function callNativeAsync<Result>(
  call: () => Promise<Result>,
): Promise<Result> {
  let nativeResult: Promise<Result>
  try {
    nativeResult = call()
  } catch (error) {
    return Promise.reject(SQLiteError.fromError(error))
  }
  return nativeResult.catch(rejectWithSQLiteError)
}

/** Rethrows any error as a SQLiteError, for use as a promise rejection handler. */
export function rejectWithSQLiteError(error: unknown): never {
  throw SQLiteError.fromError(error)
}
