#pragma once

#include "SQLiteTypes.hpp"
#include <NitroModules/JSIConverter.hpp>
#include <NitroModules/JSIHelpers.hpp>

namespace margelo::nitro {

/** Convert named SQLite bindings using their original JavaScript property names.
 * SQLite names can contain Unicode, so they cannot use Nitro's ASCII property-name cache.
 */
template <>
struct JSIConverter<nitrosqlite::SQLiteNamedQueryParams> final {
  static nitrosqlite::SQLiteNamedQueryParams fromJSI(jsi::Runtime& runtime, const jsi::Value& value) {
    auto object = value.asObject(runtime);
    auto names = object.getPropertyNames(runtime);
    const size_t count = names.size(runtime);
    nitrosqlite::SQLiteNamedQueryParams bindings;
    bindings.reserve(count);
    for (size_t index = 0; index < count; index++) {
      auto name = names.getValueAtIndex(runtime, index).asString(runtime);
      bindings.emplace(name.utf8(runtime), JSIConverter<nitrosqlite::SQLiteValue>::fromJSI(runtime, object.getProperty(runtime, name)));
    }
    return bindings;
  }

  static jsi::Value toJSI(jsi::Runtime& runtime, const nitrosqlite::SQLiteNamedQueryParams& bindings) {
    jsi::Object object(runtime);
    for (const auto& [name, value] : bindings) {
      object.setProperty(runtime, jsi::String::createFromUtf8(runtime, name),
                         JSIConverter<nitrosqlite::SQLiteValue>::toJSI(runtime, value));
    }
    return object;
  }

  static bool canConvert(jsi::Runtime& runtime, const jsi::Value& value) {
    if (!value.isObject())
      return false;
    auto object = value.getObject(runtime);
    if (!isPlainObject(runtime, object))
      return false;
    auto names = object.getPropertyNames(runtime);
    const size_t count = names.size(runtime);
    for (size_t index = 0; index < count; index++) {
      auto name = names.getValueAtIndex(runtime, index).asString(runtime);
      if (!JSIConverter<nitrosqlite::SQLiteValue>::canConvert(runtime, object.getProperty(runtime, name)))
        return false;
    }
    return true;
  }
};

} // namespace margelo::nitro
