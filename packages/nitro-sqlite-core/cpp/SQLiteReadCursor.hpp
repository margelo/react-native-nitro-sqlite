#pragma once

#include "SQLiteDatabaseConnections.hpp"
#include <atomic>
#include <memory>

namespace margelo::nitro::nitrosqlite {

/** Owns one read-only statement and its private connection. Call readPage and close serially.
 * Only the source's main file is visible, without its temp tables, attachments, or connection settings.
 * A partial read holds a snapshot. In rollback-journal mode this can make source writes fail with SQLITE_BUSY.
 * WAL permits concurrent commits but the reader can prevent checkpoint truncation. Close partial reads promptly.
 */
class SQLiteReadCursor final {
public:
  /** Prepare and bind one read query without stepping it. Supports page sizes from 1 to 4096.
   * Supply the current SEE key for an encrypted file. Keys and rekey operations are not inherited from the source.
   * SQLite prepare and step failures retain their result code. The reader has no busy timeout.
   */
  SQLiteReadCursor(const SQLiteConnectionPtr& source, const std::string& query, double pageSize,
                   const std::optional<std::string>& encryptionKey, const std::function<void(sqlite3_stmt*)>& bind = {});
  ~SQLiteReadCursor();

  SQLiteReadCursor(const SQLiteReadCursor&) = delete;
  SQLiteReadCursor& operator=(const SQLiteReadCursor&) = delete;

  /** Access the reader's worker. Obtain this before scheduling any cursor operations. */
  [[nodiscard]] const SQLiteConnectionPtr& connection() const;
  /** Visit up to one page of rows. The callback also receives SQLITE_DONE before finalization.
   * Return true on exhaustion. The first step establishes the snapshot. Errors close the reader.
   */
  bool readPage(const std::function<void(sqlite3_stmt*, int)>& visit);
  /** Finalize the statement and close the connection. Safe to call again after cleanup. */
  void close() noexcept;
  /** Approximate native bytes sampled after preparation and each page. Safe to read from the GC thread.
   * Includes the reader's SQLite cache, schema, and statements. Returned pages belong to their promises, not the cursor.
   */
  [[nodiscard]] size_t getExternalMemorySize() const noexcept;

private:
  void updateExternalMemorySize() noexcept;

  std::atomic<size_t> _externalMemorySize{sizeof(SQLiteReadCursor)};
  const size_t _pageSize;
  SQLiteConnectionPtr _connection;
  std::unique_ptr<sqlite3_stmt, decltype(&sqlite3_finalize)> _statement{nullptr, sqlite3_finalize};
};

} // namespace margelo::nitro::nitrosqlite
