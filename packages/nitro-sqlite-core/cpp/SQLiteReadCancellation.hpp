#pragma once

#include "SQLiteDatabaseConnections.hpp"
#include "SQLiteOperationCancellation.hpp"

namespace margelo::nitro::rnnitrosqlite {

/** Restricts one execution to reads and makes its handle available for interruption.
 * The caller holds the connection mutex for this scope and resets or finalizes
 * the statement before releasing it.
 */
class SQLiteReadCancellationScope final {
public:
  SQLiteReadCancellationScope(const SQLiteConnection& connection, SQLiteOperationCancellation* cancellation)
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

    // Setting the authorizer expires existing statements. SQLite checks the read policy
    // when it recompiles them, including prepared statements and cached statements.
    sqlite3_set_authorizer(_connection.database, authorizeRead, nullptr);
  }

  ~SQLiteReadCancellationScope() {
    if (_cancellation != nullptr) {
      _cancellation->deactivate();
      _connection.restoreAuthorizer();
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

private:
  static int authorizeRead(void*, int action, const char*, const char* detail, const char*, const char*) {
    switch (action) {
      case SQLITE_SELECT:
      case SQLITE_READ:
      case SQLITE_RECURSIVE:
        return SQLITE_OK;
      case SQLITE_FUNCTION:
        return detail != nullptr && sqlite3_stricmp(detail, "load_extension") == 0 ? SQLITE_DENY : SQLITE_OK;
      default:
        return SQLITE_DENY;
    }
  }

  const SQLiteConnection& _connection;
  SQLiteOperationCancellation* const _cancellation;
  std::unique_ptr<sqlite3_stmt, decltype(&sqlite3_finalize)> _interruptAnchor{nullptr, sqlite3_finalize};
};

} // namespace margelo::nitro::rnnitrosqlite
