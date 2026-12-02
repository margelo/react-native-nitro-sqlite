#pragma once

#include "SQLiteException.hpp"
#include "sqlite/sqlite3.h"
#include <memory>

namespace margelo::nitro::nitrosqlite {

// sqlite3_prepare_v2 compiles only the first statement of a query and points its tail at the rest.
// Preparing that tail lets SQLite decide whether it holds more than whitespace, comments, or semicolons:
// those prepare to a null statement, while another statement prepares or fails to prepare.
// Shared with the host test so the check runs against the bundled SQLite.
inline bool hasTrailingStatement(sqlite3* db, const char* tail) {
  if (tail == nullptr || *tail == '\0') {
    return false;
  }

  sqlite3_stmt* statement = nullptr;
  const int status = sqlite3_prepare_v2(db, tail, -1, &statement, nullptr);
  sqlite3_finalize(statement);
  return status != SQLITE_OK || statement != nullptr;
}

using SQLiteStatement = std::unique_ptr<sqlite3_stmt, decltype(&sqlite3_finalize)>;

inline SQLiteStatement prepareSingleStatement(sqlite3* db, const std::string& query) {
  sqlite3_stmt* rawStatement = nullptr;
  const char* tail = nullptr;
  const int status = sqlite3_prepare_v2(db, query.c_str(), -1, &rawStatement, &tail);
  SQLiteStatement statement(rawStatement, sqlite3_finalize);
  if (status != SQLITE_OK) {
    throw SQLiteException::SqlExecution(sqlite3_errmsg(db), sqlite3_extended_errcode(db));
  }
  if (!statement) {
    throw SQLiteException::SqlExecution("Query does not contain any SQL statement");
  }
  if (hasTrailingStatement(db, tail)) {
    throw SQLiteException::SqlExecution("Query contains more than one SQL statement");
  }
  return statement;
}

} // namespace margelo::nitro::nitrosqlite
