#include "SQLiteDatabaseConnections.hpp"
#include "SQLiteException.hpp"
#include <filesystem>
#include <iostream>
#include <stdexcept>

int main() {
  using namespace margelo::nitro::nitrosqlite;
  if (sqlite3_threadsafe() != 0) {
    std::cerr << "[FAIL] test SQLite build is thread-safe\n";
    return 1;
  }
  DatabaseConnections registry;
  const auto path = std::filesystem::temp_directory_path() / "nitro-sqlite-threadsafe-gate.sqlite";
  bool independentRejected = false;
  try {
    registry.openIndependent(path, false);
  } catch (const SQLiteException&) {
    independentRejected = !std::filesystem::exists(path);
  }
  if (!independentRejected) {
    std::cerr << "[FAIL] independent connection opened with SQLITE_THREADSAFE=0\n";
    return 1;
  }
  registry.open("source", path, false);
  bool cursorRejected = false;
  try {
    DatabaseConnections::openCursorReader(registry.get("source"));
  } catch (const SQLiteException& error) {
    cursorRejected = std::string(error.what()).find("Query cursors require a thread-safe SQLite build") != std::string::npos;
  }
  registry.close("source");
  std::filesystem::remove(path);
  if (!cursorRejected) {
    std::cerr << "[FAIL] cursor reader opened with SQLITE_THREADSAFE=0\n";
    return 1;
  }
  std::cout << "[PASS] independent connections and cursors reject SQLITE_THREADSAFE=0\n";
}
