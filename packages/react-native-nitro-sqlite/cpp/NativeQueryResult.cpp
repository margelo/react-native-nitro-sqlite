#include <NitroModules/JSIHelpers.hpp>
#include <NitroModules/PropNameIDCache.hpp>
#include <NitroModules/detail/RuntimeData.hpp>
#include <RNNitroSQLite/NativeQueryResult.hpp>
#include <optional>

namespace margelo::nitro {

using rnnitrosqlite::NativeQueryResult;
using rnnitrosqlite::SQLiteQueryResults;
using rnnitrosqlite::SQLiteQueryTableMetadata;

NativeQueryResult JSIConverter<NativeQueryResult>::fromJSI(jsi::Runtime& runtime, const jsi::Value& arg) {
  jsi::Object obj = arg.asObject(runtime);
  return NativeQueryResult(
      JSIConverter<double>::fromJSI(runtime, obj.getProperty(runtime, PropNameIDCache::get(runtime, "rowsAffected"))),
      JSIConverter<std::optional<double>>::fromJSI(runtime, obj.getProperty(runtime, PropNameIDCache::get(runtime, "insertId"))),
      JSIConverter<SQLiteQueryResults>::fromJSI(runtime, obj.getProperty(runtime, PropNameIDCache::get(runtime, "results"))),
      JSIConverter<std::optional<double>>::fromJSI(runtime, obj.getProperty(runtime, PropNameIDCache::get(runtime, "batchedRowCount"))),
      JSIConverter<std::optional<SQLiteQueryTableMetadata>>::fromJSI(runtime,
                                                                     obj.getProperty(runtime, PropNameIDCache::get(runtime, "metadata"))),
      JSIConverter<std::optional<double>>::fromJSI(runtime, obj.getProperty(runtime, PropNameIDCache::get(runtime, "rowBatchCount"))));
}

jsi::Value JSIConverter<NativeQueryResult>::toJSI(jsi::Runtime& runtime, const NativeQueryResult& arg) {
  struct Keys {
    jsi::PropNameID rowsAffected;
    jsi::PropNameID insertId;
    jsi::PropNameID results;
    jsi::PropNameID batchedRowCount;
    jsi::PropNameID metadata;
    jsi::PropNameID rowBatchCount;
  };
  static constexpr jsi::UUID uuid{0x4bdd28b8, 0x7d74, 0x44cc, 0xa39e, 0x20db7a5cf78aULL};
  // PropNameIDs belong to the runtime that created them.
  const auto& keys = detail::RuntimeData::getOrCreate(runtime, uuid, [&] {
    return Keys{
        jsi::PropNameID::forAscii(runtime, "rowsAffected"), jsi::PropNameID::forAscii(runtime, "insertId"),
        jsi::PropNameID::forAscii(runtime, "results"),      jsi::PropNameID::forAscii(runtime, "batchedRowCount"),
        jsi::PropNameID::forAscii(runtime, "metadata"),     jsi::PropNameID::forAscii(runtime, "rowBatchCount"),
    };
  });
  jsi::Object obj(runtime);
  obj.setProperty(runtime, keys.rowsAffected, JSIConverter<double>::toJSI(runtime, arg.rowsAffected));
  obj.setProperty(runtime, keys.insertId, JSIConverter<std::optional<double>>::toJSI(runtime, arg.insertId));
  obj.setProperty(runtime, keys.results, JSIConverter<SQLiteQueryResults>::toJSI(runtime, arg.results));
  obj.setProperty(runtime, keys.batchedRowCount, JSIConverter<std::optional<double>>::toJSI(runtime, arg.batchedRowCount));
  obj.setProperty(runtime, keys.metadata, JSIConverter<std::optional<SQLiteQueryTableMetadata>>::toJSI(runtime, arg.metadata));
  obj.setProperty(runtime, keys.rowBatchCount, JSIConverter<std::optional<double>>::toJSI(runtime, arg.rowBatchCount));
  return obj;
}

bool JSIConverter<NativeQueryResult>::canConvert(jsi::Runtime& runtime, const jsi::Value& value) {
  if (!value.isObject()) {
    return false;
  }
  jsi::Object obj = value.getObject(runtime);
  if (!nitro::isPlainObject(runtime, obj)) {
    return false;
  }
  if (!JSIConverter<double>::canConvert(runtime, obj.getProperty(runtime, PropNameIDCache::get(runtime, "rowsAffected"))))
    return false;
  if (!JSIConverter<std::optional<double>>::canConvert(runtime, obj.getProperty(runtime, PropNameIDCache::get(runtime, "insertId"))))
    return false;
  if (!JSIConverter<SQLiteQueryResults>::canConvert(runtime, obj.getProperty(runtime, PropNameIDCache::get(runtime, "results"))))
    return false;
  if (!JSIConverter<std::optional<double>>::canConvert(runtime, obj.getProperty(runtime, PropNameIDCache::get(runtime, "batchedRowCount"))))
    return false;
  if (!JSIConverter<std::optional<SQLiteQueryTableMetadata>>::canConvert(
          runtime, obj.getProperty(runtime, PropNameIDCache::get(runtime, "metadata"))))
    return false;
  if (!JSIConverter<std::optional<double>>::canConvert(runtime, obj.getProperty(runtime, PropNameIDCache::get(runtime, "rowBatchCount"))))
    return false;
  return true;
}

} // namespace margelo::nitro
