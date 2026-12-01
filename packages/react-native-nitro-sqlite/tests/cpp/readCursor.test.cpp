#include "SQLiteReadCursor.hpp"
#include "SQLiteStatementTail.hpp"
#include <chrono>
#include <iostream>
#include <limits>
#include <stdexcept>

namespace fs = std::filesystem;
using namespace margelo::nitro::nitrosqlite;

namespace {

void expect(bool condition, const std::string& message) {
  if (!condition) {
    throw std::runtime_error(message);
  }
}

template <typename Action>
void expectError(Action action, const std::string& message) {
  try {
    action();
  } catch (const SQLiteException&) {
    return;
  }
  throw std::runtime_error(message);
}

void execute(const SQLiteConnectionPtr& connection, const char* sql) {
  if (sqlite3_exec(connection->database, sql, nullptr, nullptr, nullptr) != SQLITE_OK) {
    throw std::runtime_error(sqlite3_errmsg(connection->database));
  }
}

int checkpoint(const SQLiteConnectionPtr& writer) {
  auto statement = prepareSingleStatement(writer->database, "PRAGMA main.wal_checkpoint(TRUNCATE)");
  const int status = sqlite3_step(statement.get());
  expect(status == SQLITE_ROW, "checkpoint must report its status: " + std::to_string(status) + " " + sqlite3_errmsg(writer->database));
  return sqlite3_column_int(statement.get(), 0);
}

struct Page {
  std::vector<int> rows;
  std::string columnName;
  bool done;
};

Page read(SQLiteReadCursor& cursor) {
  Page page;
  page.done = cursor.readPage([&](sqlite3_stmt* statement, int status) {
    page.columnName = sqlite3_column_name(statement, 0);
    if (status == SQLITE_ROW) {
      page.rows.push_back(sqlite3_column_int(statement, 0));
    }
  });
  return page;
}

void verifyPages(const SQLiteConnectionPtr& writer) {
  SQLiteReadCursor cursor(writer, "SELECT id AS item_id FROM items WHERE id <= ? ORDER BY id; -- tail", 2, std::nullopt,
                          [](sqlite3_stmt* statement) { expect(sqlite3_bind_int(statement, 1, 4) == SQLITE_OK, "bind page limit"); });
  expect(sqlite3_stmt_busy(sqlite3_next_stmt(cursor.connection()->database, nullptr)) == 0, "open must leave the statement unstepped");
  expect(cursor.getExternalMemorySize() > sizeof(SQLiteReadCursor) + sizeof(SQLiteConnection),
         "memory estimate includes SQLite allocations");
  auto first = read(cursor);
  expect(first.rows == std::vector{1, 2} && first.columnName == "item_id" && !first.done, "first page must have exactly two rows");
  auto second = read(cursor);
  expect(second.rows == std::vector{3, 4} && !second.done, "a full page must not step ahead to check exhaustion");
  auto terminal = read(cursor);
  expect(terminal.rows.empty() && terminal.columnName == "item_id" && terminal.done, "exact boundaries need an empty terminal page");
  expectError([&] { read(cursor); }, "an exhausted cursor must reject another page");

  SQLiteReadCursor empty(writer, "SELECT id AS item_id FROM items WHERE 0", 2, std::nullopt);
  auto page = read(empty);
  expect(page.rows.empty() && page.columnName == "item_id" && page.done, "an empty result must still have metadata");

  SQLiteReadCursor lateError(writer, "SELECT CASE WHEN id = 3 THEN abs(-9223372036854775808) ELSE id END FROM items ORDER BY id", 2,
                             std::nullopt);
  expect(read(lateError).rows == std::vector{1, 2}, "the first request must not evaluate the next page's rows");
  expectError([&] { read(lateError); }, "the next page must report its SQLite error");
  expect(!lateError.connection(), "a stepping error must close the reader");

  for (const double size : {0., 1.5, 4097., std::numeric_limits<double>::quiet_NaN()}) {
    expectError([&] { SQLiteReadCursor invalid(writer, "SELECT id FROM items", size, std::nullopt); }, "must reject invalid page sizes");
  }
  for (const char* sql : {"-- empty", "SELECT 1; SELECT 2", "INSERT INTO items VALUES (90) RETURNING id", "PRAGMA journal_mode", "BEGIN",
                          "ATTACH ':memory:' AS other"}) {
    expectError([&] { SQLiteReadCursor invalid(writer, sql, 2, std::nullopt); }, "must reject query: " + std::string(sql));
  }
}

template <typename Action>
void expectCode(Action action, int code) {
  try {
    action();
  } catch (const SQLiteException& error) {
    expect(error.sqliteCode() == code, "SQLite result code must survive the native exception");
    expect(std::string(error.what()).find("[SQLiteCode=" + std::to_string(code) + "]") != std::string::npos,
           "SQLite result code must survive the JavaScript exception bridge");
    return;
  }
  throw std::runtime_error("Expected a SQLite failure");
}

void verifyRollbackJournal(const SQLiteConnectionPtr& writer) {
  execute(writer, "PRAGMA journal_mode=DELETE");
  SQLiteReadCursor cursor(writer, "SELECT id FROM items ORDER BY id", 1, std::nullopt);
  expect(read(cursor).rows == std::vector{1}, "rollback journal must support paged reads");
  expect(sqlite3_exec(writer->database, "INSERT INTO items VALUES (99)", nullptr, nullptr, nullptr) == SQLITE_BUSY,
         "a parked reader must block an autocommit write");
  execute(writer, "BEGIN; UPDATE items SET id = 98 WHERE id = 4");
  expect(sqlite3_exec(writer->database, "COMMIT", nullptr, nullptr, nullptr) == SQLITE_BUSY,
         "a parked reader must block an explicit commit");
  cursor.close();
  execute(writer, "COMMIT; UPDATE items SET id = 4 WHERE id = 98");

  execute(writer, "BEGIN EXCLUSIVE");
  expectCode([&] { SQLiteReadCursor blocked(writer, "SELECT id FROM items", 1, std::nullopt); }, SQLITE_BUSY);
  execute(writer, "ROLLBACK");

  SQLiteReadCursor blockedStep(writer, "SELECT id FROM items", 1, std::nullopt);
  execute(writer, "BEGIN EXCLUSIVE");
  expectCode([&] { read(blockedStep); }, SQLITE_BUSY);
  expect(!blockedStep.connection(), "a busy step must release its reader");
  execute(writer, "ROLLBACK");
  SQLiteReadCursor retry(writer, "SELECT id FROM items ORDER BY id", 4, std::nullopt);
  expect(read(retry).rows == std::vector({1, 2, 3, 4}), "a new cursor must succeed once the lock is released");
  retry.close();
  execute(writer, "INSERT INTO items VALUES (99); DELETE FROM items WHERE id = 99");
}

void verifySchemaScope(const SQLiteConnectionPtr& writer) {
  execute(writer, "CREATE TEMP TABLE local_items (id); ATTACH ':memory:' AS extra; CREATE TABLE extra.items (id)");
  for (const char* query : {"SELECT * FROM temp.local_items", "SELECT * FROM extra.items"}) {
    expectCode([&] { SQLiteReadCursor cursor(writer, query, 1, std::nullopt); }, SQLITE_ERROR);
  }
  execute(writer, "DROP TABLE temp.local_items; DETACH extra");
}

void verifySnapshot(const SQLiteConnectionPtr& writer) {
  expect(checkpoint(writer) == 0, "checkpoint before reading must succeed");
  execute(writer, "BEGIN; UPDATE items SET id = 60 WHERE id = 4");
  {
    SQLiteReadCursor cursor(writer, "SELECT id FROM items ORDER BY id", 3, std::nullopt);
    expect(read(cursor).rows == std::vector{1, 2, 3}, "reader must open inside a writer transaction");
    execute(writer, "COMMIT; INSERT INTO items VALUES (7)");
    expect(checkpoint(writer) == 1, "an open reader must pin its WAL snapshot");
    auto remaining = read(cursor);
    expect(remaining.rows == std::vector{4} && remaining.done, "pages must see the same committed snapshot through transaction completion");
    expect(checkpoint(writer) == 0, "exhaustion must release the WAL snapshot");
  }

  SQLiteReadCursor earlyClose(writer, "SELECT id FROM items ORDER BY id", 1, std::nullopt);
  read(earlyClose);
  execute(writer, "INSERT INTO items VALUES (8)");
  expect(checkpoint(writer) == 1, "the partial read must still hold a WAL snapshot");
  earlyClose.close();
  expect(earlyClose.getExternalMemorySize() == sizeof(SQLiteReadCursor), "closed cursor releases its external memory estimate");
  earlyClose.close();
  expect(checkpoint(writer) == 0, "explicit close must release the WAL snapshot");
  expectError([&] { read(earlyClose); }, "a closed cursor must reject another page");
}

} // namespace

