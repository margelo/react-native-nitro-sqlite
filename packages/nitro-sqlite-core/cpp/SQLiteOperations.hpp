#pragma once

#include "SQLiteDatabaseConnections.hpp"
#include <NitroSQLite/NitroSQLiteCursorPage.hpp>
#include "results/NativeQueryResult.hpp"
#include "sqlite/sqlite3.h"
#include <NitroSQLite/NativeRawQueryResult.hpp>
#include <functional>
#include <memory>
#include <mutex>
#include <queue>
#include <string>

namespace margelo::nitro::nitrosqlite {

class SQLiteReadCursor;

/** Open the default connection by database name. Read-only mode requires an existing file. */
void sqliteOpenDb(DatabaseConnections& connections, const std::string& dbName, const std::string& docPath, bool readOnly,
                  const std::optional<std::string>& encryptionKey);

/** Open a separate native handle and return its opaque connection ID. */
std::string sqliteOpenConnection(DatabaseConnections& connections, const std::string& dbName, const std::string& docPath, bool readOnly,
                                 const std::optional<std::string>& encryptionKey);

/** Prepared SQL statement bound to one native connection. */
class SQLitePreparedStatement {
public:
  ~SQLitePreparedStatement();

  /** Reset and execute with new bindings. The execution mode selects storage for large results.
   * Throws after finalization or connection closure.
   */
  NativeQueryResult execute(const std::optional<SQLiteQueryParams>& params, SQLiteExecutionMode mode);
  /** Reset and execute with new bindings, returning rows as arrays of column values. */
  NativeRawQueryResult executeRaw(const std::optional<SQLiteQueryParams>& params);
  /** Release the native statement. Repeated calls are safe. */
  void finalize();
  /** Check whether the native statement has been released. */
  bool isFinalized() const;
  /** The connection this statement was prepared on. */
  const SQLiteConnectionPtr& connection() const noexcept;
  /** Report this object's native memory size to the Nitro runtime. */
  size_t getExternalMemorySize() const noexcept;

private:
  struct State;

  explicit SQLitePreparedStatement(std::shared_ptr<State> state);

  template <typename Execute>
  auto executeBound(const std::optional<SQLiteQueryParams>& params, Execute&& execute);

  std::shared_ptr<State> _state;

  friend std::shared_ptr<SQLitePreparedStatement> sqlitePrepare(const SQLiteConnectionPtr& connection, const std::string& query);
};

/** Delete a database, optionally closing its independent connection first. */
void sqliteRemoveDb(DatabaseConnections& connections, const std::string& dbName, const std::string& docPath,
                    const std::optional<std::string>& connectionId = std::nullopt,
                    const std::optional<std::string>& otherDocPath = std::nullopt);

void sqliteAttachDb(const SQLiteConnectionPtr& connection, const std::string& docPath, const std::string& databaseToAttach,
                    const std::string& alias);

void sqliteDetachDb(const SQLiteConnectionPtr& connection, const std::string& alias);

/** Execute one statement. With @p onRows, full batches of rows go to it as they are read and the
 * returned result holds only the rows after the last batch. Its rowBatchCount reports how many
 * batches were sent; JavaScript delivery may still be pending when this function returns.
 * @param mode Select storage for large results based on the thread executing the query.
 * @param requireTransaction Check that SQLite is not in autocommit mode under the execution lock.
 */
NativeQueryResult sqliteExecute(const SQLiteConnectionPtr& connection, const std::string& query,
                                const std::optional<SQLiteQueryParams>& params, SQLiteExecutionMode mode,
                                const SQLiteRowBatchHandler& onRows = nullptr, bool requireTransaction = false);

/** Execute one statement, returning rows as arrays of column values.
 * @param requireTransaction Reject under the execution lock if SQLite has ended the transaction.
 */
NativeRawQueryResult sqliteExecuteRaw(const SQLiteConnectionPtr& connection, const std::string& query,
                                      const std::optional<SQLiteQueryParams>& params, bool requireTransaction = false);

SQLiteOperationResult sqliteExecuteCommand(const SQLiteConnectionPtr& connection, const std::string& query,
                                           const std::optional<SQLiteQueryParams>& params = std::nullopt);

/** Execute one SQL statement for each parameter set, preparing it once. */
SQLiteOperationResult sqliteExecuteCommandGroup(const SQLiteConnectionPtr& connection, const std::string& query,
                                                const std::vector<SQLiteQueryParams>& parameterSets);

/** Prepare one SQL statement on an open default or independent connection. */
std::shared_ptr<SQLitePreparedStatement> sqlitePrepare(const SQLiteConnectionPtr& connection, const std::string& query);

/** Open a private reader on the source's main database file and bind one read-only query. */
std::shared_ptr<SQLiteReadCursor> sqliteOpenCursor(const SQLiteConnectionPtr& source, const std::string& query, double pageSize,
                                                   const std::optional<SQLiteQueryParams>& params,
                                                   const std::optional<std::string>& encryptionKey);

/** Step the next page and copy the rows and their metadata into a result for JavaScript. */
NitroSQLiteCursorPage sqliteReadCursorPage(SQLiteReadCursor& cursor);

} // namespace margelo::nitro::nitrosqlite
