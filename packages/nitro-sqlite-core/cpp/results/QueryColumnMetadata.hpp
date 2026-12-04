#pragma once

#include "ColumnType.hpp"
#include <NitroModules/NitroDefines.hpp>
#include <stdexcept>
#include <string>
#include <unordered_map>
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

/** Converts metadata emitted by lazy results using the shared column declaration. */
template <>
struct JSIConverter<nitrosqlite::QueryColumnMetadata> final {
  static jsi::Value toJSI(jsi::Runtime& runtime, const nitrosqlite::QueryColumnMetadata& column) {
    jsi::Object result(runtime);
    result.setProperty(runtime, "name", JSIConverter<std::string>::toJSI(runtime, column.name));
    result.setProperty(runtime, "type", JSIConverter<nitrosqlite::ColumnType>::toJSI(runtime, column.type));
    result.setProperty(runtime, "index", column.index);
    return result;
  }

  static nitrosqlite::QueryColumnMetadata fromJSI(jsi::Runtime&, const jsi::Value&) {
    throw std::logic_error("SQLite column metadata cannot be passed from JavaScript");
  }

  static bool canConvert(jsi::Runtime&, const jsi::Value&) {
    return false;
  }
};

/** Converts column aliases to own data properties without invoking inherited setters. */
template <>
struct JSIConverter<std::unordered_map<std::string, nitrosqlite::QueryColumnMetadata>> final {
  using Metadata = std::unordered_map<std::string, nitrosqlite::QueryColumnMetadata>;

  static jsi::Value toJSI(jsi::Runtime& runtime, const Metadata& metadata) {
    const auto prototype = jsi::Object(runtime).getPrototype(runtime);
    auto result = jsi::Object::create(runtime, jsi::Value::null());
    for (const auto& [name, column] : metadata) {
      result.setProperty(runtime, jsi::PropNameID::forUtf8(runtime, name),
                         JSIConverter<nitrosqlite::QueryColumnMetadata>::toJSI(runtime, column));
    }
    result.setPrototype(runtime, prototype);
    return result;
  }

  static Metadata fromJSI(jsi::Runtime&, const jsi::Value&) {
    throw std::logic_error("SQLite column metadata cannot be passed from JavaScript");
  }

  static bool canConvert(jsi::Runtime&, const jsi::Value&) {
    return false;
  }
};

} // namespace margelo::nitro
