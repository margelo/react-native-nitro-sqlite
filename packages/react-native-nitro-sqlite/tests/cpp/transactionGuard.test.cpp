#include "SQLiteDatabaseConnections.hpp"
#include <future>
#include <iostream>
#include <stdexcept>
#include <string>

using namespace margelo::nitro::rnnitrosqlite;

void expect(bool condition, const std::string& message) {
  if (!condition)
    throw std::runtime_error(message);
}

int execute(const SQLiteConnectionPtr& connection, const char* query, bool requireTransaction = false) {
  std::lock_guard lock(connection->mutex);
  if (requireTransaction)
    connection->requireActiveTransaction();
  return sqlite3_exec(connection->database, query, nullptr, nullptr, nullptr);
}

bool rejects(const SQLiteConnectionPtr& connection, const char* query) {
  try {
    execute(connection, query, true);
    return false;
  } catch (const std::exception&) {
    return true;
  }
}

int main() {
  sqlite3* database = nullptr;
  expect(sqlite3_open(":memory:", &database) == SQLITE_OK, "open real in-memory SQLite");
  const auto connection = std::make_shared<SQLiteConnection>("guard", ":memory:", false, database);
  expect(execute(connection, "CREATE TABLE items (id INTEGER PRIMARY KEY)") == SQLITE_OK, "create table");
  for (const bool isRollback : {true, false}) {
    expect(execute(connection, "BEGIN") == SQLITE_OK, "begin manual transaction");
    expect(execute(connection, "INSERT INTO items VALUES (1)", true) == SQLITE_OK, "initial write");
    const auto query = isRollback ? "INSERT OR ROLLBACK INTO items VALUES (1)" : "INSERT OR ABORT INTO items VALUES (1)";
    expect(execute(connection, query, true) == SQLITE_CONSTRAINT, "real constraint error");
    expect((sqlite3_get_autocommit(connection->database) != 0) == isRollback, "SQLite transaction state after constraint");
    expect(rejects(connection, "SAVEPOINT child") == isRollback, "guard savepoint creation");
    expect(rejects(connection, "INSERT INTO items VALUES (2)") == isRollback, "guard ordinary write");
    if (!isRollback) {
      expect(execute(connection, "RELEASE child", true) == SQLITE_OK, "release healthy savepoint");
      expect(execute(connection, "ROLLBACK", true) == SQLITE_OK, "manual rollback still works");
    }
  }

  expect(execute(connection, "BEGIN; INSERT INTO items VALUES (1)") == SQLITE_OK, "begin queued transaction");
  std::promise<void> mayExecute;
  auto ready = mayExecute.get_future().share();
  std::promise<int> rollbackResult;
  std::promise<bool> savepointRejected;
  std::promise<bool> writeRejected;
  connection->enqueueAsync([&]() {
    ready.wait();
    rollbackResult.set_value(execute(connection, "INSERT OR ROLLBACK INTO items VALUES (1)", true));
  });
  connection->enqueueAsync([&]() { savepointRejected.set_value(rejects(connection, "SAVEPOINT queued")); });
  connection->enqueueAsync([&]() { writeRejected.set_value(rejects(connection, "INSERT INTO items VALUES (2)")); });
  mayExecute.set_value();
  expect(rollbackResult.get_future().get() == SQLITE_CONSTRAINT, "queued rollback constraint");
  expect(savepointRejected.get_future().get(), "check queued savepoint on execution");
  expect(writeRejected.get_future().get(), "check queued write on execution");
  expect(execute(connection, "BEGIN; INSERT INTO items VALUES (3); COMMIT") == SQLITE_OK, "manual transaction retry after FIFO drains");

  sqlite3_stmt* statement = nullptr;
  expect(sqlite3_prepare_v2(connection->database, "SELECT id FROM items", -1, &statement, nullptr) == SQLITE_OK, "select results");
  expect(sqlite3_step(statement) == SQLITE_ROW && sqlite3_column_int(statement, 0) == 3, "only the retry committed");
  expect(sqlite3_step(statement) == SQLITE_DONE, "no autocommitted rows escaped");
  sqlite3_finalize(statement);
  connection->close();
  expect(rejects(connection, "SAVEPOINT closed"), "closed connection guard");
  std::cout << "transaction guard tests passed\n";
}
