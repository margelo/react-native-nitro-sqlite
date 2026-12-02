#pragma once

#include <optional>
#include <string>

namespace margelo::nitro::rnnitrosqlite {

/** Apple platform directories for NitroSQLite, implemented in ios/HybridPlatformContext.mm.
 * PlatformContext only has static members, so this class doesn't derive from its generated spec.
 * Android implements PlatformContext in Kotlin instead.
 */
class HybridPlatformContext {
public:
  /** Database directory selected by the NitroSQLite_AppGroup and NitroSQLite_DatabaseLocation Info.plist keys.
   * Each key falls back to its RNNitroSQLite_ equivalent only when absent. New keys take precedence
   * without changing the selected directory's path.
   * @throws std::runtime_error If the app group container doesn't exist, the directory can't be created,
   * or a selected Info.plist value is not a string.
   */
  static std::string getDatabaseDirectory();

  /** Apple platforms keep SQLite's default temporary directory, so this is always empty. */
  static std::optional<std::string> getTemporaryDirectory();

  /** The Documents directory when NitroSQLite_DatabaseLocation, or its legacy RNNitroSQLite_DatabaseLocation fallback,
   * moves databases to Application Support. Empty when a group container is selected or on macOS.
   */
  static std::optional<std::string> getLegacyDatabaseDirectory();
};

} // namespace margelo::nitro::rnnitrosqlite
