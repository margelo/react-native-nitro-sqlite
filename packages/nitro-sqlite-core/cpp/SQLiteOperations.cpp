#include "SQLiteOperations.hpp"
#include "SQLiteException.hpp"
#include "SQLiteLazyQueryRows.hpp"
#include "SQLiteStatementGroup.hpp"
#include "SQLiteStatementTail.hpp"
#include "SQLiteUtils.hpp"
#include "sqlite/sqlite3.h"
#include <NitroModules/ArrayBuffer.hpp>
#include <cmath>
#include <ctime>
#include <exception>
#include <iostream>
#include <limits>
#include <memory>
#include <mutex>
#include <optional>
#include <sstream>
#include <unistd.h>

#ifdef NITRO_SQLITE_VEC
// Angle-bracket so it resolves via -I (CocoaPods intercepts quoted includes).
#include <SQLiteVecRegisterVectorExtensions.hpp>
#endif

using namespace facebook;

namespace margelo::nitro::nitrosqlite {

static constexpr double kInt64MinAsDouble = static_cast<double>(std::numeric_limits<int64_t>::min());
static constexpr double kInt64UpperBoundAsDouble = -kInt64MinAsDouble;

void sqliteOpenDb(DatabaseConnections& connections, const std::string& dbName, const std::string& docPath, bool readOnly,
                  const std::optional<std::string>& encryptionKey) {
#ifdef NITRO_SQLITE_VEC
  // Register before opening so the connection exposes vec0 + vec_*.
  margelo::nitrosqlitevec::registerVectorExtensions();
#endif
  const std::string dbPath = readOnly ? docPath + "/" + dbName : get_db_path(dbName, docPath);
  connections.open(dbName, dbPath, readOnly, encryptionKey);
}

std::string sqliteOpenConnection(DatabaseConnections& connections, const std::string& dbName, const std::string& docPath, bool readOnly,
                                 const std::optional<std::string>& encryptionKey) {
  if (sqlite3_threadsafe() == 0) {
    throw SQLiteException(SQLiteExceptionType::DatabaseCannotBeOpened, "Independent connections require a thread-safe SQLite build");
  }
#ifdef NITRO_SQLITE_VEC
  margelo::nitrosqlitevec::registerVectorExtensions();
#endif
  const std::string dbPath = readOnly ? docPath + "/" + dbName : get_db_path(dbName, docPath);
  return connections.openIndependent(dbPath, readOnly, encryptionKey);
}

void sqliteAttachDb(const SQLiteConnectionPtr& connection, const std::string& docPath, const std::string& databaseToAttach,
                    const std::string& alias) {
  std::string dbPath = get_db_path(databaseToAttach, docPath);
  std::string statement = "ATTACH DATABASE '" + dbPath + "' AS " + alias;

  try {
    sqliteExecuteCommand(connection, statement);
  } catch (SQLiteException& e) {
    throw SQLiteException(SQLiteExceptionType::UnableToAttachToDatabase,
                          connection->name + " was unable to attach another database: " + std::string(e.what()));
  }
}

void sqliteDetachDb(const SQLiteConnectionPtr& connection, const std::string& alias) {
  std::string statement = "DETACH DATABASE " + alias;

  try {
    sqliteExecuteCommand(connection, statement);
  } catch (SQLiteException& e) {
    throw SQLiteException(SQLiteExceptionType::UnableToAttachToDatabase,
                          connection->name + " was unable to detach database: " + std::string(e.what()));
  }
}

void sqliteRemoveDb(DatabaseConnections& connections, const std::string& dbName, const std::string& docPath,
                    const std::optional<std::string>& connectionId, const std::optional<std::string>& otherDocPath) {
  std::optional<std::filesystem::path> otherPath;
  if (otherDocPath) {
    otherPath = std::filesystem::path(*otherDocPath) / dbName;
  }
  connections.drop(dbName, std::filesystem::path(docPath) / dbName, connectionId, otherPath);
}

void bindStatement(sqlite3_stmt* statement, const SQLiteQueryParams& values) {
  for (size_t valueIndex = 0; valueIndex < values.size(); valueIndex++) {
    int sqliteIndex = valueIndex + 1;
    const auto& optionalValue = values.at(valueIndex);
    int bindStatus = SQLITE_OK;

    if (!optionalValue || std::holds_alternative<NullType>(*optionalValue)) {
      bindStatus = sqlite3_bind_null(statement, sqliteIndex);
    } else if (std::holds_alternative<bool>(*optionalValue)) {
      bindStatus = sqlite3_bind_int(statement, sqliteIndex, std::get<bool>(*optionalValue));
    } else if (std::holds_alternative<double>(*optionalValue)) {
      // Bind whole numbers as INTEGER so vec0 rowid/pk/partition (which reject REAL) work; SQLite still coerces to REAL for REAL columns.
      double doubleValue = std::get<double>(*optionalValue);
      if (std::trunc(doubleValue) == doubleValue && doubleValue >= kInt64MinAsDouble && doubleValue < kInt64UpperBoundAsDouble) {
        bindStatus = sqlite3_bind_int64(statement, sqliteIndex, static_cast<sqlite3_int64>(doubleValue));
      } else {
        bindStatus = sqlite3_bind_double(statement, sqliteIndex, doubleValue);
      }
    } else if (std::holds_alternative<std::string>(*optionalValue)) {
      const auto& stringValue = std::get<std::string>(*optionalValue);
      bindStatus = sqlite3_bind_text(statement, sqliteIndex, stringValue.c_str(), stringValue.length(), SQLITE_TRANSIENT);
    } else if (std::holds_alternative<ArrayBuffer>(*optionalValue)) {
      const auto& arrayBufferValue = std::get<ArrayBuffer>(*optionalValue);
      // Empty buffers may have no data pointer, which sqlite3_bind_blob would bind as NULL.
      bindStatus = arrayBufferValue.size() == 0
                       ? sqlite3_bind_zeroblob(statement, sqliteIndex, 0)
                       : sqlite3_bind_blob(statement, sqliteIndex, arrayBufferValue.data(), arrayBufferValue.size(), SQLITE_TRANSIENT);
    }

    if (bindStatus != SQLITE_OK) {
      throw SQLiteException::SqlExecution("Failed to bind parameter " + std::to_string(sqliteIndex) + " (SQLite error " +
                                          std::to_string(bindStatus) + "): " + sqlite3_errstr(bindStatus));
    }
  }
}

namespace {

