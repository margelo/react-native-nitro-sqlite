import { Android, iOS, type HybridObject } from 'nitro-core'
import type { SQLiteQueryParams } from '../types'
import type { NativeLazyQueryResult } from './NativeLazyQueryResult'
import type {
  NativeQueryResultBinding,
  NativeRawQueryResult,
} from './NativeQueryResult'

export * from '#nitro/PreparedStatement'

/** Native prepared statement returned by `NitroSQLite.native.prepare()`. */
@iOS({
  language: 'c++',
  implementation: {
    className: 'HybridPreparedStatement',
    include: '"hybridObjects/HybridPreparedStatement.hpp"',
  },
})
@Android({
  language: 'c++',
  implementation: {
    className: 'HybridPreparedStatement',
    include: '"hybridObjects/HybridPreparedStatement.hpp"',
  },
})
export declare class PreparedStatement extends HybridObject {
  /** Whether the native statement has been finalized. */
  readonly isFinalized: boolean

  /** Execute on the calling thread, replacing the previous parameter bindings.
   * Throws after finalization or connection closure.
   * @param params Values bound to positional placeholders.
   * @returns Native query rows, affected row count, insert ID, and metadata.
   */
  execute(params?: SQLiteQueryParams): NativeQueryResultBinding
  /** Execute on the connection's background thread, replacing the previous parameter bindings.
   * Executions run in call order with the connection's other async calls.
   * Rejects after finalization or connection closure.
   * @param params Values bound to positional placeholders.
   * @returns A promise of the native query result.
   */
  executeAsync(params?: SQLiteQueryParams): Promise<NativeQueryResultBinding>
  /** Execute with new bindings on the calling thread and convert rows on demand.
   * @param params Values bound to positional placeholders.
   * @returns Rows that remain usable after the statement is finalized.
   * @throws If the statement is finalized, the connection is closed, or execution fails.
   */
  executeLazy(params?: SQLiteQueryParams): NativeLazyQueryResult
  /** Execute like `executeLazy` on the connection's background worker.
   * Executions run in call order with the connection's other async calls.
   * @param params Values bound to positional placeholders.
   * @returns A promise that resolves with the completed result and rejects on failure.
   */
  executeLazyAsync(
    params?: SQLiteQueryParams,
  ): Promise<NativeLazyQueryResult>
  /** Execute on the calling thread like `execute`, returning rows as arrays of column values.
   * @param params Values bound to positional placeholders.
   * @returns Column names, rows as value arrays, affected row count, and insert ID.
   */
  executeRaw(params?: SQLiteQueryParams): NativeRawQueryResult
  /** Execute on a background thread like `executeAsync`, returning rows as arrays of column values.
   * @param params Values bound to positional placeholders.
   * @returns A promise of the native raw query result.
   */
  executeRawAsync(params?: SQLiteQueryParams): Promise<NativeRawQueryResult>
  /** Release the native statement. Repeated calls are safe. */
  finalize(): void
}
