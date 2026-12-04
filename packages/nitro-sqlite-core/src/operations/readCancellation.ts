import type { ReadCancellationSignal } from '../types'
import { HybridNitroSQLite } from '../nitro'
import { callNativeAsync } from '../nativePromise'
import SQLiteError, { SQLiteExceptionType } from '../SQLiteError'
import { readCancellationError } from '../readCancellationError'
import type { ReadCancellation } from '../specs/ReadCancellation.nitro'

export function runWithReadCancellation<Result>(
  signal: ReadCancellationSignal,
  run: (cancellation: ReadCancellation) => Promise<Result>,
): Promise<Result> {
  if (signal.aborted)
    return Promise.reject(readCancellationError(signal.reason))
  if (typeof HybridNitroSQLite.createReadCancellation !== 'function') {
    return Promise.reject(
      new SQLiteError(
        'Read cancellation requires a newer Nitro SQLite native build.',
      ),
    )
  }
  return callNativeAsync(() => {
    const cancellation = HybridNitroSQLite.createReadCancellation()
    const onAbort = () => cancellation.cancel()
    signal.addEventListener('abort', onAbort, { once: true })
    try {
      const result = run(cancellation)
      return result.finally(() => signal.removeEventListener('abort', onAbort))
    } catch (error) {
      signal.removeEventListener('abort', onAbort)
      throw error
    }
  }).catch((error: unknown) => {
    if (
      signal.aborted &&
      error instanceof SQLiteError &&
      error.type === SQLiteExceptionType.OperationCancelled
    ) {
      throw readCancellationError(signal.reason)
    }
    throw error
  })
}
