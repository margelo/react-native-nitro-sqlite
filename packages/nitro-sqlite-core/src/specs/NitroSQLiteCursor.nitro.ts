import { Android, iOS } from 'nitro-core'
import type { CustomType, HybridObject } from 'nitro-core'
import type { QueryColumnMetadata, NativeQueryRows } from './NativeQueryResult'

/** One page from a native SQLite query cursor. */
export interface NitroSQLiteCursorPage {
  /** Rows keyed by result column name. BLOB values remain valid after the cursor closes. */
  readonly rows: NativeQueryRows
  /** Column metadata in SQL column order, including duplicate names and empty results. */
  readonly columns: CustomType<
    QueryColumnMetadata,
    'margelo::nitro::nitrosqlite::QueryColumnMetadata',
    { include: 'results/QueryColumnMetadata.hpp' }
  >[]
  /** Whether SQLite reached the end and released the reader. The last page can be empty. */
  readonly done: boolean
}

export * from '#nitro/NitroSQLiteCursor'

/** Native query cursor with a private read-only connection to the main database file. */
@iOS({
  language: 'c++',
  implementation: {
    className: 'HybridNitroSQLiteCursor',
    include: '"hybridObjects/HybridNitroSQLiteCursor.hpp"',
  },
})
@Android({
  language: 'c++',
  implementation: {
    className: 'HybridNitroSQLiteCursor',
    include: '"hybridObjects/HybridNitroSQLiteCursor.hpp"',
  },
})
export declare class NitroSQLiteCursor extends HybridObject {
  /** Step the statement for up to one page. The first step establishes the snapshot.
   * @returns The rows and column metadata for the current page.
   * @throws If a read is running, the cursor is closed or exhausted, or SQLite fails.
   * A SQLite page error releases the reader and closes the cursor. Native SQLite failures
   * include their result code in the exception message as `[SQLiteCode=N]`.
   * Managed wrappers expose that code as `NitroSQLiteError.sqliteCode`.
   * A submission failure can leave the reader open; always close in a finally block.
   */
  readPage(): Promise<NitroSQLiteCursorPage>

  /** Release the reader after any submitted page finishes. Subsequent reads fail.
   * @returns A promise that resolves after cleanup. Repeated calls are safe.
   * If submission fails, retry close; rejection does not guarantee the reader was released.
   */
  close(): Promise<void>
}
