#include "SQLiteDatabaseConnections.hpp"
#include "SQLiteDatabaseMigration.hpp"
#include "SQLiteException.hpp"
#include "SQLiteUtils.hpp"
#include <chrono>
#include <condition_variable>
#include <filesystem>
#include <functional>
#include <future>
#include <iostream>
#include <stdexcept>
#include <string>
#include <thread>
#include <type_traits>
#include <vector>

namespace fs = std::filesystem;
using margelo::nitro::nitrosqlite::DatabaseConnections;
using margelo::nitro::nitrosqlite::SQLiteConnection;

static_assert(!std::is_invocable_v<decltype(&SQLiteConnection::enqueueAsync), SQLiteConnection&, std::function<void()>&>);

namespace {

struct QueryGate {
  std::mutex mutex;
  std::condition_variable condition;
  bool entered = false;
  bool release = false;
};

void waitInStatement(sqlite3_context* context, int, sqlite3_value**) {
  auto* gate = static_cast<QueryGate*>(sqlite3_user_data(context));
  std::unique_lock lock(gate->mutex);
  gate->entered = true;
  gate->condition.notify_all();
  gate->condition.wait(lock, [&]() { return gate->release; });
  sqlite3_result_int(context, 1);
}

void expect(bool condition, const std::string& message) {
  if (!condition) {
    throw std::runtime_error(message);
  }
}

void execute(const margelo::nitro::nitrosqlite::SQLiteConnectionPtr& connection, const std::string& sql) {
  std::lock_guard lock(connection->mutex);
  char* error = nullptr;
  const int result = sqlite3_exec(connection->database, sql.c_str(), nullptr, nullptr, &error);
  if (result == SQLITE_OK) {
    return;
  }
  const std::string message = error == nullptr ? sqlite3_errmsg(connection->database) : error;
  sqlite3_free(error);
  throw std::runtime_error(message);
}

int scalar(const margelo::nitro::nitrosqlite::SQLiteConnectionPtr& connection, const std::string& sql) {
  std::lock_guard lock(connection->mutex);
  sqlite3_stmt* statement = nullptr;
  if (sqlite3_prepare_v2(connection->database, sql.c_str(), -1, &statement, nullptr) != SQLITE_OK) {
    throw std::runtime_error(sqlite3_errmsg(connection->database));
  }
  if (sqlite3_step(statement) != SQLITE_ROW) {
    sqlite3_finalize(statement);
    throw std::runtime_error("query returned no row");
  }
  const int value = sqlite3_column_int(statement, 0);
  sqlite3_finalize(statement);
  return value;
}

// Runs SQL like the library's execution paths: under the connection's mutex and a change scope.
void executeTracked(const margelo::nitro::nitrosqlite::SQLiteConnectionPtr& connection, const std::string& sql) {
  std::lock_guard lock(connection->mutex);
  margelo::nitro::nitrosqlite::SQLiteChangeScope changes(*connection);
  char* error = nullptr;
  if (sqlite3_exec(connection->database, sql.c_str(), nullptr, nullptr, &error) != SQLITE_OK) {
    const std::string message = error == nullptr ? sqlite3_errmsg(connection->database) : error;
    sqlite3_free(error);
    throw std::runtime_error(message);
  }
}

void expectThrows(const std::function<void()>& action, const std::string& message) {
  try {
    action();
  } catch (const std::exception&) {
    return;
  }
  throw std::runtime_error(message);
}

} // namespace

