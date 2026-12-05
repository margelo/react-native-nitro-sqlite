#include "SQLiteQueryResults.hpp"
#include "sqlite/sqlite3.h"
#include <cassert>
#include <hermes/hermes.h>
#include <iostream>
#include <string>
#include <vector>

using namespace facebook;
using namespace margelo::nitro;
using namespace margelo::nitro::nitrosqlite;

namespace {

// Describes a row as JSON.stringify sees its shape: own keys in order, prototype, descriptors and value types.
constexpr auto kDescribeRows = R"((rows) => {
  if (!Array.isArray(rows)) return "not an array";
  if (new Set(rows).size !== rows.length) return "rows share objects";
  return JSON.stringify(rows.map((row) => [
    Object.getPrototypeOf(row) === Object.prototype,
    Reflect.ownKeys(row).map((key) => {
      const descriptor = Object.getOwnPropertyDescriptor(row, key);
      const value = descriptor.value;
      const summary = value instanceof ArrayBuffer ? "blob:" + Array.from(new Uint8Array(value)).join(".") : value;
      return [key, descriptor.writable, descriptor.enumerable, descriptor.configurable, typeof value, summary];
    }),
  ]));
})";

jsi::Value queryRows(jsi::Runtime& runtime, sqlite3* database, const std::string& sql, SQLiteExecutionMode mode) {
  sqlite3_stmt* statement = nullptr;
  assert(sqlite3_prepare_v2(database, sql.c_str(), -1, &statement, nullptr) == SQLITE_OK);
  std::vector<std::string> columnNames;
  for (int index = 0; index < sqlite3_column_count(statement); index++)
    columnNames.emplace_back(sqlite3_column_name(statement, index));
  SQLiteQueryResultBuilder builder(std::move(columnNames), mode);
  while (sqlite3_step(statement) == SQLITE_ROW)
    builder.appendRow(statement);
  sqlite3_finalize(statement);
  return JSIConverter<SQLiteQueryResults>::toJSI(runtime, builder.takeRows(/*isFinalBatch=*/true));
}

struct RowDescriber {
  jsi::Runtime& runtime;
  sqlite3* database;
  jsi::Function describe;

  std::string operator()(const std::string& sql, SQLiteExecutionMode mode = SQLiteExecutionMode::Asynchronous) {
    return describe.call(runtime, queryRows(runtime, database, sql, mode)).getString(runtime).utf8(runtime);
  }
};

// Repeats one row to exercise the storage chosen for larger batches.
std::string repeatRow(const std::string& columns, int count) {
  return "WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < " + std::to_string(count) + ") SELECT " + columns +
         " FROM n";
}

std::string repeatJSON(const std::string& row, int count) {
  std::string rows = "[";
  for (int index = 0; index < count; index++)
    rows += (index == 0 ? "" : ",") + row;
  return rows + "]";
}

void expectEqual(const std::string& name, const std::string& actual, const std::string& expected) {
  if (actual == expected)
    return;
  std::cerr << name << "\n  actual:   " << actual << "\n  expected: " << expected << "\n";
  std::abort();
}

} // namespace

int main() {
  auto runtime = facebook::hermes::makeHermesRuntime();
  sqlite3* database = nullptr;
  assert(sqlite3_open(":memory:", &database) == SQLITE_OK);
  RowDescriber describeRows{*runtime, database,
                            runtime->evaluateJavaScript(std::make_shared<jsi::StringBuffer>(kDescribeRows), "describe")
                                .getObject(*runtime)
                                .getFunction(*runtime)};

  const std::string inherited = "1 AS id, 'c' AS constructor, 't' AS toString, X'0102' AS __proto__";
  const std::string inheritedRow = R"([true,[["id",true,true,true,"number",1],["constructor",true,true,true,"string","c"],)"
                                   R"(["toString",true,true,true,"string","t"],["__proto__",true,true,true,"object","blob:1.2"]]])";
  expectEqual("direct inherited names", describeRows("SELECT " + inherited), "[" + inheritedRow + "]");
  expectEqual("JSON inherited names", describeRows(repeatRow(inherited, 9)), repeatJSON(inheritedRow, 9));
  expectEqual("compact inherited names", describeRows(repeatRow(inherited, 257), SQLiteExecutionMode::Synchronous),
              repeatJSON(inheritedRow, 257));

  const std::pair<std::string, std::string> inheritedValues[] = {
      {"42", R"([true,[["__proto__",true,true,true,"number",42]]])"},
      {"'text'", R"([true,[["__proto__",true,true,true,"string","text"]]])"},
      {"NULL", R"([true,[["__proto__",true,true,true,"object",null]]])"},
  };
  for (const auto mode : {SQLiteExecutionMode::Synchronous, SQLiteExecutionMode::Asynchronous}) {
    for (const auto& [value, expectedRow] : inheritedValues) {
      expectEqual("inherited scalar and null values", describeRows(repeatRow(value + " AS __proto__", 257), mode),
                  repeatJSON(expectedRow, 257));
    }
  }

  // A malformed alias disables JSON, so every row of this batch converts directly.
  const std::string malformed = "1 AS \"b\xff\", X'03' AS __proto__";
  const auto malformedRows = describeRows(repeatRow(malformed, 20));
  assert(malformedRows.find("false") == std::string::npos);
  assert(malformedRows.find(R"(["__proto__",true,true,true,"object","blob:3"])") != std::string::npos);

  // A repeated alias keeps its first position and its last value, as JSON.parse does.
  const std::string duplicates = "1 AS a, 2 AS __proto__, 3 AS a, X'04' AS __proto__, 5 AS toString";
  const std::string duplicateRow = R"([true,[["a",true,true,true,"number",3],["__proto__",true,true,true,"object","blob:4"],)"
                                   R"(["toString",true,true,true,"number",5]]])";
  expectEqual("direct duplicate aliases", describeRows("SELECT " + duplicates), "[" + duplicateRow + "]");
  expectEqual("JSON duplicate aliases", describeRows(repeatRow(duplicates, 7)), repeatJSON(duplicateRow, 7));
  const std::string blobFirst = "X'01' AS b, 2 AS b, 3 AS c, 4 AS d, 5 AS e";
  const std::string blobFirstRow = R"([true,[["b",true,true,true,"number",2],["c",true,true,true,"number",3],)"
                                   R"(["d",true,true,true,"number",4],["e",true,true,true,"number",5]]])";
  expectEqual("JSON duplicate aliases after a BLOB", describeRows(repeatRow(blobFirst, 7)), repeatJSON(blobFirstRow, 7));

  expectEqual("ordinary names", describeRows("SELECT 1 AS id, NULL AS name"),
              R"([[true,[["id",true,true,true,"number",1],["name",true,true,true,"object",null]]]])");

  expectEqual("ordinary names in distinct direct rows", describeRows("SELECT 1 AS id UNION ALL SELECT 2"),
              R"([[true,[["id",true,true,true,"number",1]]],[true,[["id",true,true,true,"number",2]]]])");

  runtime->evaluateJavaScript(std::make_shared<jsi::StringBuffer>(R"(
    Object.defineProperty(Object.prototype, "liveSetter", {
      set() { throw new Error("Column assignment reached the inherited setter"); },
      configurable: true
    });
  )"),
                              "install inherited setter");
  expectEqual("live inherited setter in direct rows", describeRows("SELECT 1 AS liveSetter UNION ALL SELECT 2"),
              R"([[true,[["liveSetter",true,true,true,"number",1]]],[true,[["liveSetter",true,true,true,"number",2]]]])");

  sqlite3_close(database);
  std::cout << "Query result conversion tests passed\n";
}
