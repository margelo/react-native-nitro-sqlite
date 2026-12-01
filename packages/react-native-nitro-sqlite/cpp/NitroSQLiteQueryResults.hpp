#pragma once

#include "NitroSQLiteTypes.hpp"
#include <NitroModules/JSIConverter.hpp>
#include <algorithm>
#include <functional>
#include <jsi/jsi.h>
#include <memory>
#include <optional>
#include <stdexcept>
#include <utility>
#include <vector>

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

} // namespace margelo::nitro::rnnitrosqlite

namespace margelo::nitro {

template <>
struct JSIConverter<rnnitrosqlite::SQLiteQueryResults> final {
  static jsi::Value toJSI(jsi::Runtime& runtime, const rnnitrosqlite::SQLiteQueryResults& results) {
    const auto& data = *results.data;
    if (data.rows.empty()) {
      return jsi::Array(runtime, 0);
    }

    std::vector<jsi::PropNameID> names;
    names.reserve(data.columnNames.size());
    for (const auto& name : data.columnNames) {
      names.emplace_back(jsi::PropNameID::forUtf8(runtime, reinterpret_cast<const uint8_t*>(name.data()), name.size()));
    }

    jsi::Object probe(runtime);
    const bool hasInheritedName =
        std::any_of(names.begin(), names.end(), [&](const jsi::PropNameID& name) { return probe.hasProperty(runtime, name); });

    struct RowPrototypeFunctions {
      jsi::Function create;
      jsi::Function setPrototypeOf;
      jsi::Value prototype;
    };
    std::optional<RowPrototypeFunctions> rowPrototype;
    if (hasInheritedName) {
      // Older JSI versions lack native prototype helpers.
      const auto object = runtime.global().getPropertyAsObject(runtime, "Object");
      rowPrototype.emplace(RowPrototypeFunctions{
          object.getPropertyAsFunction(runtime, "create"),
          object.getPropertyAsFunction(runtime, "setPrototypeOf"),
          object.getPropertyAsFunction(runtime, "getPrototypeOf").call(runtime, probe),
      });
    }

    jsi::Array array(runtime, data.rows.size());
    for (size_t rowIndex = 0; rowIndex < data.rows.size(); rowIndex++) {
      // Assigning a column such as "__proto__" on an ordinary object could invoke an inherited setter.
      auto object = rowPrototype ? rowPrototype->create.call(runtime, jsi::Value::null()).getObject(runtime) : jsi::Object(runtime);
      const auto& row = data.rows[rowIndex];
      for (size_t columnIndex = 0; columnIndex < names.size(); columnIndex++) {
        // Repeated aliases overwrite earlier values, as the former row map did.
        object.setProperty(runtime, names[columnIndex], JSIConverter<rnnitrosqlite::SQLiteValue>::toJSI(runtime, row[columnIndex]));
      }
      if (rowPrototype) {
        rowPrototype->setPrototypeOf.call(runtime, object, rowPrototype->prototype);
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
        values.setValueAtIndex(runtime, columnIndex, JSIConverter<rnnitrosqlite::SQLiteValue>::toJSI(runtime, row[columnIndex]));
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
