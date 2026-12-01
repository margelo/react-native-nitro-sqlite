#pragma once

#include "SQLiteQueryResults.hpp"
#include <NitroModules/JSIConverter.hpp>
#include <NitroModules/NitroDefines.hpp>
#include <optional>
#include <stdexcept>
#include <utility>

namespace margelo::nitro::rnnitrosqlite {

/**
 * Native SQL result sent to JavaScript. Keep its fields in sync with NativeQueryResult.ts.
 */
struct NativeQueryResult final {
  double rowsAffected SWIFT_PRIVATE;
  std::optional<double> insertId SWIFT_PRIVATE;
  SQLiteQueryResults results SWIFT_PRIVATE;
  std::optional<double> batchedRowCount SWIFT_PRIVATE;
  std::optional<SQLiteQueryTableMetadata> metadata SWIFT_PRIVATE;
  std::optional<double> rowBatchCount SWIFT_PRIVATE;

  explicit NativeQueryResult(double rowsAffected, std::optional<double> insertId, SQLiteQueryResults results,
                             std::optional<double> batchedRowCount, std::optional<SQLiteQueryTableMetadata> metadata,
                             std::optional<double> rowBatchCount)
      : rowsAffected(rowsAffected), insertId(std::move(insertId)), results(results), batchedRowCount(std::move(batchedRowCount)),
        metadata(std::move(metadata)), rowBatchCount(std::move(rowBatchCount)) {}
};

} // namespace margelo::nitro::rnnitrosqlite

namespace margelo::nitro {

// C++ NativeQueryResult <> JS NativeQueryResult (object)
template <>
struct JSIConverter<rnnitrosqlite::NativeQueryResult> final {
  static jsi::Value toJSI(jsi::Runtime& runtime, const rnnitrosqlite::NativeQueryResult& arg);

  // Query results only travel from native code to JavaScript.
  static rnnitrosqlite::NativeQueryResult fromJSI(jsi::Runtime&, const jsi::Value&) {
    throw std::logic_error("SQLite query results cannot be passed from JavaScript");
  }

  static bool canConvert(jsi::Runtime&, const jsi::Value&) {
    return false;
  }
};

} // namespace margelo::nitro