  struct SQLiteStatementFinalizer {
    void operator()(sqlite3_stmt* statement) const noexcept {
      if (statement != nullptr) {
        sqlite3_finalize(statement);
      }
    }
  };

  using SQLiteStatement = std::unique_ptr<sqlite3_stmt, SQLiteStatementFinalizer>;

  SQLiteStatement prepareStatement(sqlite3* db, const std::string& query, const std::optional<SQLiteQueryParams>& params) {
    sqlite3_stmt* rawStatement = nullptr;
    const char* tail = nullptr;
    int statementStatus = sqlite3_prepare_v2(db, query.c_str(), -1, &rawStatement, &tail);
    SQLiteStatement statement(rawStatement);

    if (statementStatus != SQLITE_OK) {
      throw SQLiteException::SqlExecution(sqlite3_errmsg(db));
    }

    // sqlite3_prepare_v2 reports SQLITE_OK with a null statement when the query holds no SQL,
    // such as an empty string or nothing but comments.
    if (!statement) {
      throw SQLiteException::SqlExecution("Query does not contain any SQL statement");
    }

    // Only the first statement would run, so reject the query instead of silently skipping the rest.
    if (hasTrailingStatement(db, tail)) {
      throw SQLiteException::SqlExecution("Query contains more than one SQL statement");
    }

    if (params) {
      bindStatement(statement.get(), *params);
    }

    return statement;
  }

  // Borrows the connection's cached statement for a query, or prepares one, and returns it
  // reset to the cache when the scope ends. Requires the connection's mutex.
  class CachedStatement final {
  public:
    CachedStatement(SQLiteConnection& connection, const std::string& query)
        : _connection(connection), _query(query), _cacheable(SQLiteStatementCache::isCacheable(query)) {
      if (_cacheable) {
        _statement = connection.statementCache.take(query, _checkout);
      }
      if (_statement == nullptr) {
        _statement = prepareStatement(connection.database, query, std::nullopt).release();
      }
    }

    ~CachedStatement() {
      if (!_cacheable || _connection.database == nullptr) {
        sqlite3_finalize(_statement);
        return;
      }
      sqlite3_reset(_statement);
      sqlite3_clear_bindings(_statement);
      _connection.statementCache.put(_query, _statement, _checkout);
    }

