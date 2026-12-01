#pragma once

#include "SQLiteDatabaseConnections.hpp"
#include "SQLiteOperationCancellation.hpp"

namespace margelo::nitro::nitrosqlite {

/** Restricts one execution to reads and makes its handle available for interruption.
 * The caller holds the connection mutex for this scope and resets or finalizes
 * the statement before releasing it.
 */
class SQLiteReadCancellationScope final {
public:
  SQLiteReadCancellationScope(SQLiteConnection& connection, SQLiteOperationCancellation* cancellation)
      : _connection(connection), _cancellation(cancellation) {
    if (_cancellation == nullptr) {
      return;
    }
    _cancellation->throwIfCancelled();
    if (sqlite3_get_autocommit(_connection.database) == 0) {
      throw SQLiteException::SqlExecution("Cancellable reads require a connection outside a transaction");
    }
    sqlite3_stmt* anchor = nullptr;
    const int status = sqlite3_prepare_v2(_connection.database, "SELECT 1", -1, &anchor, nullptr);
    _interruptAnchor.reset(anchor);
    if (status != SQLITE_OK || sqlite3_step(anchor) != SQLITE_ROW) {
      throw SQLiteException::SqlExecution(sqlite3_errmsg(_connection.database));
    }
    // SQLite clears an interrupt when the next statement starts with no other statement
    // running. Keep a paused statement open so an abort before the read's first step sticks.
    _cancellation->activate(_connection.database);

    _connection.isCancellableRead = true;
  }

  ~SQLiteReadCancellationScope() {
    if (_cancellation != nullptr) {
      _cancellation->deactivate();
      _connection.isCancellableRead = false;
    }
  }

  SQLiteReadCancellationScope(const SQLiteReadCancellationScope&) = delete;
  SQLiteReadCancellationScope& operator=(const SQLiteReadCancellationScope&) = delete;

  /** Reject writes before stepping, including operations authorized only during their first step. */
  void checkStatement(sqlite3_stmt* statement) const {
    if (_cancellation == nullptr) {
      return;
    }
    _cancellation->throwIfCancelled();
    if (sqlite3_stmt_readonly(statement) == 0) {
      throw SQLiteException::SqlExecution("Cancellation is only supported for read-only queries");
    }
  }

  /** Validate a statement prepared outside the read policy without expiring other statements.
   * @p authorized records successful validation. Clear it after any execution outside this
   * scope, which could recompile the SQL against a changed schema without the read policy.
   */
  void authorizeStatement(sqlite3_stmt* statement, bool& authorized) const {
    checkStatement(statement);
    if (_cancellation == nullptr) {
      authorized = false;
      return;
    }
    if (authorized) {
      return;
    }
    sqlite3_stmt* validation = nullptr;
    const int status = sqlite3_prepare_v2(_connection.database, sqlite3_sql(statement), -1, &validation, nullptr);
    const std::unique_ptr<sqlite3_stmt, decltype(&sqlite3_finalize)> checked(validation, sqlite3_finalize);
    if (status != SQLITE_OK) {
      throw SQLiteException::SqlExecution(sqlite3_errmsg(_connection.database));
    }
    authorized = true;
  }

private:
  SQLiteConnection& _connection;
  SQLiteOperationCancellation* const _cancellation;
  std::unique_ptr<sqlite3_stmt, decltype(&sqlite3_finalize)> _interruptAnchor{nullptr, sqlite3_finalize};
};

} // namespace margelo::nitro::nitrosqlite