int main() {
  const auto root = fs::temp_directory_path() /
                    ("nitro-sqlite-connections-" + std::to_string(std::chrono::steady_clock::now().time_since_epoch().count()));
  fs::create_directories(root);
  try {
    // Retained work must observe closure even when it outlives its registry.
    const auto runtimePath = root / "runtime.sqlite";
    auto oldOwner = std::make_unique<DatabaseConnections>();
    oldOwner->open("runtime.sqlite", runtimePath, false);
    const auto oldConnection = oldOwner->get("runtime.sqlite");
    execute(oldConnection, "PRAGMA journal_mode=WAL");
    execute(oldConnection, "CREATE TABLE session (value INTEGER)");
    execute(oldConnection, "INSERT INTO session VALUES (42)");
    expectThrows([&]() { oldOwner->open("runtime.sqlite", runtimePath, false); },
                 "duplicate default opens within an owner must remain errors");
    const auto oldIndependentId = oldOwner->openIndependent(runtimePath, false);
    const auto oldIndependent = oldOwner->get(oldIndependentId);

    // Overlapping roots may use the same name, but cannot close each other's handles.
    DatabaseConnections newOwner;
    newOwner.open("runtime.sqlite", runtimePath, false);
    const auto newConnection = newOwner.get("runtime.sqlite");
    auto captureOwners = std::make_shared<std::promise<long>>();
    auto payload = std::make_shared<int>(42);
    std::function<void()> operation = [payload = std::move(payload), captureOwners] { captureOwners->set_value(payload.use_count()); };
    auto owners = captureOwners->get_future();
    newConnection->enqueueAsync(std::move(operation));
    expect(owners.wait_for(std::chrono::seconds(5)) == std::future_status::ready, "queued connection operation must run");
    expect(owners.get() == 1, "queued connection operation must own its capture without copying it");
    const auto newIndependentId = newOwner.openIndependent(runtimePath, false);
    expect(oldIndependentId != newIndependentId, "independent IDs must remain unique across owners");
    expectThrows([&]() { newOwner.get(oldIndependentId); }, "an owner must not resolve another owner's independent ID");
    expectThrows([&]() { newOwner.drop("runtime.sqlite", runtimePath, std::nullopt); },
                 "drop must reject a file still open in another owner with the same key");
    execute(oldConnection, "BEGIN; UPDATE session SET value = 0");
    oldOwner.reset();
    expect(oldConnection->database == nullptr && oldIndependent->database == nullptr,
           "owner destruction must close default and independent handles retained by pending work");
    expect(scalar(newConnection, "SELECT value FROM session") == 42,
           "owner destruction must roll back unfinished work and preserve the newer handle and WAL session");
    newOwner.close(newIndependentId);
    newOwner.close("runtime.sqlite");

    // File migration and deletion must still see other owners' attached databases.
    auto attachedOwner = std::make_unique<DatabaseConnections>();
    const auto mainPath = root / "runtime-main.sqlite";
    attachedOwner->open("runtime-main.sqlite", mainPath, false);
    execute(attachedOwner->get("runtime-main.sqlite"), "ATTACH DATABASE '" + runtimePath.string() + "' AS attached");
    expect(newOwner.findLivePath(runtimePath, root / "new-location.sqlite") == runtimePath,
           "migration must reuse a database attached in another owner");
    expectThrows([&]() { newOwner.drop("runtime.sqlite", runtimePath, std::nullopt); },
                 "drop must reject a database attached in another owner");
    attachedOwner.reset();

    for (int handoff = 0; handoff < 100; ++handoff) {
      DatabaseConnections recreatedOwner;
      recreatedOwner.open("runtime.sqlite", runtimePath, false);
      expect(scalar(recreatedOwner.get("runtime.sqlite"), "SELECT value FROM session") == 42,
             "repeated owner destruction and recreation must preserve session data");
    }
    newOwner.drop("runtime.sqlite", runtimePath, std::nullopt);
    expect(!fs::exists(runtimePath), "expired observers must not prevent deletion");

    DatabaseConnections registry;
#ifndef SQLITE_ENABLE_SEE
    const auto encryptedPath = root / "encrypted.sqlite";
    try {
      registry.open("encrypted.sqlite", encryptedPath, false, std::string("secret"));
      throw std::runtime_error("a key must fail without SEE");
    } catch (const std::exception& error) {
      expect(std::string(error.what()).find("EncryptionNotEnabled") != std::string::npos, "a key must report that SEE is unavailable");
    }
    expect(!registry.isOpen("encrypted.sqlite"), "a failed keyed open must not register a connection");
    expect(!fs::exists(encryptedPath), "a failed keyed open must not create a database file");
#else
    const auto invalidKeyPath = root / "invalid-key.sqlite";
    try {
      registry.open("invalid-key.sqlite", invalidKeyPath, false, std::string("secret\0suffix", 13));
      throw std::runtime_error("a key containing a NUL byte must be rejected");
    } catch (const std::exception& error) {
      expect(std::string(error.what()).find("must not contain a NUL byte") != std::string::npos,
             "a key containing a NUL byte must report the invalid key");
    }
    expect(!fs::exists(invalidKeyPath), "an invalid key must not create a database file");
    const auto plainPath = root / "plain.sqlite";
    registry.open("plain.sqlite", plainPath, false);
    execute(registry.get("plain.sqlite"), "CREATE TABLE existing_data (value INTEGER)");
    registry.close("plain.sqlite");
    try {
      registry.open("plain.sqlite", plainPath, false, std::string("secret"));
      throw std::runtime_error("a keyed open must reject an existing plaintext database");
    } catch (const std::exception& error) {
      expect(std::string(error.what()).find("Existing database is unencrypted") != std::string::npos,
             "a keyed open must explain that the plaintext database needs migration");
    }
    expect(!registry.isOpen("plain.sqlite"), "a rejected plaintext database must not register a connection");
#endif
    const auto path = root / "shared.sqlite";
    registry.open("shared.sqlite", path, false);
    const auto first = registry.get("shared.sqlite");
    try {
      registry.drop("shared.sqlite", root / "missing" / "shared.sqlite", std::nullopt);
      throw std::runtime_error("deleting a missing target must fail");
    } catch (const std::exception& error) {
      expect(std::string(error.what()).find("Database file not found") != std::string::npos,
             "a missing target must preserve the existing file-not-found error");
    }
    expect(registry.get("shared.sqlite") == first, "deleting a missing target must preserve the live handle");
    execute(first, "CREATE TABLE values_table (value INTEGER)");
    execute(first, "CREATE TEMP TABLE private_table (value INTEGER)");

    const auto secondId = registry.openIndependent(path, false);
    const auto second = registry.get(secondId);
    expect(secondId.front() == '\0', "independent IDs must not be valid filenames");
    expect(first->database != second->database, "independent opens must use distinct SQLite handles");
    expect(registry.findLivePath(path, root / "migrated.sqlite") == path, "live old path must be reused during migration");
    expectThrows([&]() { execute(second, "SELECT * FROM private_table"); }, "temporary tables must be connection local");
    execute(second, "INSERT INTO values_table VALUES (1)");
    expect(scalar(first, "SELECT COUNT(*) FROM values_table") == 1, "connections should share file data");
    expectThrows([&]() { registry.drop("shared.sqlite", path, secondId); }, "drop must reject a live peer");
    expect(second->database != nullptr, "rejected drop must preserve its own connection");

    registry.close("shared.sqlite");
    expect(first->database == nullptr && second->database != nullptr, "closing one handle must preserve another");
    registry.close(secondId);
    registry.drop("shared.sqlite", path, secondId);
    expect(!fs::exists(path), "closed independent ID should delete its own file");

    registry.open("shared.sqlite", path, false);
    registry.close("shared.sqlite");
    const auto readOnlyId = registry.openIndependent(path, true);
    expectThrows([&]() { execute(registry.get(readOnlyId), "CREATE TABLE forbidden (id INTEGER)"); },
                 "read-only handles must reject writes");
    registry.close(readOnlyId);
    expectThrows([&]() { registry.drop("shared.sqlite", path, readOnlyId); }, "read-only handles must not delete after close");
    expect(fs::exists(path), "read-only drop must preserve the file");
    registry.open("shared.sqlite", path, true);
    expectThrows([&]() { execute(registry.get("shared.sqlite"), "ATTACH DATABASE '" + path.string() + "' AS forbidden"); },
                 "read-only handles must reject writable attachments");
    expectThrows([&]() { registry.drop("shared.sqlite", path, std::nullopt); }, "read-only default handle must not delete its file");
    expect(registry.get("shared.sqlite")->database != nullptr, "rejected read-only drop must preserve its handle");
    registry.close("shared.sqlite");

    const auto attachedPath = root / "attached.sqlite";
    registry.open("attached.sqlite", attachedPath, false);
    registry.close("attached.sqlite");
    registry.open("shared.sqlite", path, false);
    execute(registry.get("shared.sqlite"), "ATTACH DATABASE '" + attachedPath.string() + "' AS other");
    expectThrows([&]() { registry.drop("attached.sqlite", attachedPath, std::nullopt); }, "raw SQL attachment must block deletion");
    expect(fs::exists(attachedPath), "attached database file must survive rejected drop");
    execute(registry.get("shared.sqlite"), "DETACH DATABASE other");
    registry.drop("attached.sqlite", attachedPath, std::nullopt);
    const auto aliasPath = root / "alias.sqlite";
    fs::create_symlink(path, aliasPath);
    const auto aliasId = registry.openIndependent(aliasPath, false);
    expectThrows([&]() { registry.drop("shared.sqlite", path, std::nullopt); }, "a path alias must block deletion of the open file");
    registry.close(aliasId);
    registry.drop("shared.sqlite", path, std::nullopt);

    const auto nestedPath = root / "old" / "nested" / "shared.sqlite";
    fs::create_directories(nestedPath.parent_path());
    const auto nestedId = registry.openIndependent(nestedPath, false);
    expect(registry.findLivePath(nestedPath, root / "new" / "nested" / "shared.sqlite") == nestedPath,
           "live path resolution must retain nested database names");
    registry.drop("shared.sqlite", nestedPath, nestedId);

    const auto concurrentPath = root / "concurrent.sqlite";
    const auto leftId = registry.openIndependent(concurrentPath, false);
    const auto rightId = registry.openIndependent(concurrentPath, false);
    const auto left = registry.get(leftId);
    const auto right = registry.get(rightId);
    execute(left, "CREATE TABLE writes (value INTEGER)");
    sqlite3_busy_timeout(left->database, 5000);
    sqlite3_busy_timeout(right->database, 5000);
    std::vector<std::thread> threads;
    for (const auto& connection : {left, right}) {
      threads.emplace_back([connection]() {
        for (int i = 0; i < 100; i++) {
          execute(connection, "INSERT INTO writes VALUES (1)");
        }
      });
    }
    for (auto& thread : threads) {
      thread.join();
    }
    expect(scalar(left, "SELECT COUNT(*) FROM writes") == 200, "concurrent handles should preserve all writes");
    QueryGate gate;
    expect(sqlite3_create_function_v2(left->database, "block_here", 0, SQLITE_UTF8, &gate, waitInStatement, nullptr, nullptr, nullptr) ==
               SQLITE_OK,
           "failed to register blocking SQLite function");
    auto blocked = std::async(std::launch::async, [&]() { return scalar(left, "SELECT block_here()"); });
    {
      std::unique_lock lock(gate.mutex);
      gate.condition.wait(lock, [&]() { return gate.entered; });
    }
    auto independentQuery = std::async(std::launch::async, [&]() { return scalar(right, "SELECT 42"); });
    const bool ranWhileBlocked = independentQuery.wait_for(std::chrono::seconds(2)) == std::future_status::ready;
    {
      std::lock_guard lock(gate.mutex);
      gate.release = true;
    }
    gate.condition.notify_all();
    expect(blocked.get() == 1, "blocked query returned wrong value");
    expect(independentQuery.get() == 42 && ranWhileBlocked, "a blocked statement must not serialize a second handle");

    execute(left, "PRAGMA journal_mode=WAL");
    execute(right, "BEGIN");
    expect(scalar(right, "SELECT COUNT(*) FROM writes") == 200, "reader snapshot should start at committed data");
    execute(left, "INSERT INTO writes VALUES (1)");
    expect(scalar(right, "SELECT COUNT(*) FROM writes") == 200, "WAL reader should keep its snapshot during another write");
    execute(right, "COMMIT");
    expect(scalar(right, "SELECT COUNT(*) FROM writes") == 201, "reader should see committed data after its transaction");
    registry.close(leftId);
    registry.drop("logical-name.sqlite", concurrentPath, rightId);
    expect(!fs::exists(concurrentPath), "drop must remove the physical filename rather than the logical name");

    const auto originalPath = root / "original" / "reopened.sqlite";
    const auto replacementPath = root / "reopened.sqlite";
    fs::create_directories(originalPath.parent_path());
    registry.open("reopened.sqlite", originalPath, false);
    registry.close("reopened.sqlite");
    registry.open("reopened.sqlite", replacementPath, false);
    expectThrows([&]() { registry.drop("reopened.sqlite", originalPath, std::nullopt); },
                 "deleting the original file must not close a replacement in another location");
    expect(registry.isOpen("reopened.sqlite") && fs::exists(originalPath) && fs::exists(replacementPath),
           "rejected cleanup must preserve the replacement connection and both files");
    registry.close("reopened.sqlite");
    registry.drop("reopened.sqlite", originalPath, std::nullopt);
    registry.drop("reopened.sqlite", replacementPath, std::nullopt);
    expect(!fs::exists(originalPath) && !fs::exists(replacementPath), "closing the replacement must allow both files to be deleted");

    const auto missingReadOnlyPath = root / "missing-directory" / "missing.sqlite";
    expectThrows([&]() { registry.openIndependent(missingReadOnlyPath, true); }, "read-only open must reject a missing database");
    expect(!fs::exists(missingReadOnlyPath.parent_path()), "read-only open must not create a directory");
    const std::string invalidName("bad\0name", 8);
    expectThrows([&]() { registry.open(invalidName, root / "bad.sqlite", false); },
                 "default database names containing NUL must be rejected");
    expect(!fs::exists(root / "bad.sqlite"), "invalid default name must not create a database");
    expectThrows([&]() { registry.openIndependent(fs::path(invalidName), false); },
                 "independent database paths containing NUL must be rejected");
    // Change handlers receive committed rows only, once no transaction is open.
    using margelo::nitro::nitrosqlite::SQLiteChange;
    registry.open("changes.sqlite", root / "changes.sqlite", false);
    const auto changes = registry.get("changes.sqlite");
    execute(changes, "CREATE TABLE note (id INTEGER PRIMARY KEY)");
    std::vector<std::vector<SQLiteChange>> batches;
    const auto rowIds = [&](size_t batch) {
      std::vector<sqlite3_int64> ids;
      for (const auto& change : batches.at(batch)) {
        ids.push_back(change.rowId);
      }
      return ids;
    };
    changes->setChangeHandler([&](std::vector<SQLiteChange> batch) { batches.push_back(std::move(batch)); });
    executeTracked(changes, "INSERT INTO note VALUES (1)");
    expect(batches.size() == 1 && batches[0].size() == 1 && batches[0][0].operation == SQLITE_INSERT && batches[0][0].table == "note" &&
               batches[0][0].database == "main",
           "a write outside a transaction must be reported on its own");
    executeTracked(changes, "BEGIN");
    executeTracked(changes, "UPDATE note SET id = 2 WHERE id = 1");
    executeTracked(changes, "INSERT INTO note VALUES (3)");
    expect(batches.size() == 1, "changes must wait for their transaction to commit");
    executeTracked(changes, "COMMIT");
    expect(batches.size() == 2 && rowIds(1) == std::vector<sqlite3_int64>{2, 3} && batches[1][0].operation == SQLITE_UPDATE,
           "a commit must report its transaction's changes in order");
    executeTracked(changes, "BEGIN");
    executeTracked(changes, "INSERT INTO note VALUES (4)");
    executeTracked(changes, "ROLLBACK");
    expect(batches.size() == 2, "a rollback must discard its changes");
    executeTracked(changes, "BEGIN");
    executeTracked(changes, "INSERT INTO note VALUES (5)");
    expectThrows([&]() { executeTracked(changes, "INSERT INTO note VALUES (6), (5)"); }, "a duplicate key must fail");
    executeTracked(changes, "COMMIT");
    expect(batches.size() == 3 && rowIds(2) == std::vector<sqlite3_int64>{5}, "a failed statement's changes must be dropped");
    changes->setChangeHandler(std::nullopt);
    executeTracked(changes, "DELETE FROM note WHERE id = 5");
    expect(batches.size() == 3 && changes->pendingChanges.empty(), "removing the handler must stop recording");

    changes->setChangeHandler([&](std::vector<SQLiteChange> batch) { batches.push_back(std::move(batch)); });
    executeTracked(changes, "BEGIN");
    executeTracked(changes, "INSERT INTO note VALUES (7)");
    changes->setChangeHandler(std::nullopt);
    changes->setChangeHandler([&](std::vector<SQLiteChange> batch) { batches.push_back(std::move(batch)); });
    expectThrows([&]() { executeTracked(changes, "INSERT INTO note VALUES (9), (7)"); }, "a duplicate key must fail");
    executeTracked(changes, "INSERT INTO note VALUES (10)");
    executeTracked(changes, "COMMIT");
    expect(batches.size() == 4 && rowIds(3) == std::vector<sqlite3_int64>{10},
           "a replacement handler must only receive changes it recorded, and discard its failed statements");
    registry.close("changes.sqlite");

    using margelo::nitro::rnnitrosqlite::getWritableDatabasePath;
    using margelo::nitro::rnnitrosqlite::migrateDatabase;
    using margelo::nitro::rnnitrosqlite::pathFromUtf8;
    using margelo::nitro::rnnitrosqlite::pathToUtf8;
    const std::string unicodeName = "caf\xC3\xA9.sqlite";
    const auto unicodeDirectory = root / pathFromUtf8("\xE6\x95\xB0\xE6\x8D\xAE") / "nested";
    const auto unicodePath = pathFromUtf8(getWritableDatabasePath(unicodeName, pathToUtf8(unicodeDirectory)));
    const auto unicodeId = registry.openIndependent(unicodePath, false);
    execute(registry.get(unicodeId), "CREATE TABLE example (value INTEGER); INSERT INTO example VALUES (42)");
    expect(fs::exists(unicodeDirectory / pathFromUtf8(unicodeName)), "SQLite must create the UTF-8 database in the requested directory");
    try {
      registry.drop(unicodeName, unicodePath, std::nullopt);
      throw std::runtime_error("drop must detect a live handle on the UTF-8 path");
    } catch (const NitroSQLiteException& error) {
      expect(std::string(error.what()) == "[NativeNitroSQLiteException][SqlExecutionError] Database is in use by another connection",
             "drop must report the in-use error, not a missing or misdecoded UTF-8 path");
    }
    registry.close(unicodeId);

    const auto migratedDirectory = unicodeDirectory / "moved";
    expect(migrateDatabase(unicodeName, unicodeDirectory, migratedDirectory) == migratedDirectory,
           "migration must find and copy a database with a UTF-8 name");
    const auto migratedPath = migratedDirectory / pathFromUtf8(unicodeName);
    const auto migratedId = registry.openIndependent(migratedPath, false);
    expect(scalar(registry.get(migratedId), "SELECT value FROM example") == 42, "migration must preserve the database contents");
    registry.drop(unicodeName, migratedPath, migratedId);
    expect(!fs::exists(migratedPath), "drop must decode the independent ID and remove the UTF-8 database");

    registry.closeAll();
    fs::remove_all(root);
    std::cout << "[PASS] runtime ownership, independent connections, lifecycle, attachments, read-only and concurrent writes\n";
    return 0;
  } catch (const std::exception& error) {
    fs::remove_all(root);
    std::cerr << "[FAIL] " << error.what() << '\n';
    return 1;
  }
}
