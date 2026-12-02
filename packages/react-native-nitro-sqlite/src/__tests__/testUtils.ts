import type {
  NativeQueryResult,
  NativeRawQueryResult,
} from '../specs/NativeQueryResult'
import type { SQLiteValue } from '../types'

export function nativeResult(
  results: Record<string, SQLiteValue>[] = [],
): NativeQueryResult {
  return { rowsAffected: results.length, results } as NativeQueryResult
}

export function nativeRawResult(
  columnNames: string[] = [],
  rows: SQLiteValue[][] = [],
): NativeRawQueryResult {
  return {
    rowsAffected: rows.length,
    columnNames,
    rows,
  } as NativeRawQueryResult
}

export function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (reason: unknown) => void
  const promise = new Promise<T>((resolvePromise, rejectPromise) => {
    resolve = resolvePromise
    reject = rejectPromise
  })
  return { promise, resolve, reject }
}
