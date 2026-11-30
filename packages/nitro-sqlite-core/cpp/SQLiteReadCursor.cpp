#include "SQLiteReadCursor.hpp"
#include "SQLiteException.hpp"
#include "SQLiteStatementTail.hpp"
#include <cmath>

namespace margelo::nitro::nitrosqlite {

namespace {

  size_t checkedPageSize(double pageSize) {
    if (!std::isfinite(pageSize) || pageSize != std::trunc(pageSize) || pageSize < 1 || pageSize > 4096) {
      throw SQLiteException::SqlExecution("Cursor page size must be an integer from 1 to 4096");
    }
    return static_cast<size_t>(pageSize);
  }

  int authorizeCursorQuery(void*, int action, const char*, const char*, const char*, const char*) {
    switch (action) {
      case SQLITE_ATTACH:
      case SQLITE_DETACH:
      case SQLITE_PRAGMA:
      case SQLITE_SAVEPOINT:
      case SQLITE_TRANSACTION:
        return SQLITE_DENY;
      default:
        return SQLITE_OK;
    }
  }

} // namespace

SQLiteReadCursor::SQLiteReadCursor(const SQLiteConnectionPtr& source, const std::string& query, double pageSize,
                                   const std::optional<std::string>& encryptionKey, const std::function<void(sqlite3_stmt*)>& bind)
    : _pageSize(checkedPageSize(pageSize)), _connection(DatabaseConnections::openCursorReader(source, encryptionKey)) {
  if (query.find('\0') != std::string::npos) {
    throw SQLiteException::SqlExecution("Cursor query contains a NUL byte");
  }

  std::lock_guard lock(_connection->mutex);
  sqlite3* db = _connection->database;
  if (sqlite3_set_authorizer(db, authorizeCursorQuery, nullptr) != SQLITE_OK) {
    throw SQLiteException::SqlExecution(sqlite3_errmsg(db));
  }

  // Keep the statement local until validation and binding succeed so errors finalize it under the lock.
  auto statement = prepareSingleStatement(db, query);
  if (!sqlite3_stmt_readonly(statement.get()) || sqlite3_column_count(statement.get()) == 0) {
    throw SQLiteException::SqlExecution("A cursor requires one read-only query that returns rows");
  }
  if (bind) {
    bind(statement.get());
  }
  _statement = std::move(statement);
}

SQLiteReadCursor::~SQLiteReadCursor() {
  close();
}

const SQLiteConnectionPtr& SQLiteReadCursor::connection() const {
  return _connection;
}

bool SQLiteReadCursor::readPage(const std::function<void(sqlite3_stmt*, int)>& visit) {
  const auto connection = _connection;
  if (!connection) {
    throw SQLiteException::SqlExecution("The query cursor is closed");
  }

  std::lock_guard lock(connection->mutex);
  try {
    for (size_t row = 0; row < _pageSize; ++row) {
      const int status = sqlite3_step(_statement.get());
      if (status != SQLITE_ROW && status != SQLITE_DONE) {
        throw SQLiteException::SqlExecution(sqlite3_errmsg(connection->database));
      }
      visit(_statement.get(), status);
      if (status == SQLITE_DONE) {
        close();
        return true;
      }
    }
    return false;
  } catch (...) {
    close();
    throw;
  }
}

void SQLiteReadCursor::close() noexcept {
  if (auto connection = std::move(_connection)) {
    std::lock_guard lock(connection->mutex);
    _statement.reset();
    connection->close();
  }
}

} // namespace margelo::nitro::nitrosqlite