    CachedStatement(const CachedStatement&) = delete;
    CachedStatement& operator=(const CachedStatement&) = delete;

    sqlite3_stmt* get() const {
      return _statement;
    }

  private:
    SQLiteConnection& _connection;
    const std::string& _query;
    const bool _cacheable;
    SQLiteStatementCache::Checkout _checkout;
    sqlite3_stmt* _statement = nullptr;
  };

  template <typename OnRow>
  void consumeStatement(sqlite3* db, sqlite3_stmt* statement, OnRow&& onRow) {
    while (true) {
      int result = sqlite3_step(statement);

      if (result == SQLITE_ROW) {
        onRow(statement);
        continue;
      }

      if (result == SQLITE_DONE) {
        return;
      }

      throw SQLiteException::SqlExecution(sqlite3_errmsg(db));
    }
  }

  // Rows per batch handed to a row batch handler. Each batch costs a hand-off to the JS thread,
  // and a smaller final batch shortens the conversion left after the statement completes.
  constexpr size_t kRowBatchSize = 256;

  std::vector<std::string> readResultColumnNames(sqlite3* db, sqlite3_stmt* statement) {
    const int columnCount = sqlite3_column_count(statement);
    std::vector<std::string> names;
    names.reserve(columnCount);
    for (int index = 0; index < columnCount; index++) {
      const char* name = sqlite3_column_name(statement, index);
      if (name == nullptr) {
        throw SQLiteException::SqlExecution(sqlite3_errmsg(db));
      }
      names.emplace_back(name);
    }
    return names;
  }

  std::optional<SQLiteQueryTableMetadata> getQueryMetadata(sqlite3_stmt* statement, const std::vector<std::string>& columnNames) {
    std::optional<SQLiteQueryTableMetadata> metadata = std::nullopt;
    for (int i = 0; i < static_cast<int>(columnNames.size()); i++) {
      const std::string& columnName = columnNames[i];
      ColumnType columnDeclaredType = mapSQLiteTypeToColumnType(sqlite3_column_decltype(statement, i));
      auto columnMeta = QueryColumnMetadata(columnName, std::move(columnDeclaredType), i);

      if (!metadata) {
        metadata = std::make_optional<SQLiteQueryTableMetadata>();
      }
      metadata->insert({columnName, std::move(columnMeta)});
    }

    return metadata;
  }

  NativeQueryResult executeStatement(sqlite3* db, sqlite3_stmt* statement, SQLiteExecutionMode mode,
                                     const SQLiteRowBatchHandler& onRows = nullptr) {
    std::optional<SQLiteQueryResultBuilder> rows;
    size_t rowBatchCount = 0;
    consumeStatement(db, statement, [&](sqlite3_stmt* currentStatement) {
      if (!rows) {
        // sqlite3_step() may reprepare a statement after a schema change.
        rows.emplace(readResultColumnNames(db, currentStatement), mode);
      }
      rows->appendRow(currentStatement);
      if (onRows && rows->size() == kRowBatchSize) {
        onRows(rows->takeRows());
        rowBatchCount++;
      }
    });
    if (!rows) {
      rows.emplace(readResultColumnNames(db, statement), mode);
    }

    const auto& columnNames = rows->columnNames();
    auto metadata = getQueryMetadata(statement, columnNames);

    return NativeQueryResult(sqlite3_changes(db), static_cast<double>(sqlite3_last_insert_rowid(db)), rows->takeRows(/*isFinalBatch=*/true),
                             rowBatchCount == 0 ? std::nullopt : std::optional<double>(rowBatchCount * kRowBatchSize), std::move(metadata),
                             static_cast<double>(rowBatchCount));
  }

  NativeLazyQueryResult executeStatementLazy(sqlite3* db, sqlite3_stmt* statement) {
    std::optional<std::vector<std::string>> columnNames;
    std::vector<SQLiteQueryResultRow> rows;
    consumeStatement(db, statement, [&](sqlite3_stmt* currentStatement) {
      if (!columnNames)
        columnNames = readResultColumnNames(db, currentStatement);
      SQLiteQueryResultRow row;
      row.reserve(columnNames->size());
      for (size_t index = 0; index < columnNames->size(); index++) {
        row.push_back(readSQLiteResultColumn(currentStatement, static_cast<int>(index)));
      }
      rows.push_back(std::move(row));
    });
    if (!columnNames)
      columnNames = readResultColumnNames(db, statement);
    auto metadata = getQueryMetadata(statement, *columnNames);
    return NativeLazyQueryResult(sqlite3_changes(db), static_cast<double>(sqlite3_last_insert_rowid(db)),
                                 std::make_shared<SQLiteLazyQueryRows>(std::move(*columnNames), std::move(rows)), std::move(metadata));
  }

