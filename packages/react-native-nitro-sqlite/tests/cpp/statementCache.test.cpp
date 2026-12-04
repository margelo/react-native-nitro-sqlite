#include "SQLiteStatementCache.hpp"
#include <iostream>
#include <stdexcept>
#include <string>

using margelo::nitro::nitrosqlite::SQLiteStatementCache;

namespace {

void expect(bool condition, const std::string& message) {
  if (!condition) {
    throw std::runtime_error(message);
  }
}

sqlite3_stmt* prepare(sqlite3* db, const std::string& sql) {
  sqlite3_stmt* statement = nullptr;
  if (sqlite3_prepare_v2(db, sql.c_str(), -1, &statement, nullptr) != SQLITE_OK) {
    throw std::runtime_error(sqlite3_errmsg(db));
  }
  return statement;
}

int liveStatements(sqlite3* db) {
  int count = 0;
  for (sqlite3_stmt* statement = sqlite3_next_stmt(db, nullptr); statement != nullptr; statement = sqlite3_next_stmt(db, statement)) {
    count++;
  }
  return count;
}

void testReuse(sqlite3* db) {
  SQLiteStatementCache::Checkout checkout;
  SQLiteStatementCache cache;
  const std::string sql = "SELECT ?";
  expect(cache.take(sql, checkout) == nullptr, "an empty cache misses");

  sqlite3_stmt* statement = prepare(db, sql);
  sqlite3_bind_int(statement, 1, 7);
  expect(sqlite3_step(statement) == SQLITE_ROW && sqlite3_column_int(statement, 0) == 7, "first execution uses its binding");
  sqlite3_reset(statement);
  sqlite3_clear_bindings(statement);
  cache.put(sql, statement, checkout);

  expect(cache.take(sql, checkout) == statement, "a cache hit reuses the same statement");
  expect(sqlite3_step(statement) == SQLITE_ROW && sqlite3_column_type(statement, 0) == SQLITE_NULL, "reuse sees cleared bindings");
  sqlite3_reset(statement);
  cache.put(sql, statement, checkout);
  expect(liveStatements(db) == 1, "returning a cache hit keeps one statement");
}

void testOverlappingCheckouts(sqlite3* db) {
  SQLiteStatementCache::Checkout outer;
  SQLiteStatementCache::Checkout inner;
  SQLiteStatementCache cache;
  const std::string sql = "SELECT 1";
  sqlite3_stmt* first = prepare(db, sql);
  cache.put(sql, first, outer);
  expect(cache.take(sql, outer) == first, "the outer execution borrows the cached statement");
  expect(cache.take(sql, inner) == nullptr, "a reentrant execution must prepare its own statement");
  sqlite3_stmt* second = prepare(db, sql);
  cache.put(sql, second, inner);
  cache.put(sql, first, outer);
  expect(liveStatements(db) == 1, "returning the outer statement finalizes it");
  expect(cache.take(sql, inner) == second, "the first statement returned for the same SQL wins");
  cache.put(sql, second, inner);

  expect(cache.take(sql, outer) == second, "borrow the winner again");
  sqlite3_stmt* replacement = prepare(db, sql);
  cache.put(sql, replacement, inner);
  for (size_t i = 0; i < SQLiteStatementCache::kCapacity; i++) {
    const std::string otherSql = "SELECT " + std::to_string(i + 2);
    cache.put(otherSql, prepare(db, otherSql), inner);
  }
  expect(cache.take(sql, inner) == nullptr, "the returned reentrant statement can be evicted");
  cache.put(sql, second, outer);
  expect(cache.take(sql, outer) == second, "the outer statement can return after its replacement was evicted");
  cache.put(sql, second, outer);
}

void testEviction(sqlite3* db) {
  SQLiteStatementCache::Checkout checkout;
  SQLiteStatementCache::Checkout inner;
  SQLiteStatementCache cache;
  for (size_t i = 0; i < SQLiteStatementCache::kCapacity; i++) {
    const std::string sql = "SELECT " + std::to_string(i);
    cache.put(sql, prepare(db, sql), checkout);
  }
  sqlite3_stmt* oldest = cache.take("SELECT 0", checkout);
  expect(oldest != nullptr, "the oldest statement is still cached at capacity");
  cache.put("SELECT 0", oldest, checkout);
  const std::string newestSql = "SELECT " + std::to_string(SQLiteStatementCache::kCapacity);
  cache.put(newestSql, prepare(db, newestSql), checkout);
  expect(liveStatements(db) == static_cast<int>(SQLiteStatementCache::kCapacity), "the idle cache stays within capacity");
  expect(cache.take("SELECT 1", checkout) == nullptr, "the least recently used statement is evicted");

  expect(cache.take("SELECT 0", checkout) == oldest, "returning a hit makes it most recently used");
  cache.put("SELECT -1", prepare(db, "SELECT -1"), inner);
  expect(liveStatements(db) == static_cast<int>(SQLiteStatementCache::kCapacity) + 1,
         "a checked-out statement does not count toward capacity");
  cache.put("SELECT 0", oldest, checkout);
  expect(liveStatements(db) == static_cast<int>(SQLiteStatementCache::kCapacity), "returning to a full cache evicts an idle statement");
  expect(cache.take("SELECT 2", checkout) == nullptr, "returning to a full cache evicts the oldest idle statement");
}

void testReuseAfterError(sqlite3* db) {
  expect(sqlite3_exec(db, "CREATE TABLE cache_error (id INTEGER PRIMARY KEY); INSERT INTO cache_error VALUES (1)", nullptr, nullptr,
                      nullptr) == SQLITE_OK,
         "set up a constraint violation");
  SQLiteStatementCache::Checkout checkout;
  SQLiteStatementCache cache;
  const std::string sql = "INSERT INTO cache_error VALUES (?)";
  sqlite3_stmt* statement = prepare(db, sql);
  cache.put(sql, statement, checkout);
  expect(cache.take(sql, checkout) == statement, "the failing execution begins with a cache hit");
  sqlite3_bind_int(statement, 1, 1);
  expect(sqlite3_step(statement) == SQLITE_CONSTRAINT, "inserting a duplicate key fails");
  expect(sqlite3_reset(statement) == SQLITE_CONSTRAINT, "reset reports the previous failure");
  sqlite3_clear_bindings(statement);
  cache.put(sql, statement, checkout);
  expect(cache.take(sql, checkout) == statement, "a reset statement is reusable after a failure");
  sqlite3_bind_int(statement, 1, 2);
  expect(sqlite3_step(statement) == SQLITE_DONE, "the next execution succeeds");
  sqlite3_reset(statement);
  sqlite3_clear_bindings(statement);
  cache.put(sql, statement, checkout);
}

void testRepeatedLongSql(sqlite3* db) {
  SQLiteStatementCache::Checkout checkout;
  SQLiteStatementCache cache;
  const std::string sql = "SELECT 1 /* " + std::string(512, 'x') + " */";
  sqlite3_stmt* statement = prepare(db, sql);
  cache.put(sql, statement, checkout);
  for (size_t i = 0; i < 256; i++) {
    expect(cache.take(sql, checkout) == statement, "long SQL keeps its index entry across repeated checkouts");
    cache.put(sql, statement, checkout);
  }
  expect(liveStatements(db) == 1, "repeated long SQL checkouts retain only one statement");
}

void testClear(sqlite3* db) {
  SQLiteStatementCache::Checkout checkout;
  SQLiteStatementCache cache;
  const std::string sql = "SELECT 1";
  sqlite3_stmt* statement = prepare(db, sql);
  cache.put(sql, statement, checkout);
  cache.put("SELECT 2", prepare(db, "SELECT 2"), checkout);
  expect(cache.take(sql, checkout) == statement, "borrow a statement before clearing");
  cache.clear();
  expect(liveStatements(db) == 1 && sqlite3_next_stmt(db, nullptr) == statement, "clear finalizes only idle statements");
  cache.put(sql, statement, checkout);
  expect(cache.take(sql, checkout) == statement, "clear invalidates the old checkout position");
  cache.put(sql, statement, checkout);
}

} // namespace

