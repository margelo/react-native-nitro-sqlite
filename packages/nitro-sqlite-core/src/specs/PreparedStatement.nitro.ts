import { Android, iOS, type HybridObject } from 'nitro-core'
import type { SQLiteQueryParams } from '../types'
import type { ReadCancellation } from './ReadCancellation.nitro'
import type {
  NativeQueryResultBinding,
  NativeRawQueryResult,
} from './NativeQueryResultBinding'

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
   * @param cancellation Single-use token for a read outside a transaction.
   * @returns A promise of the native query result.
   */
  executeAsync(
    params?: SQLiteQueryParams,
    cancellation?: ReadCancellation,
  ): Promise<NativeQueryResultBinding>
  /** Execute on the calling thread like `execute`, returning rows as arrays of column values.
   * @param params Values bound to positional placeholders.
   * @returns Column names, rows as value arrays, affected row count, and insert ID.
   */
  executeRaw(params?: SQLiteQueryParams): NativeRawQueryResult
  /** Execute on a background thread like `executeAsync`, returning rows as arrays of column values.
   * @param params Values bound to positional placeholders.
   * @param cancellation Single-use token for a read outside a transaction.
   * @returns A promise of the native raw query result.
   */
  executeRawAsync(
    params?: SQLiteQueryParams,
    cancellation?: ReadCancellation,
  ): Promise<NativeRawQueryResult>
  /** Release the native statement. Repeated calls are safe. */
  finalize(): void
}
