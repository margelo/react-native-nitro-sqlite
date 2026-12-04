#include "SQLiteReadCancellation.hpp"
#include <iostream>
#include <memory>
#include <stdexcept>
#include <string>

using namespace margelo::nitro::nitrosqlite;

namespace {
using Statement = std::unique_ptr<sqlite3_stmt, decltype(&sqlite3_finalize)>;

void expect(bool condition, const char* message) {
  if (!condition)
    throw std::runtime_error(message);
}

Statement prepare(sqlite3* database, const char* sql) {
  sqlite3_stmt* statement = nullptr;
  const int status = sqlite3_prepare_v2(database, sql, -1, &statement, nullptr);
  Statement result(statement, sqlite3_finalize);
  if (status != SQLITE_OK)
    throw std::runtime_error(sqlite3_errmsg(database));
  return result;
}

void expectRejected(const std::function<void()>& operation) {
  try {
    operation();
  } catch (const SQLiteException& error) {
    expect(std::string(error.what()).find("[SqlExecutionError]") != std::string::npos, "rejection has the SQL error category");
    return;
  }
  throw std::runtime_error("expected read-policy rejection");
}

void testNoReprepare(SQLiteConnection& connection) {
  auto* database = connection.database;
  auto unrelated = prepare(database, "SELECT 7");
  Statement read(nullptr, sqlite3_finalize);
  for (int i = 0; i < 20; i++) {
    {
      SQLiteOperationCancellation cancellation;
      SQLiteReadCancellationScope scope(connection, &cancellation);
      if (!read)
        read = prepare(database, "SELECT 42");
      scope.checkStatement(read.get());
      expect(sqlite3_step(read.get()) == SQLITE_ROW, "cancellable read returns a row");
      expect(sqlite3_reset(read.get()) == SQLITE_OK, "reset read");
    }
    expect(sqlite3_step(unrelated.get()) == SQLITE_ROW, "ordinary prepared read returns a row");
    sqlite3_reset(unrelated.get());
  }
  const int readReprepares = sqlite3_stmt_status(read.get(), SQLITE_STMTSTATUS_REPREPARE, 0);
  const int unrelatedReprepares = sqlite3_stmt_status(unrelated.get(), SQLITE_STMTSTATUS_REPREPARE, 0);
  std::cout << "read reprepares=" << readReprepares << ", unrelated reprepares=" << unrelatedReprepares << '\n';
  expect(readReprepares == 0 && unrelatedReprepares == 0, "cancellation scopes must not expire prepared statements");
}

void testReadPolicy(SQLiteConnection& connection) {
  auto* database = connection.database;
  expect(sqlite3_exec(database, "CREATE TABLE notes(value); INSERT INTO notes VALUES(1)", nullptr, nullptr, nullptr) == SQLITE_OK,
         "prepare fixtures");
  auto ordinary = prepare(database, "SELECT value FROM notes");
  bool authorized = false;
  for (int i = 0; i < 20; i++) {
    SQLiteOperationCancellation cancellation;
    SQLiteReadCancellationScope scope(connection, &cancellation);
    scope.authorizeStatement(ordinary.get(), authorized);
    expect(authorized && sqlite3_step(ordinary.get()) == SQLITE_ROW, "an ordinary prepared read can be validated and reused");
    sqlite3_reset(ordinary.get());
  }
  expect(sqlite3_stmt_status(ordinary.get(), SQLITE_STMTSTATUS_REPREPARE, 0) == 0, "validation does not expire its original statement");

  for (const char* sql : {"PRAGMA user_version=9", "PRAGMA cache_size=17", "PRAGMA user_version", "BEGIN", "SAVEPOINT x",
                          "ATTACH ':memory:' AS other", "INSERT INTO notes VALUES(2)", "EXPLAIN INSERT INTO notes VALUES(2)",
                          "EXPLAIN PRAGMA cache_size=17", "SELECT load_extension('missing')", "SELECT 1 FROM (SELECT load_extension(NULL))",
                          "EXPLAIN SELECT 1 FROM (SELECT load_extension(NULL))"}) {
    auto prepared = prepare(database, sql);
    bool allowed = false;
    SQLiteOperationCancellation cancellation;
    SQLiteReadCancellationScope scope(connection, &cancellation);
    expectRejected([&] { scope.authorizeStatement(prepared.get(), allowed); });
    expect(!allowed, "rejected statement must not be marked authorized");
  }
  expect(sqlite3_exec(database, "PRAGMA cache_size=2000", nullptr, nullptr, nullptr) == SQLITE_OK, "reset cache size");
  {
    SQLiteOperationCancellation cancellation;
    SQLiteReadCancellationScope scope(connection, &cancellation);
    for (const char* sql : {"PRAGMA cache_size=17", "EXPLAIN PRAGMA cache_size=17", "PRAGMA user_version=9", "BEGIN",
                            "INSERT INTO notes VALUES(2)", "SELECT load_extension('missing')",
                            "SELECT 1 FROM (SELECT load_extension(NULL))", "EXPLAIN SELECT 1 FROM (SELECT load_extension(NULL))"}) {
      sqlite3_stmt* statement = nullptr;
      const int status = sqlite3_prepare_v2(database, sql, -1, &statement, nullptr);
      sqlite3_finalize(statement);
      expect(status != SQLITE_OK, "unsafe SQL must be rejected during preparation");
    }
    for (const char* sql : {"; -- comment\n SELECT 1", "VALUES(1)", "WITH t AS (SELECT 1) SELECT * FROM t", "EXPLAIN SELECT 1",
                            "WITH unused AS (SELECT load_extension(NULL)) SELECT 1"}) {
      auto statement = prepare(database, sql);
      scope.checkStatement(statement.get());
      expect(sqlite3_step(statement.get()) == SQLITE_ROW, "supported read syntax remains allowed");
    }
  }
  auto cacheSize = prepare(database, "PRAGMA cache_size");
  expect(sqlite3_step(cacheSize.get()) == SQLITE_ROW && sqlite3_column_int(cacheSize.get(), 0) == 2000,
         "rejected PRAGMA must not apply at prepare time");
  sqlite3_stmt* invalid = nullptr;
  expect(sqlite3_prepare_v2(database, "(SELECT 1)", -1, &invalid, nullptr) == SQLITE_ERROR,
         "parenthesized SELECT is invalid SQLite syntax");
  sqlite3_finalize(invalid);

  expect(sqlite3_exec(database, "BEGIN; INSERT INTO notes VALUES(3)", nullptr, nullptr, nullptr) == SQLITE_OK, "open explicit transaction");
  SQLiteOperationCancellation cancellation;
  expectRejected([&] { SQLiteReadCancellationScope scope(connection, &cancellation); });
  expect(sqlite3_get_autocommit(database) == 0, "rejected read must leave transaction open");
  expect(sqlite3_exec(database, "COMMIT", nullptr, nullptr, nullptr) == SQLITE_OK, "existing transaction remains committable");

  {
    SQLiteReadCancellationScope ordinaryScope(connection, nullptr);
    ordinaryScope.authorizeStatement(ordinary.get(), authorized);
    expect(!authorized, "ordinary execution invalidates prior read authorization before a possible schema recompile");
  }
  SQLiteStatementCache cache;
  SQLiteStatementCache::Checkout checkout;
  cache.put("SELECT 1", prepare(database, "SELECT 1").release(), checkout, true);
  bool cachedAuthorization = false;
  Statement cached(cache.take("SELECT 1", checkout, &cachedAuthorization), sqlite3_finalize);
  expect(cachedAuthorization, "cache preserves read authorization");
}
} // namespace

int main() {
  try {
    sqlite3* database = nullptr;
    expect(sqlite3_open(":memory:", &database) == SQLITE_OK, "open SQLite");
    SQLiteConnection connection("read-policy", ":memory:", false, database);
    std::lock_guard lock(connection.mutex);
    testNoReprepare(connection);
    testReadPolicy(connection);
    std::cout << "[PASS] read authorization, prepare-time effects, transaction exclusion and statement reuse\n";
  } catch (const std::exception& error) {
    std::cerr << "[FAIL] " << error.what() << '\n';
    return 1;
  }
}
