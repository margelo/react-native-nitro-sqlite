#pragma once

#include <optional>
#include <string>

namespace margelo::nitro::nitrosqlite {

/** Apple application directories, resolved before the shared database root is created. */
class HybridPlatformContext {
public:
  /** Persistent directory selected by the app's Info.plist. Throws when it cannot be created. */
  static std::string getDatabaseDirectory();
  /** No override on Apple. SQLite uses the platform's temporary directory. */
  static std::optional<std::string> getTemporaryDirectory();
  /** Previous Documents location when ApplicationSupport migration is enabled. */
  static std::optional<std::string> getLegacyDatabaseDirectory();
};

} // namespace margelo::nitro::nitrosqlite
