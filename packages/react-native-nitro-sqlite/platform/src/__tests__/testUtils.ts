import type {
  NativeQueryResult,
  NativeRawQueryResult,
} from '../specs/NativeQueryResult'
import type { SQLiteValue } from '../types'
import type { NitroSQLiteLazyQueryResult } from '../specs/NitroSQLiteLazyQueryResult'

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

export function nativeLazyResult(
  value: SQLiteValue,
): NitroSQLiteLazyQueryResult {
  const row = { value }
  return {
    rowsAffected: 0,
    rows: {
      length: 1,
      item: jest.fn((index: number) => (index === 0 ? row : undefined)),
      toArray: jest.fn(() => [row]),
    },
  }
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