int main() {
  const auto path = fs::temp_directory_path() /
                    ("nitro-sqlite-cursor-" + std::to_string(std::chrono::steady_clock::now().time_since_epoch().count()) + ".sqlite");
  try {
    auto registry = std::make_unique<DatabaseConnections>();
    const auto name = path.filename().string();
    registry->open(name, path, false);
    const auto writer = registry->get(name);
    execute(writer, "CREATE TABLE items (id INTEGER PRIMARY KEY); INSERT INTO items VALUES (1), (2), (3), (4)");

    verifyRollbackJournal(writer);
    verifySchemaScope(writer);
    execute(writer, "PRAGMA journal_mode=WAL");
    verifyPages(writer);
    verifySnapshot(writer);

    {
      SQLiteReadCursor cursor(writer, "SELECT id FROM items ORDER BY id", 2, std::nullopt);
      registry.reset();
      DatabaseConnections other;
      expect(other.findLivePath(path, path) == path, "file migration must see a cursor's connection after its source closes");
      expectError([&] { other.drop(name, path, std::nullopt); }, "a cursor must prevent deletion of its file");
      expectError([&] { SQLiteReadCursor stale(writer, "SELECT 1", 1, std::nullopt); }, "a closed source must not open a new cursor");
      expect(read(cursor).rows == std::vector{1, 2}, "cursor must outlive its source connection");
    }
    DatabaseConnections other;
    other.drop(name, path, std::nullopt);
    std::cout << "[PASS] cursor pages, snapshots, and reader cleanup\n";
    return 0;
  } catch (const std::exception& error) {
    std::cerr << "[FAIL] " << error.what() << '\n';
    fs::remove(path);
    return 1;
  }
}