int main() {
  sqlite3* db = nullptr;
  try {
    for (const char* sql : {"SELECT 1", "  select * FROM t", "insert into t VALUES (1)", "UPDATE t SET a = 1", "DELETE FROM t",
                            "REPLACE INTO t VALUES (1)", "WITH x AS (SELECT 1) SELECT * FROM x", "VALUES (1)",
                            "-- leading comment\nSELECT 1", "/* block */ SELECT 1", "\n\t/* a */ -- b\n insert INTO t VALUES (2)"}) {
      expect(SQLiteStatementCache::isCacheable(sql), std::string("expected cacheable: ") + sql);
    }
    for (const char* sql :
         {"PRAGMA cache_size = 100", "BEGIN", "COMMIT", "ROLLBACK", "ATTACH DATABASE 'a' AS a", "DETACH a", "CREATE TABLE t (a)",
          "DROP TABLE t", "VACUUM", "SAVEPOINT s", "", "   ", "-- only a comment", "/* unterminated", "SELECTED", "1"}) {
      expect(!SQLiteStatementCache::isCacheable(sql), std::string("expected not cacheable: ") + sql);
    }

    if (sqlite3_open(":memory:", &db) != SQLITE_OK) {
      throw std::runtime_error("cannot open an in-memory database");
    }
    testReuse(db);
    testOverlappingCheckouts(db);
    testEviction(db);
    testReuseAfterError(db);
    testClear(db);
    testRepeatedLongSql(db);
    expect(liveStatements(db) == 0, "destroying the cache finalizes its statements");
    expect(sqlite3_close(db) == SQLITE_OK, "the database closes without any live statements");
    std::cout << "[PASS] statement cache reuse, reentrancy, eviction, error recovery and cleanup\n";
    return 0;
  } catch (const std::exception& error) {
    std::cerr << "[FAIL] " << error.what() << '\n';
    if (db != nullptr) {
      sqlite3_close_v2(db);
    }
    return 1;
  }
}
