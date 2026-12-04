#pragma once

#include "SQLiteTypes.hpp"
#include <NitroModules/AnyJSON.hpp>
#include <NitroModules/JSIConverter.hpp>
#include <algorithm>
#include <cstdint>
#include <functional>
#include <jsi/jsi.h>
#include <memory>
#include <optional>
#include <stdexcept>
#include <utility>
#include <vector>

struct sqlite3_stmt;

namespace margelo::nitro::nitrosqlite {

/** Copy a SQLite column value before its statement advances. */
SQLiteValue readSQLiteResultColumn(sqlite3_stmt* statement, int columnIndex);

using SQLiteQueryResultRow = std::vector<SQLiteValue>;

struct SQLiteQueryResultPatch {
  size_t rowIndex;
  std::string columnName;
  SQLiteValue value;
};

struct SQLiteJSONQueryResults {
  AnyJSON json{"[]"};
  std::vector<SQLiteQueryResultPatch> patches;
};

struct SQLiteNativeQueryResults {
  std::vector<std::string> columnNames;
  std::vector<SQLiteQueryResultRow> rows;
};

enum class SQLiteResultCell : uint8_t { Null, Number, Text, Blob };

struct SQLiteCompactResultBlock {
  std::vector<SQLiteResultCell> cells;
  std::vector<double> numbers;
  std::vector<std::string> strings;
  std::vector<ArrayBuffer> blobs;
};

struct SQLiteCompactQueryResults {
  std::vector<std::string> columnNames;
  std::vector<SQLiteCompactResultBlock> blocks;
  size_t rowCount;
};

using SQLiteQueryResultData = std::variant<SQLiteNativeQueryResults, SQLiteJSONQueryResults, SQLiteCompactQueryResults>;

struct SQLiteQueryResults {
  SQLiteQueryResults();
  explicit SQLiteQueryResults(SQLiteQueryResultData result);

  std::shared_ptr<const SQLiteQueryResultData> data;
};

/** Selects storage based on the thread that executes a named-row query. */
enum class SQLiteExecutionMode { Synchronous, Asynchronous };

/** Collects SQLite rows in native storage. Larger synchronous results use compact blocks;
 * asynchronous batches can encode larger results as JSON on the worker.
 */
class SQLiteQueryResultBuilder final {
public:
  /** Capture the statement's column names after SQLite has performed any automatic reprepare. */
  SQLiteQueryResultBuilder(std::vector<std::string> columnNames, SQLiteExecutionMode mode);
  /** Copy the current row before SQLite advances the statement or releases its column buffers. */
  void appendRow(sqlite3_stmt* statement);
  /** Number of rows in the batch that has not yet been handed to JavaScript. */
  size_t size() const {
    return _rowCount;
  }
  /** Column names used by this result and its metadata. */
  const std::vector<std::string>& columnNames() const {
    return _columnNames;
  }
  /** Finish this batch. The last batch can take ownership of the column names. */
  SQLiteQueryResults takeRows(bool isFinalBatch = false);

private:
  bool startJSON();
  void appendNativeRow(sqlite3_stmt* statement);
  void appendCompactRow(sqlite3_stmt* statement);
  void appendJSONRow(sqlite3_stmt* statement);
  void appendBufferedValue(size_t rowIndex, size_t columnIndex, SQLiteValue value);
  void appendPatch(size_t rowIndex, size_t columnIndex, SQLiteValue value);

  std::vector<std::string> _columnNames;
  SQLiteExecutionMode _mode;
  // Quoted column names followed by ':', built when the first batch switches to JSON.
  std::vector<std::string> _keys;
  bool _hasMalformedColumnName = false;
  std::vector<SQLiteQueryResultRow> _nativeRows;
  std::vector<SQLiteCompactResultBlock> _compactBlocks;
  std::optional<SQLiteJSONQueryResults> _json;
  size_t _jsonCapacity = 0;
  size_t _rowCount = 0;
};

/** Receives leading result rows in batches while the statement still runs. */
using SQLiteRowBatchHandler = std::function<void(SQLiteQueryResults)>;

inline std::vector<jsi::PropNameID> makeQueryColumnNames(jsi::Runtime& runtime, const std::vector<std::string>& columnNames) {
  std::vector<jsi::PropNameID> names;
  names.reserve(columnNames.size());
  for (const auto& name : columnNames) {
    names.emplace_back(jsi::PropNameID::forUtf8(runtime, reinterpret_cast<const uint8_t*>(name.data()), name.size()));
  }
  return names;
}

inline jsi::Object convertQueryRow(jsi::Runtime& runtime, const std::vector<jsi::PropNameID>& names, const SQLiteQueryResultRow& row) {
  jsi::Object probe(runtime);
  const bool hasInheritedName = std::any_of(names.begin(), names.end(), [&](const auto& name) { return probe.hasProperty(runtime, name); });
  const auto prototype = hasInheritedName ? probe.getPrototype(runtime) : jsi::Value::undefined();
  auto object = hasInheritedName ? jsi::Object::create(runtime, jsi::Value::null()) : std::move(probe);
  for (size_t columnIndex = 0; columnIndex < names.size(); columnIndex++) {
    // Repeated aliases overwrite earlier values, as the former row map did.
    object.setProperty(runtime, names[columnIndex], JSIConverter<SQLiteValue>::toJSI(runtime, row[columnIndex]));
  }
  if (hasInheritedName)
    object.setPrototype(runtime, prototype);
  return object;
}

} // namespace margelo::nitro::nitrosqlite

namespace margelo::nitro {

template <>
struct JSIConverter<nitrosqlite::SQLiteQueryResults> final {
  static jsi::Value toJSI(jsi::Runtime& runtime, const nitrosqlite::SQLiteQueryResults& results);

  // Query results only travel from native code to JavaScript.
  static nitrosqlite::SQLiteQueryResults fromJSI(jsi::Runtime&, const jsi::Value&) {
    throw std::logic_error("SQLite query results cannot be passed from JavaScript");
  }

  static bool canConvert(jsi::Runtime&, const jsi::Value&) {
    return false;
  }
};

} // namespace margelo::nitro
