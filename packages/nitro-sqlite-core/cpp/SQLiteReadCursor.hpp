#pragma once

#include "SQLiteDatabaseConnections.hpp"
#include <memory>

namespace margelo::nitro::nitrosqlite {

/** Owns one read-only statement and its private connection. Call readPage and close serially. */
class SQLiteReadCursor final {
public:
  /** Prepare and bind one read query without stepping it. Supports page sizes from 1 to 4096. */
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

private:
  const size_t _pageSize;
  SQLiteConnectionPtr _connection;
  std::unique_ptr<sqlite3_stmt, decltype(&sqlite3_finalize)> _statement{nullptr, sqlite3_finalize};
};

} // namespace margelo::nitro::nitrosqlite
