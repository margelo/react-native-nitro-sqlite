#pragma once

#include "NitroSQLiteTypes.hpp"
#include <NitroModules/JSIConverter.hpp>
#include <functional>
#include <jsi/jsi.h>
#include <memory>
#include <stdexcept>
#include <utility>
#include <vector>
#ifdef NITRO_SQLITE_RNW
#include <cstring>
#endif

namespace margelo::nitro::rnnitrosqlite {

using SQLiteQueryResultRow = std::vector<SQLiteValue>;

struct SQLiteQueryResultData {
  std::vector<std::string> columnNames;
  std::vector<SQLiteQueryResultRow> rows;
};

// Rows read by native code and converted to JavaScript objects on the JS thread.
// The shared storage keeps copies of a query result cheap.
struct SQLiteQueryResults {
  SQLiteQueryResults() : data(std::make_shared<const SQLiteQueryResultData>()) {}
  SQLiteQueryResults(std::vector<std::string> columnNames, std::vector<SQLiteQueryResultRow> rows)
      : data(std::make_shared<const SQLiteQueryResultData>(std::move(columnNames), std::move(rows))) {}

  std::shared_ptr<const SQLiteQueryResultData> data;
};

// Rows converted to JavaScript arrays of column values, which keep repeated column names apart.
struct SQLiteRawQueryResults {
  SQLiteRawQueryResults() : data(std::make_shared<const SQLiteQueryResultData>()) {}
  explicit SQLiteRawQueryResults(SQLiteQueryResults results) : data(std::move(results.data)) {}

  std::shared_ptr<const SQLiteQueryResultData> data;
};

/** Receives leading result rows in batches while the statement still runs. */
using SQLiteRowBatchHandler = std::function<void(SQLiteQueryResults)>;

inline jsi::Value sqliteValueToJSI(jsi::Runtime& runtime, const SQLiteValue& value) {
#ifdef NITRO_SQLITE_RNW
  // RNW's WinRT JsiAbiRuntime can access JS ArrayBuffers, but aborts when native code creates one.
  if (value) {
    if (const auto* blob = std::get_if<std::shared_ptr<ArrayBuffer>>(&*value)) {
      const auto size = (*blob)->size();
      auto result = runtime.global().getPropertyAsFunction(runtime, "ArrayBuffer").callAsConstructor(runtime, static_cast<double>(size));
      auto object = result.asObject(runtime);
      if (!object.isArrayBuffer(runtime)) {
        throw jsi::JSError(runtime, "Expected an ArrayBuffer for the SQLite BLOB");
      }
      auto buffer = std::move(object).getArrayBuffer(runtime);
      if (buffer.size(runtime) != size) {
        throw jsi::JSError(runtime, "ArrayBuffer length does not match the SQLite BLOB");
      }
      if (size > 0) {
        std::memcpy(buffer.data(runtime), (*blob)->data(), size);
      }
      return result;
    }
  }
#endif
  return JSIConverter<SQLiteValue>::toJSI(runtime, value);
}

} // namespace margelo::nitro::rnnitrosqlite

namespace margelo::nitro {

template <>
struct JSIConverter<rnnitrosqlite::SQLiteQueryResults> final {
  static jsi::Value toJSI(jsi::Runtime& runtime, const rnnitrosqlite::SQLiteQueryResults& results) {
    const auto& data = *results.data;
    std::vector<jsi::PropNameID> names;
    names.reserve(data.columnNames.size());
    for (const auto& name : data.columnNames) {
      names.emplace_back(jsi::PropNameID::forUtf8(runtime, reinterpret_cast<const uint8_t*>(name.data()), name.size()));
    }

    jsi::Array array(runtime, data.rows.size());
    for (size_t rowIndex = 0; rowIndex < data.rows.size(); rowIndex++) {
      jsi::Object object(runtime);
      const auto& row = data.rows[rowIndex];
      for (size_t columnIndex = 0; columnIndex < names.size(); columnIndex++) {
        // Repeated aliases overwrite earlier values, as the former row map did.
        object.setProperty(runtime, names[columnIndex], rnnitrosqlite::sqliteValueToJSI(runtime, row[columnIndex]));
      }
      array.setValueAtIndex(runtime, rowIndex, std::move(object));
    }
    return array;
  }

  // Query results only travel from native code to JavaScript.
  static rnnitrosqlite::SQLiteQueryResults fromJSI(jsi::Runtime&, const jsi::Value&) {
    throw std::logic_error("SQLite query results cannot be passed from JavaScript");
  }

  static bool canConvert(jsi::Runtime&, const jsi::Value&) {
    return false;
  }
};

template <>
struct JSIConverter<rnnitrosqlite::SQLiteRawQueryResults> final {
  static jsi::Value toJSI(jsi::Runtime& runtime, const rnnitrosqlite::SQLiteRawQueryResults& results) {
    const auto& data = *results.data;
    jsi::Array array(runtime, data.rows.size());
    for (size_t rowIndex = 0; rowIndex < data.rows.size(); rowIndex++) {
      const auto& row = data.rows[rowIndex];
      jsi::Array values(runtime, row.size());
      for (size_t columnIndex = 0; columnIndex < row.size(); columnIndex++) {
        values.setValueAtIndex(runtime, columnIndex, rnnitrosqlite::sqliteValueToJSI(runtime, row[columnIndex]));
      }
      array.setValueAtIndex(runtime, rowIndex, std::move(values));
    }
    return array;
  }

  // Query results only travel from native code to JavaScript.
  static rnnitrosqlite::SQLiteRawQueryResults fromJSI(jsi::Runtime&, const jsi::Value&) {
    throw std::logic_error("SQLite query results cannot be passed from JavaScript");
  }

  static bool canConvert(jsi::Runtime&, const jsi::Value&) {
    return false;
  }
};

} // namespace margelo::nitro
