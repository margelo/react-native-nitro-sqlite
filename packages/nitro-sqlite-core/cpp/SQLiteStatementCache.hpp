#pragma once

#include "sqlite/sqlite3.h"
#include <cctype>
#include <list>
#include <optional>
#include <string>
#include <string_view>
#include <unordered_map>
#include <utility>

namespace margelo::nitro::nitrosqlite {

/** Least recently used prepared statements of one connection, keyed by SQL text.
 * Callers hold the connection's mutex. Only statements available for reuse count toward capacity.
 */
class SQLiteStatementCache final {
  struct Entry;
  using Entries = std::list<Entry>;

public:
  static constexpr size_t kCapacity = 32;

  /** Keeps a cache hit's list position until the caller returns the statement or clears the cache. */
  class Checkout final {
  public:
    Checkout() = default;
    Checkout(const Checkout&) = delete;
    Checkout& operator=(const Checkout&) = delete;

  private:
    friend class SQLiteStatementCache;
    std::optional<Entries::iterator> _entry;
  };

  SQLiteStatementCache() = default;
  ~SQLiteStatementCache() {
    clear();
  }

  SQLiteStatementCache(const SQLiteStatementCache&) = delete;
  SQLiteStatementCache& operator=(const SQLiteStatementCache&) = delete;

  /** Whether reusing a statement for @p sql is equivalent to preparing it again.
   * Only queries and data changes qualify. Statements such as PRAGMA, ATTACH, or BEGIN can apply
   * their effect while SQLite prepares them, so they are always prepared anew.
   */
  static bool isCacheable(std::string_view sql) {
    const std::string_view keyword = firstKeyword(sql);
    for (const std::string_view cacheable : {"SELECT", "INSERT", "UPDATE", "DELETE", "REPLACE", "WITH", "VALUES"}) {
      if (equalsIgnoringCase(keyword, cacheable)) {
        return true;
      }
    }
    return false;
  }

  /** Borrow the idle statement for @p sql, or return nullptr on a miss.
   * Keep @p checkout alive until the statement is returned with put() or the cache is cleared.
   */
  sqlite3_stmt* take(const std::string& sql, Checkout& checkout, bool* authorizedForRead = nullptr) {
    const auto found = _index.find(sql);
    if (found == _index.end() || found->second->checkout != nullptr) {
      return nullptr;
    }
    const auto entry = found->second;
    if (authorizedForRead != nullptr) {
      *authorizedForRead = entry->authorizedForRead;
    }
    checkout._entry = entry;
    entry->checkout = &checkout;
    _checkedOut.splice(_checkedOut.begin(), _entries, entry);
    return std::exchange(entry->statement, nullptr);
  }

  /** Return a reset statement with cleared bindings, reusing its entry on a cache hit.
   * The first statement returned for @p sql wins if executions overlap.
   */
  void put(const std::string& sql, sqlite3_stmt* statement, Checkout& checkout, bool authorizedForRead = false) {
    auto position = checkout._entry;
    if (!position) {
      if (const auto found = _index.find(sql); found != _index.end()) {
        if (found->second->checkout == nullptr) {
          sqlite3_finalize(statement);
          return;
        }
        position = found->second;
      }
    }
    if (_entries.size() == kCapacity) {
      sqlite3_finalize(_entries.back().statement);
      _index.erase(_entries.back().sql);
      _entries.pop_back();
    }
    if (position) {
      auto& entry = **position;
      entry.checkout->_entry.reset();
      entry.checkout = nullptr;
      entry.statement = statement;
      entry.authorizedForRead = authorizedForRead;
      _entries.splice(_entries.begin(), _checkedOut, *position);
      return;
    }
    _entries.emplace_front(Entry{sql, statement, nullptr, authorizedForRead});
    _index.emplace(_entries.front().sql, _entries.begin());
  }

  /** Finalize idle statements and invalidate checkouts before the connection closes.
   * The callers that hold checked-out statements still own their finalization.
   */
  void clear() noexcept {
    for (const auto& entry : _entries) {
      sqlite3_finalize(entry.statement);
    }
    for (const auto& entry : _checkedOut) {
      entry.checkout->_entry.reset();
    }
    _index.clear();
    _entries.clear();
    _checkedOut.clear();
  }

private:
  struct Entry {
    std::string sql;
    sqlite3_stmt* statement;
    Checkout* checkout;
    bool authorizedForRead;
  };

  // Skips whitespace and SQL comments, then returns the leading run of letters.
  static std::string_view firstKeyword(std::string_view sql) {
    size_t position = 0;
    while (position < sql.size()) {
      if (std::isspace(static_cast<unsigned char>(sql[position]))) {
        position++;
      } else if (sql.substr(position, 2) == "--") {
        const size_t lineEnd = sql.find('\n', position);
        position = lineEnd == std::string_view::npos ? sql.size() : lineEnd + 1;
      } else if (sql.substr(position, 2) == "/*") {
        const size_t commentEnd = sql.find("*/", position + 2);
        position = commentEnd == std::string_view::npos ? sql.size() : commentEnd + 2;
      } else {
        break;
      }
    }
    size_t end = position;
    while (end < sql.size() && std::isalpha(static_cast<unsigned char>(sql[end]))) {
      end++;
    }
    return sql.substr(position, end - position);
  }

  static bool equalsIgnoringCase(std::string_view value, std::string_view upperCase) {
    if (value.size() != upperCase.size()) {
      return false;
    }
    for (size_t i = 0; i < value.size(); i++) {
      if (std::toupper(static_cast<unsigned char>(value[i])) != upperCase[i]) {
        return false;
      }
    }
    return true;
  }

  Entries _entries;
  Entries _checkedOut;
  std::unordered_map<std::string_view, Entries::iterator> _index;
};

} // namespace margelo::nitro::nitrosqlite
