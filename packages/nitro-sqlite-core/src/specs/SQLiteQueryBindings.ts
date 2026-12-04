import type { CustomType } from 'nitro-core'
import type { SQLiteNamedQueryParams, SQLiteQueryParams } from '../types'

/** Native bridge bindings. Records use the Unicode-aware property converter. */
export type SQLiteQueryBindings =
  | SQLiteQueryParams
  | CustomType<
      SQLiteNamedQueryParams,
      'margelo::nitro::nitrosqlite::SQLiteNamedQueryParams',
      { include: 'SQLiteNamedQueryParams.hpp' }
    >

/** Native batch command with the same input shape as the public batch API. */
export interface BatchQueryCommand {
  /** SQL statement to execute. */
  query: string
  /** One binding set or a list of binding sets for repeated execution.
   * An empty array skips the command; an empty record or omitted field executes once.
   */
  params?: SQLiteQueryBindings | SQLiteQueryBindings[]
}
