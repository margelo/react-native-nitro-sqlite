import { Android, iOS, type HybridObject } from 'nitro-core'

export * from '#nitro/SQLiteVec'

/** Registers sqlite-vec against the NitroUI SQLite adapter's single engine. */
@iOS({
  language: 'c++',
  implementation: {
    className: 'HybridSQLiteVec',
    include: '"HybridSQLiteVec.hpp"',
  },
})
@Android({
  language: 'c++',
  implementation: {
    className: 'HybridSQLiteVec',
    include: '"HybridSQLiteVec.hpp"',
  },
})
export declare class SQLiteVec extends HybridObject {
  /** Create a registration service. Constructing it does not enable the extension. */
  constructor()
  /** Register sqlite-vec functions and vec0 for connections opened after this call.
   * Existing connections are unchanged. Repeated calls are safe and process-wide.
   * @throws If native registration fails. */
  enable(): void
}
