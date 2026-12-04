import type { CustomType } from 'nitro-core'
import type { QueryResultRow } from '../types'
import type { QueryColumnMetadata } from './NativeQueryResult'

/** Rows of a completed query, converted to JavaScript on demand.
 * Only `length`, `item()` and `toArray()` are available. Numeric indexing,
 * iteration and `_array` are unsupported. JSON serialization includes `length`
 * but no row values. Serialize `toArray()` to include the rows.
 */
export interface LazyQueryRows<Row extends QueryResultRow = QueryResultRow> {
  /** Number of rows in the completed result. Reading it does not convert rows. */
  readonly length: number

  /** Return the row at a zero-based index, converting and caching it on first access.
   * An invalid or out-of-range index returns `undefined`.
   * @param index Zero-based row index.
   */
  item(index: number): Row | undefined

  /** Return all rows in SQL result order in a new array.
   * Each element is the same object that `item` returns for that index.
   * Conversion runs synchronously and may throw.
   * @returns A new array containing every cached row.
   */
  toArray(): Row[]
}

/** Native-backed rows passed from SQLite to JavaScript. */
export type SQLiteLazyQueryRows = CustomType<
  LazyQueryRows,
  'std::shared_ptr<margelo::nitro::nitrosqlite::SQLiteLazyQueryRows>',
  { include: 'SQLiteLazyQueryRows.hpp' }
>

/** Column metadata mapped to the shared native declaration. */
export type LazyQueryColumnMetadata = CustomType<
  QueryColumnMetadata,
  'margelo::nitro::nitrosqlite::QueryColumnMetadata',
  { include: 'results/QueryColumnMetadata.hpp' }
>

/** Native result of a completed statement with on-demand conversion.
 * The rows can outlive the statement and connection. Unconverted rows occupy
 * native memory while the rows object or one of its accessors is reachable.
 * Conversion releases each native row, and converting every row releases the
 * remaining positional storage. Otherwise GC determines when storage is released.
 */
export interface NativeLazyQueryResult {
  /** SQLite's latest row change count. For a read-only query it may reflect an earlier write. */
  readonly rowsAffected: number
  /** Last insert row ID for this connection. It may refer to an earlier statement. */
  readonly insertId?: number
  /** The backed rows of this result. */
  readonly rows: SQLiteLazyQueryRows
  /** Column metadata keyed by result column name, when available. */
  readonly metadata?: Record<string, LazyQueryColumnMetadata>
}
