#pragma once

#include "SQLiteQueryResults.hpp"
#include <NitroModules/HybridObject.hpp>

namespace margelo::nitro::nitrosqlite {

/** Owns the positional rows of a completed query until JavaScript accesses them. */
class SQLiteLazyQueryRows final : public HybridObject {
public:
  SQLiteLazyQueryRows(std::vector<std::string> columnNames, std::vector<SQLiteQueryResultRow> rows);

  /** Transfer access to the rows to the JavaScript runtime that issued the query. */
  jsi::Object toRows(jsi::Runtime& runtime);

private:
  size_t getExternalMemorySize() noexcept override;
  jsi::Value item(jsi::Runtime& runtime, const jsi::Object& owner, const jsi::Value* args, size_t count);
  jsi::Array toArray(jsi::Runtime& runtime, const jsi::Object& owner);
  jsi::Value materialize(jsi::Runtime& runtime, const jsi::Object& owner, const jsi::Object& cache, size_t index,
                         const std::vector<jsi::PropNameID>* names = nullptr);

  SQLiteNativeQueryResults _data;
  const size_t _rowCount;
  size_t _remainingRows;
  size_t _retainedBytes;
};

} // namespace margelo::nitro::nitrosqlite

namespace margelo::nitro {

template <>
struct JSIConverter<std::shared_ptr<nitrosqlite::SQLiteLazyQueryRows>> final {
  using Rows = std::shared_ptr<nitrosqlite::SQLiteLazyQueryRows>;

  static jsi::Value toJSI(jsi::Runtime& runtime, const Rows& rows) {
    return rows->toRows(runtime);
  }

  static Rows fromJSI(jsi::Runtime&, const jsi::Value&) {
    throw std::logic_error("SQLite lazy query rows cannot be passed from JavaScript");
  }

  static bool canConvert(jsi::Runtime&, const jsi::Value&) {
    return false;
  }
};

} // namespace margelo::nitro
