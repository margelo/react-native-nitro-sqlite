import { Android, iOS, type HybridObject } from 'react-native-nitro-modules'

export * from '#nitro/PlatformContext'

/** Platform directories that a `NitroSQLite` root stores its databases in. */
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
  /** Directory that database names and relative locations resolve against.
   * On Apple platforms, `NitroSQLite_AppGroup` and `NitroSQLite_DatabaseLocation`
   * select it. Each key falls back to its `RNNitroSQLite_` equivalent when absent.
   * New keys take precedence without changing the selected directory's path.
   * Windows uses the packaged app's LocalState directory.
   * @throws If the configured app group container doesn't exist or the
   * directory can't be created, or a selected Info.plist value is not a string.
   * On Windows, throws if packaged app storage is unavailable or the app is unpackaged.
   */
  static readonly databaseDirectory: string
  /** Directory for SQLite's temporary files, when the platform has no usable default. */
  static readonly temporaryDirectory?: string
  /** Directory that databases are moved out of when they are opened, attached, or dropped.
   * Set when the app stores databases somewhere other than earlier versions did.
   */
  static readonly legacyDatabaseDirectory?: string
}
