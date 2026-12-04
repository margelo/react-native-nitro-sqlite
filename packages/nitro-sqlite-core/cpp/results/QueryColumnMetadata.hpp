#pragma once

#include "ColumnType.hpp"
#include <NitroModules/NitroDefines.hpp>
#include <string>
#include <utility>

namespace margelo::nitro::nitrosqlite {

/**
 * Name, declared type, and zero-based position of a result column.
 */
struct QueryColumnMetadata final {
  std::string name SWIFT_PRIVATE;
  ColumnType type SWIFT_PRIVATE;
  double index SWIFT_PRIVATE;

  explicit QueryColumnMetadata(std::string name, ColumnType type, double index) : name(std::move(name)), type(type), index(index) {}

  friend bool operator==(const QueryColumnMetadata& lhs, const QueryColumnMetadata& rhs) = default;
};

} // namespace margelo::nitro::nitrosqlite

namespace margelo::nitro {

/** Converts the shared column metadata used by cursor pages. */
template <>
struct JSIConverter<nitrosqlite::QueryColumnMetadata> final {
  static nitrosqlite::QueryColumnMetadata fromJSI(jsi::Runtime& runtime, const jsi::Value& value) {
    auto object = value.asObject(runtime);
    return nitrosqlite::QueryColumnMetadata(JSIConverter<std::string>::fromJSI(runtime, object.getProperty(runtime, "name")),
                                            JSIConverter<nitrosqlite::ColumnType>::fromJSI(runtime, object.getProperty(runtime, "type")),
                                            JSIConverter<double>::fromJSI(runtime, object.getProperty(runtime, "index")));
  }

  static jsi::Value toJSI(jsi::Runtime& runtime, const nitrosqlite::QueryColumnMetadata& column) {
    jsi::Object object(runtime);
    object.setProperty(runtime, "name", JSIConverter<std::string>::toJSI(runtime, column.name));
    object.setProperty(runtime, "type", JSIConverter<nitrosqlite::ColumnType>::toJSI(runtime, column.type));
    object.setProperty(runtime, "index", JSIConverter<double>::toJSI(runtime, column.index));
    return object;
  }

  static bool canConvert(jsi::Runtime& runtime, const jsi::Value& value) {
    if (!value.isObject()) {
      return false;
    }
    auto object = value.asObject(runtime);
    return JSIConverter<std::string>::canConvert(runtime, object.getProperty(runtime, "name")) &&
           JSIConverter<nitrosqlite::ColumnType>::canConvert(runtime, object.getProperty(runtime, "type")) &&
           JSIConverter<double>::canConvert(runtime, object.getProperty(runtime, "index"));
  }
};

} // namespace margelo::nitro
