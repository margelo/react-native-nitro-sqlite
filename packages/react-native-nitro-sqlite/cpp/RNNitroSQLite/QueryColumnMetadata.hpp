#pragma once

#include <NitroModules/JSIConverter.hpp>
#include <NitroModules/NitroDefines.hpp>
#include <RNNitroSQLite/ColumnType.hpp>
#include <string>
#include <utility>

namespace margelo::nitro::rnnitrosqlite {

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

} // namespace margelo::nitro::rnnitrosqlite

namespace margelo::nitro {

// C++ QueryColumnMetadata <> JS QueryColumnMetadata (object)
template <>
struct JSIConverter<margelo::nitro::rnnitrosqlite::QueryColumnMetadata> final {
  static margelo::nitro::rnnitrosqlite::QueryColumnMetadata fromJSI(jsi::Runtime& runtime, const jsi::Value& arg);
  static jsi::Value toJSI(jsi::Runtime& runtime, const margelo::nitro::rnnitrosqlite::QueryColumnMetadata& arg);
  static bool canConvert(jsi::Runtime& runtime, const jsi::Value& value);
};

} // namespace margelo::nitro
