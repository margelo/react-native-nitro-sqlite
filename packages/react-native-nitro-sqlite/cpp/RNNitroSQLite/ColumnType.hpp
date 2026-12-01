#pragma once

#include <NitroModules/JSIConverter.hpp>
#include <NitroModules/NitroDefines.hpp>
#include <NitroModules/NumberUtils.hpp>

namespace margelo::nitro::rnnitrosqlite {

/**
 * SQLite declared column types. The numeric values match the TypeScript ColumnType enum.
 */
enum class ColumnType {
  BOOLEAN SWIFT_NAME(boolean) = 0,
  NUMBER SWIFT_NAME(number) = 1,
  INT64 SWIFT_NAME(int64) = 2,
  TEXT SWIFT_NAME(text) = 3,
  ARRAY_BUFFER SWIFT_NAME(arrayBuffer) = 4,
  NULL_VALUE SWIFT_NAME(nullValue) = 5,
} CLOSED_ENUM;

} // namespace margelo::nitro::rnnitrosqlite

namespace margelo::nitro {

// C++ ColumnType <> JS ColumnType (enum)
template <>
struct JSIConverter<margelo::nitro::rnnitrosqlite::ColumnType> final {
  static inline margelo::nitro::rnnitrosqlite::ColumnType fromJSI(jsi::Runtime& runtime, const jsi::Value& arg) {
    int integer = doubleToInt(arg.asNumber());
    switch (integer) {
      case 0:
        return margelo::nitro::rnnitrosqlite::ColumnType::BOOLEAN;
      case 1:
        return margelo::nitro::rnnitrosqlite::ColumnType::NUMBER;
      case 2:
        return margelo::nitro::rnnitrosqlite::ColumnType::INT64;
      case 3:
        return margelo::nitro::rnnitrosqlite::ColumnType::TEXT;
      case 4:
        return margelo::nitro::rnnitrosqlite::ColumnType::ARRAY_BUFFER;
      case 5:
        return margelo::nitro::rnnitrosqlite::ColumnType::NULL_VALUE;
      default:
        [[unlikely]] throw std::invalid_argument("Cannot convert " + arg.toString(runtime).utf8(runtime) +
                                                 " to enum ColumnType - invalid value!");
    }
  }
  static inline jsi::Value toJSI(jsi::Runtime& runtime, margelo::nitro::rnnitrosqlite::ColumnType arg) {
    int enumValue = static_cast<int>(arg);
    return JSIConverter<int>::toJSI(runtime, enumValue);
  }
  static inline bool canConvert(jsi::Runtime&, const jsi::Value& value) {
    if (!value.isNumber()) {
      return false;
    }
    auto integer = tryDoubleToInt(value.getNumber());
    if (!integer.has_value()) {
      return false;
    }
    switch (*integer) {
      case 0:
        return true;
      case 1:
        return true;
      case 2:
        return true;
      case 3:
        return true;
      case 4:
        return true;
      case 5:
        return true;
      default:
        return false;
    }
  }
};

} // namespace margelo::nitro
