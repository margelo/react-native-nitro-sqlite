#pragma once

#include "SQLiteDatabaseConnections.hpp"
#include "SQLiteOperationCancellation.hpp"

namespace margelo::nitro::rnnitrosqlite {

/** Restricts one execution to reads and interrupts it on the thread using SQLite.
 * The caller holds the connection mutex for this scope and resets or finalizes
 * the statement before releasing it.
 */
class SQLiteReadCancellationScope final {
public:
  SQLiteReadCancellationScope(const SQLiteConnection& connection, const SQLiteOperationCancellation* cancellation)
      : _connection(connection), _cancellation(cancellation) {
    if (_cancellation == nullptr) {
      return;
    }
    _cancellation->throwIfCancelled();
    if (sqlite3_get_autocommit(_connection.database) == 0) {
      throw SQLiteException::SqlExecution("Cancellable reads require a connection outside a transaction");
    }
#ifdef SQLITE_OMIT_PROGRESS_CALLBACK
    throw SQLiteException::SqlExecution("Cancellable reads require SQLite progress callbacks");
#else
    // Setting the authorizer expires existing statements. SQLite checks the read policy
    // when it recompiles them, including prepared statements and cached statements.
    sqlite3_set_authorizer(_connection.database, authorizeRead, nullptr);
    sqlite3_progress_handler(
        _connection.database, 1000,
        [](void* context) -> int { return static_cast<const SQLiteReadCancellationScope*>(context)->_cancellation->isCancelled(); }, this);
#endif
  }

  ~SQLiteReadCancellationScope() {
#ifndef SQLITE_OMIT_PROGRESS_CALLBACK
    if (_cancellation != nullptr) {
      sqlite3_progress_handler(_connection.database, 0, nullptr, nullptr);
      _connection.restoreAuthorizer();
    }
#endif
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
  const SQLiteOperationCancellation* const _cancellation;
};

} // namespace margelo::nitro::rnnitrosqlite
