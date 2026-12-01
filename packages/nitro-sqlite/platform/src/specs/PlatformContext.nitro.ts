import { Android, iOS, type HybridObject } from 'nitro-core'

export * from '#nitro/PlatformContext'

/** Directories used by the standalone host. The Android host must initialize its application context before JavaScript runs. */
@iOS({
  language: 'c++',
  implementation: {
    className: 'HybridPlatformContext',
    include: '"hybridObjects/HybridPlatformContext.hpp"',
  },
})
@Android({
  language: 'kotlin',
  implementation: { className: 'HybridPlatformContext' },
})
export declare class PlatformContext extends HybridObject {
  /** Persistent app directory. Apple reads NitroSQLite_AppGroup and NitroSQLite_DatabaseLocation, falling back to the matching RNNitroSQLite_* key when the neutral key is absent. Android uses Context.filesDir.
   * @throws If a selected setting is not a string, or the application context or configured directory is unavailable.
   */
  static readonly databaseDirectory: string
  /** Android's cache directory for SQLite temporary files. Apple uses SQLite's default temporary directory. */
  static readonly temporaryDirectory?: string
  /** Documents directory used to migrate existing Apple databases when ApplicationSupport is selected. */
  static readonly legacyDatabaseDirectory?: string
}
