#pragma once

#include "ColumnType.hpp"
#include <NitroModules/NitroDefines.hpp>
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
