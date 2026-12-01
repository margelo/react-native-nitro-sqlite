#include <NitroModules/JSIHelpers.hpp>
#include <NitroModules/PropNameIDCache.hpp>
#include <NitroModules/detail/RuntimeData.hpp>
#include <RNNitroSQLite/QueryColumnMetadata.hpp>
#include <string>

namespace margelo::nitro {

using rnnitrosqlite::ColumnType;
using rnnitrosqlite::QueryColumnMetadata;

QueryColumnMetadata JSIConverter<QueryColumnMetadata>::fromJSI(jsi::Runtime& runtime, const jsi::Value& arg) {
  jsi::Object obj = arg.asObject(runtime);
  return QueryColumnMetadata(JSIConverter<std::string>::fromJSI(runtime, obj.getProperty(runtime, PropNameIDCache::get(runtime, "name"))),
                             JSIConverter<ColumnType>::fromJSI(runtime, obj.getProperty(runtime, PropNameIDCache::get(runtime, "type"))),
                             JSIConverter<double>::fromJSI(runtime, obj.getProperty(runtime, PropNameIDCache::get(runtime, "index"))));
}

jsi::Value JSIConverter<QueryColumnMetadata>::toJSI(jsi::Runtime& runtime, const QueryColumnMetadata& arg) {
  struct Keys {
    jsi::PropNameID name;
    jsi::PropNameID type;
    jsi::PropNameID index;
  };
  static constexpr jsi::UUID uuid{0x1de34477, 0x2965, 0x44c4, 0x858f, 0x61b27d81970eULL};
  // PropNameIDs belong to the runtime that created them.
  const auto& keys = detail::RuntimeData::getOrCreate(runtime, uuid, [&] {
    return Keys{
        jsi::PropNameID::forAscii(runtime, "name"),
        jsi::PropNameID::forAscii(runtime, "type"),
        jsi::PropNameID::forAscii(runtime, "index"),
    };
  });
  jsi::Object obj(runtime);
  obj.setProperty(runtime, keys.name, JSIConverter<std::string>::toJSI(runtime, arg.name));
  obj.setProperty(runtime, keys.type, JSIConverter<ColumnType>::toJSI(runtime, arg.type));
  obj.setProperty(runtime, keys.index, JSIConverter<double>::toJSI(runtime, arg.index));
  return obj;
}

bool JSIConverter<QueryColumnMetadata>::canConvert(jsi::Runtime& runtime, const jsi::Value& value) {
  if (!value.isObject()) {
    return false;
  }
  jsi::Object obj = value.getObject(runtime);
  if (!nitro::isPlainObject(runtime, obj)) {
    return false;
  }
  if (!JSIConverter<std::string>::canConvert(runtime, obj.getProperty(runtime, PropNameIDCache::get(runtime, "name"))))
    return false;
  if (!JSIConverter<ColumnType>::canConvert(runtime, obj.getProperty(runtime, PropNameIDCache::get(runtime, "type"))))
    return false;
  if (!JSIConverter<double>::canConvert(runtime, obj.getProperty(runtime, PropNameIDCache::get(runtime, "index"))))
    return false;
  return true;
}

} // namespace margelo::nitro
