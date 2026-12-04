#pragma once

#include "results/ColumnType.hpp"
#include "results/QueryColumnMetadata.hpp"
#include <NitroModules/ArrayBuffer.hpp>
#include <NitroModules/Null.hpp>
#include <optional>
#include <string>
#include <unordered_map>
#include <variant>
#include <vector>

namespace margelo::nitro::nitrosqlite {

using SQLiteValue = std::optional<std::variant<bool, ArrayBuffer, NullType, double, std::string>>;
/** Positional bindings, ordered by SQLite parameter index. */
using SQLiteQueryParams = std::vector<SQLiteValue>;
/** Exact SQLite parameter names, including their prefix. */
using SQLiteNamedQueryParams = std::unordered_map<std::string, SQLiteValue>;
/** One set of positional or named bindings for a statement. */
using SQLiteQueryBindings = std::variant<SQLiteQueryParams, SQLiteNamedQueryParams>;
using SQLiteQueryTableMetadata = std::unordered_map<std::string, QueryColumnMetadata>;

struct SQLiteOperationResult {
  int rowsAffected;
  int commands = 0;
};

// constexpr function that maps SQLiteColumnType to string literals
inline ColumnType mapSQLiteTypeToColumnType(const char* type) {
  if (type == NULL) {
    return ColumnType::NULL_VALUE;
  } else if (strcmp(type, "BOOLEAN") == 0) {
    return ColumnType::BOOLEAN;
  } else if (strcmp(type, "FLOAT") == 0) {
    return ColumnType::NUMBER;
  } else if (strcmp(type, "INTEGER") == 0) {
    return ColumnType::INT64;
  } else if (strcmp(type, "TEXT") == 0) {
    return ColumnType::TEXT;
  } else if (strcmp(type, "BLOB") == 0) {
    return ColumnType::ARRAY_BUFFER;
  } else {
    return ColumnType::NULL_VALUE;
  }
}

} // namespace margelo::nitro::nitrosqlite
