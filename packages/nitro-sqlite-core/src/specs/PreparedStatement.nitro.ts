import { Android, iOS, type HybridObject } from 'nitro-core'
import type { SQLiteQueryBindings } from './SQLiteQueryBindings'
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
   * @param params {@link SQLiteQueryParams | Positional values} or {@link SQLiteNamedQueryParams | a record keyed by exact placeholder names}, including their prefixes.
   * An unknown key raises a SQL execution error. Unbound parameters are SQL NULL.
   * @returns Native query rows, affected row count, insert ID, and metadata.
   */
  execute(params?: SQLiteQueryBindings): NativeQueryResultBinding
  /** Execute on the connection's background thread, replacing the previous parameter bindings.
   * Executions run in call order with the connection's other async calls.
   * Rejects after finalization or connection closure.
   * @param params {@link SQLiteQueryParams | Positional values} or {@link SQLiteNamedQueryParams | a record keyed by exact placeholder names}, including their prefixes.
   * An unknown key raises a SQL execution error. Unbound parameters are SQL NULL.
   * @returns A promise of the native query result.
   */
  executeAsync(params?: SQLiteQueryBindings): Promise<NativeQueryResultBinding>
  /** Execute on the calling thread like `execute`, returning rows as arrays of column values.
   * @param params {@link SQLiteQueryParams | Positional values} or {@link SQLiteNamedQueryParams | a record keyed by exact placeholder names}, including their prefixes.
   * An unknown key raises a SQL execution error. Unbound parameters are SQL NULL.
   * @returns Column names, rows as value arrays, affected row count, and insert ID.
   */
  executeRaw(params?: SQLiteQueryBindings): NativeRawQueryResult
  /** Execute on a background thread like `executeAsync`, returning rows as arrays of column values.
   * @param params {@link SQLiteQueryParams | Positional values} or {@link SQLiteNamedQueryParams | a record keyed by exact placeholder names}, including their prefixes.
   * An unknown key raises a SQL execution error. Unbound parameters are SQL NULL.
   * @returns A promise of the native raw query result.
   */
  executeRawAsync(params?: SQLiteQueryBindings): Promise<NativeRawQueryResult>
  /** Release the native statement. Repeated calls are safe. */
  finalize(): void
}
