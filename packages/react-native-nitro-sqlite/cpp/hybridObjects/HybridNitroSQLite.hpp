#pragma once

#include "../NitroSQLiteDatabaseConnections.hpp"
#include "../NitroSQLiteTypes.hpp"
#include "HybridNitroSQLitePreparedStatementSpec.hpp"
#include "HybridNitroSQLiteSpec.hpp"

namespace margelo::nitro::rnnitrosqlite {

/** Native database operations exposed to JavaScript through the Nitro hybrid object.
 * Owns its default and independent connections and closes them on destruction.
 * Queued operations and prepared statements retain their original connection and
 * fail after that connection closes. Other NitroSQLite roots remain usable.
 */
class HybridNitroSQLite : public HybridNitroSQLiteSpec {
public:
#ifdef __ANDROID__
  HybridNitroSQLite();
#else
  HybridNitroSQLite() : HybridObject(TAG) {}
#endif

public:
  static std::string docPath;
  // Directory databases were stored in by previous app versions, when the platform layer has
  // relocated docPath (e.g. iOS with RNNitroSQLite_DatabaseLocation set to "ApplicationSupport").
  // When non-empty, databases found there are resolved as they are opened, attached, or dropped.
  static std::string migrationDocPath;

private:
#ifdef __ANDROID__
  void loadHybridMethods() override;
  /** Android's app-private files directory. Its presence tells a JS update the native root has initialized the paths. */
  std::string getDatabaseDirectory() {
    return docPath;
  }
#endif

  DatabaseConnections _connections;
  // Set and read on the JavaScript thread; queries copy the pointer for their worker.
  std::shared_ptr<const std::function<void(double, SQLiteQueryResults)>> _rowBatchHandler;

public:
  // Methods
  /** Open the default connection, requiring an existing file in read-only mode. */
  void open(const std::string& dbName, const std::optional<std::string>& location, std::optional<bool> readOnly,
            const std::optional<std::string>& encryptionKey) override;

  /** Open a separate native handle and return an opaque ID for later calls. */
  std::string openConnection(const std::string& dbName, const std::optional<std::string>& location, std::optional<bool> readOnly,
                             const std::optional<std::string>& encryptionKey) override;

  /** Close the named native database handle. */
  void close(const std::string& dbName) override;

  /** Check whether a connection name or ID still identifies an open handle. */
  bool isConnectionOpen(const std::string& connectionId) override;

  /** Delete a database, closing the specified connection when it is open. */
  void drop(const std::string& dbName, const std::optional<std::string>& location, const std::optional<std::string>& connectionId) override;

  /** Attach a database file to an open database.
   * @param mainDbName Name of the open main database.
   * @param dbNameToAttach File name of the database to attach.
   * @param alias SQL schema name for the attached database.
   * @param location Optional directory relative to the platform database root.
   */
  void attach(const std::string& mainDbName, const std::string& dbNameToAttach, const std::string& alias,
              const std::optional<std::string>& location) override;

  /** Detach the database identified by @p alias from @p mainDbName. */
  void detach(const std::string& mainDbName, const std::string& alias) override;

  /** Execute one SQL statement on the calling thread.
   * @param dbName Name of an open database.
   * @param query SQL statement with optional positional placeholders.
   * @param params Optional values bound to the placeholders.
   * @return Native rows, affected row count, insert ID, and metadata.
   */
  NitroSQLiteQueryResult execute(const std::string& dbName, const std::string& query,
                                 const std::optional<SQLiteQueryParams>& params) override;

  /** Execute one SQL statement on a background thread. Leading row batches go to @p onRows, or else to
   * the handler from setRowBatchHandler, tagged with @p rowBatchId.
   * @return A promise of the native query result.
   */
  std::shared_ptr<Promise<NitroSQLiteQueryResult>> executeAsync(const std::string& dbName, const std::string& query,
                                                                const std::optional<SQLiteQueryParams>& params,
                                                                const std::optional<SQLiteRowBatchHandler>& onRows,
                                                                std::optional<double> rowBatchId) override;

  /** Set the handler that receives row batches for executeAsync calls made with a row batch ID. */
  void setRowBatchHandler(const std::function<void(double, SQLiteQueryResults)>& handler) override;

  /** Send the committed row changes of connection @p dbName to @p handler, or stop with std::nullopt. */
  void setChangeHandler(const std::string& dbName,
                        const std::optional<std::function<void(const std::vector<DatabaseChange>&)>>& handler) override;

  /** Execute one SQL statement on the calling thread, returning rows as arrays of column values. */
  NitroSQLiteRawQueryResult executeRaw(const std::string& dbName, const std::string& query,
                                       const std::optional<SQLiteQueryParams>& params) override;

  /** Execute one SQL statement on a background thread, returning rows as arrays of column values. */
  std::shared_ptr<Promise<NitroSQLiteRawQueryResult>> executeRawAsync(const std::string& dbName, const std::string& query,
                                                                      const std::optional<SQLiteQueryParams>& params) override;

  /** Prepare one SQL statement for repeated execution on an open connection. */
  std::shared_ptr<HybridNitroSQLitePreparedStatementSpec> prepare(const std::string& dbName, const std::string& query) override;

  /** Run a nonempty batch in one exclusive transaction on the calling thread.
   * A failed command rolls back the batch.
   * @return Total affected row count.
   */
  BatchQueryResult executeBatch(const std::string& dbName, const std::vector<BatchQueryCommand>& commands) override;
  /** Run a nonempty batch in one exclusive transaction on a background thread.
   * @return A promise of the total affected row count.
   */
  std::shared_ptr<Promise<BatchQueryResult>> executeBatchAsync(const std::string& dbName,
                                                               const std::vector<BatchQueryCommand>& commands) override;

  /** Import a SQL file in one exclusive transaction on the calling thread.
   * Each nonempty line is interpreted as one statement.
   * @param location Path to the SQL file.
   * @return Number of executed commands and affected rows.
   */
  FileLoadResult loadFile(const std::string& dbName, const std::string& location) override;
  /** Import a SQL file on a background thread.
   * @param location Path to the SQL file.
   * @return A promise of the command and affected row counts.
   */
  std::shared_ptr<Promise<FileLoadResult>> loadFileAsync(const std::string& dbName, const std::string& location) override;
};

inline std::string HybridNitroSQLite::docPath = "";
inline std::string HybridNitroSQLite::migrationDocPath = "";

} // namespace margelo::nitro::rnnitrosqlite
