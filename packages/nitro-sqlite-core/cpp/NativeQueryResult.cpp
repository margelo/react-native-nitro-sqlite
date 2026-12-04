#include "results/NativeQueryResult.hpp"
#include <NitroModules/detail/RuntimeData.hpp>
#include <optional>
#include <string>
#include <unordered_map>

namespace margelo::nitro {

using nitrosqlite::ColumnType;
using nitrosqlite::NativeQueryResult;
using nitrosqlite::SQLiteQueryResults;
using nitrosqlite::SQLiteQueryTableMetadata;

namespace {

  // Arbitrary aliases could otherwise grow the cache for the runtime's lifetime.
  constexpr size_t kMaxCachedColumnNames = 256;

  // Property names of a result and its column metadata.
  struct ResultKeys {
    jsi::PropNameID rowsAffected;
    jsi::PropNameID insertId;
    jsi::PropNameID results;
    jsi::PropNameID batchedRowCount;
    jsi::PropNameID metadata;
    jsi::PropNameID rowBatchCount;
    jsi::PropNameID name;
    jsi::PropNameID type;
    jsi::PropNameID index;
    std::unordered_map<std::string, jsi::PropNameID> columnNames;
  };

  jsi::Value metadataToJSI(jsi::Runtime& runtime, ResultKeys& keys, const std::optional<SQLiteQueryTableMetadata>& metadata);

} // namespace

jsi::Value JSIConverter<NativeQueryResult>::toJSI(jsi::Runtime& runtime, const NativeQueryResult& arg) {
  static constexpr jsi::UUID uuid{0x4bdd28b8, 0x7d74, 0x44cc, 0xa39e, 0x20db7a5cf78aULL};
  // One runtime data lookup per result. PropNameIDs belong to the runtime that created them.
  auto& keys = detail::RuntimeData::getOrCreate(runtime, uuid, [&] {
    return ResultKeys{
        jsi::PropNameID::forAscii(runtime, "rowsAffected"), jsi::PropNameID::forAscii(runtime, "insertId"),
        jsi::PropNameID::forAscii(runtime, "results"),      jsi::PropNameID::forAscii(runtime, "batchedRowCount"),
        jsi::PropNameID::forAscii(runtime, "metadata"),     jsi::PropNameID::forAscii(runtime, "rowBatchCount"),
        jsi::PropNameID::forAscii(runtime, "name"),         jsi::PropNameID::forAscii(runtime, "type"),
        jsi::PropNameID::forAscii(runtime, "index"),        {},
    };
  });
  jsi::Object obj(runtime);
  obj.setProperty(runtime, keys.rowsAffected, JSIConverter<double>::toJSI(runtime, arg.rowsAffected));
  obj.setProperty(runtime, keys.insertId, JSIConverter<std::optional<double>>::toJSI(runtime, arg.insertId));
  obj.setProperty(runtime, keys.results, JSIConverter<SQLiteQueryResults>::toJSI(runtime, arg.results));
  obj.setProperty(runtime, keys.batchedRowCount, JSIConverter<std::optional<double>>::toJSI(runtime, arg.batchedRowCount));
  obj.setProperty(runtime, keys.metadata, metadataToJSI(runtime, keys, arg.metadata));
  obj.setProperty(runtime, keys.rowBatchCount, JSIConverter<std::optional<double>>::toJSI(runtime, arg.rowBatchCount));
  return obj;
}

namespace {

  const jsi::PropNameID& getColumnName(jsi::Runtime& runtime, ResultKeys& keys, const std::string& name);

  jsi::Value metadataToJSI(jsi::Runtime& runtime, ResultKeys& keys, const std::optional<SQLiteQueryTableMetadata>& metadata) {
    if (!metadata) {
      return jsi::Value::undefined();
    }
    const auto prototype = jsi::Object(runtime).getPrototype(runtime);
    // Column aliases must become own data properties, including inherited setter names.
    auto obj = jsi::Object::create(runtime, jsi::Value::null());
    for (const auto& [columnName, column] : *metadata) {
      jsi::Object columnObj(runtime);
      columnObj.setProperty(runtime, keys.name, JSIConverter<std::string>::toJSI(runtime, column.name));
      columnObj.setProperty(runtime, keys.type, JSIConverter<ColumnType>::toJSI(runtime, column.type));
      columnObj.setProperty(runtime, keys.index, JSIConverter<double>::toJSI(runtime, column.index));
      obj.setProperty(runtime, getColumnName(runtime, keys, columnName), std::move(columnObj));
    }
    obj.setPrototype(runtime, prototype);
    return obj;
  }

  const jsi::PropNameID& getColumnName(jsi::Runtime& runtime, ResultKeys& keys, const std::string& name) {
    if (const auto cached = keys.columnNames.find(name); cached != keys.columnNames.end()) {
      return cached->second;
    }
    if (keys.columnNames.size() >= kMaxCachedColumnNames) {
      keys.columnNames.clear();
    }
    return keys.columnNames.emplace(name, jsi::PropNameID::forUtf8(runtime, name)).first->second;
  }

} // namespace

} // namespace margelo::nitro
