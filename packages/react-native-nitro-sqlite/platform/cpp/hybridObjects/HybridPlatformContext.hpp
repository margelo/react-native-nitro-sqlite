#pragma once

#include <optional>
#include <string>

namespace margelo::nitro::rnnitrosqlite {

/** Platform directories for NitroSQLite, implemented by the Apple or Windows adapter.
 * PlatformContext only has static members, so this class doesn't derive from its generated spec.
 * Android implements PlatformContext in Kotlin instead.
 */
class HybridPlatformContext {
public:
  /** Database directory selected by the NitroSQLite_AppGroup and NitroSQLite_DatabaseLocation Info.plist keys.
   * Each key falls back to its RNNitroSQLite_ equivalent only when absent. New keys take precedence
   * without changing the selected directory's path.
   * Windows returns the packaged app's LocalState directory.
   * @throws std::runtime_error If the app group container doesn't exist, the directory can't be created,
   * or a selected Info.plist value is not a string.
   * Windows throws if packaged app storage is unavailable or the app is unpackaged.
   */
  static std::string getDatabaseDirectory();

  /** Apple platforms and Windows keep SQLite's default temporary directory, so this is always empty. */
  static std::optional<std::string> getTemporaryDirectory();

  /** The Documents directory when NitroSQLite_DatabaseLocation, or its legacy RNNitroSQLite_DatabaseLocation fallback,
   * moves databases to Application Support. Empty when a group container is selected, on macOS, or on Windows.
   */
  static std::optional<std::string> getLegacyDatabaseDirectory();
};

} // namespace margelo::nitro::rnnitrosqlite