  NativeRawQueryResult executeStatementRaw(sqlite3* db, sqlite3_stmt* statement) {
    std::optional<std::vector<std::string>> columnNames;
    std::vector<SQLiteQueryResultRow> rows;
    consumeStatement(db, statement, [&](sqlite3_stmt* currentStatement) {
      if (!columnNames) {
        columnNames = readResultColumnNames(db, currentStatement);
      }
      SQLiteQueryResultRow row;
      row.reserve(columnNames->size());
      for (size_t index = 0; index < columnNames->size(); index++) {
        row.push_back(readSQLiteResultColumn(currentStatement, static_cast<int>(index)));
      }
      rows.push_back(std::move(row));
    });
    if (!columnNames) {
      columnNames = readResultColumnNames(db, statement);
    }
    return NativeRawQueryResult(sqlite3_changes(db), static_cast<double>(sqlite3_last_insert_rowid(db)), std::move(*columnNames),
                                std::move(rows));
  }

  // Runs a query on the connection's cached statement for it, bound to params.
  template <typename Execute>
  auto executeCached(const SQLiteConnectionPtr& connection, const std::string& query, const std::optional<SQLiteQueryParams>& params,
                     bool requireTransaction, Execute&& execute) {
    std::lock_guard lock(connection->mutex);
    sqlite3* db = connection->database;
    if (db == nullptr) {
      throw SQLiteException::DatabaseNotOpen(connection->name);
    }

    if (requireTransaction) {
      connection->requireActiveTransaction();
    }
    CachedStatement statement(*connection, query);
    if (params) {
      bindStatement(statement.get(), *params);
    }
    SQLiteChangeScope changes(*connection);
    return execute(db, statement.get());
  }

} // namespace

NativeQueryResult sqliteExecute(const SQLiteConnectionPtr& connection, const std::string& query,
                                const std::optional<SQLiteQueryParams>& params, SQLiteExecutionMode mode,
                                const SQLiteRowBatchHandler& onRows, bool requireTransaction) {
  return executeCached(connection, query, params, requireTransaction,
                       [&](sqlite3* db, sqlite3_stmt* statement) { return executeStatement(db, statement, mode, onRows); });
}

NativeLazyQueryResult sqliteExecuteLazy(const SQLiteConnectionPtr& connection, const std::string& query,
                                        const std::optional<SQLiteQueryParams>& params, bool requireTransaction) {
  return executeCached(connection, query, params, requireTransaction, executeStatementLazy);
}

NativeRawQueryResult sqliteExecuteRaw(const SQLiteConnectionPtr& connection, const std::string& query,
                                      const std::optional<SQLiteQueryParams>& params, bool requireTransaction) {
  return executeCached(connection, query, params, requireTransaction, executeStatementRaw);
}

SQLiteOperationResult sqliteExecuteCommand(const SQLiteConnectionPtr& connection, const std::string& query,
                                           const std::optional<SQLiteQueryParams>& params) {
  std::lock_guard lock(connection->mutex);
  sqlite3* db = connection->database;
  if (db == nullptr) {
    throw SQLiteException::DatabaseNotOpen(connection->name);
  }

  auto statement = prepareStatement(db, query, params);
  bool isReadOnly = sqlite3_stmt_readonly(statement.get()) != 0;

  SQLiteChangeScope changes(*connection);
  consumeStatement(db, statement.get(), [](sqlite3_stmt*) {});

  return {.rowsAffected = isReadOnly ? 0 : sqlite3_changes(db)};
}

SQLiteOperationResult sqliteExecuteCommandGroup(const SQLiteConnectionPtr& connection, const std::string& query,
                                                const std::vector<SQLiteQueryParams>& parameterSets) {
  if (parameterSets.empty()) {
    return {.rowsAffected = 0, .commands = 0};
  }

  std::lock_guard lock(connection->mutex);
  sqlite3* db = connection->database;
  if (db == nullptr) {
    throw SQLiteException::DatabaseNotOpen(connection->name);
  }

  SQLiteChangeScope changes(*connection);
  const auto [rowsAffected, commands] = executeStatementGroup(
      db, query, parameterSets, [](sqlite3* database, const std::string& sql) { return prepareStatement(database, sql, std::nullopt); },
      [](sqlite3_stmt* statement, const SQLiteQueryParams& params) { bindStatement(statement, params); },
      [](sqlite3* database, sqlite3_stmt* statement) { consumeStatement(database, statement, [](sqlite3_stmt*) {}); },
      [](sqlite3* database) { throw SQLiteException::SqlExecution(sqlite3_errmsg(database)); });
  return {.rowsAffected = rowsAffected, .commands = commands};
}

struct SQLitePreparedStatement::State {
  State(SQLiteConnectionPtr connection, SQLiteStatement statement) : connection(std::move(connection)), statement(std::move(statement)) {}

  SQLiteConnectionPtr connection;
  SQLiteStatement statement;
  mutable std::mutex mutex;
};

SQLitePreparedStatement::SQLitePreparedStatement(std::shared_ptr<State> state) : _state(std::move(state)) {}

SQLitePreparedStatement::~SQLitePreparedStatement() {
  finalize();
}

template <typename Execute>
auto SQLitePreparedStatement::executeBound(const std::optional<SQLiteQueryParams>& params, Execute&& execute) {
  std::lock_guard lock(_state->mutex);
  std::lock_guard connectionLock(_state->connection->mutex);

  if (!_state->statement) {
    throw SQLiteException("Prepared statement has been finalized");
  }

  sqlite3* database = _state->connection->database;
  if (database == nullptr) {
    throw SQLiteException("Prepared statement belongs to a closed database connection");
  }

  int resetStatus = sqlite3_reset(_state->statement.get());
  if (resetStatus != SQLITE_OK) {
    throw SQLiteException::SqlExecution(sqlite3_errmsg(database));
  }

  int clearBindingsStatus = sqlite3_clear_bindings(_state->statement.get());
  if (clearBindingsStatus != SQLITE_OK) {
    throw SQLiteException::SqlExecution(sqlite3_errmsg(database));
  }

  if (params) {
    bindStatement(_state->statement.get(), *params);
  }

  SQLiteChangeScope changes(*_state->connection);
  try {
    return execute(database, _state->statement.get());
  } catch (...) {
    sqlite3_reset(_state->statement.get());
    throw;
  }
}

NativeQueryResult SQLitePreparedStatement::execute(const std::optional<SQLiteQueryParams>& params, SQLiteExecutionMode mode) {
  return executeBound(params, [mode](sqlite3* database, sqlite3_stmt* statement) { return executeStatement(database, statement, mode); });
}

NativeLazyQueryResult SQLitePreparedStatement::executeLazy(const std::optional<SQLiteQueryParams>& params) {
  return executeBound(params, executeStatementLazy);
}

NativeRawQueryResult SQLitePreparedStatement::executeRaw(const std::optional<SQLiteQueryParams>& params) {
  return executeBound(params, executeStatementRaw);
}

const SQLiteConnectionPtr& SQLitePreparedStatement::connection() const noexcept {
  return _state->connection;
}

void SQLitePreparedStatement::finalize() {
  std::lock_guard lock(_state->mutex);
  std::lock_guard connectionLock(_state->connection->mutex);
  _state->statement.reset();
}

bool SQLitePreparedStatement::isFinalized() const {
  std::lock_guard lock(_state->mutex);
  return !_state->statement;
}

size_t SQLitePreparedStatement::getExternalMemorySize() const noexcept {
  return sizeof(*this) + sizeof(State);
}

std::shared_ptr<SQLitePreparedStatement> sqlitePrepare(const SQLiteConnectionPtr& connection, const std::string& query) {
  std::lock_guard lock(connection->mutex);
  if (connection->database == nullptr) {
    throw SQLiteException::DatabaseNotOpen(connection->name);
  }

  auto statement = prepareStatement(connection->database, query, std::nullopt);
  auto state = std::make_shared<SQLitePreparedStatement::State>(connection, std::move(statement));
  return std::shared_ptr<SQLitePreparedStatement>(new SQLitePreparedStatement(std::move(state)));
}

} // namespace margelo::nitro::nitrosqlite
