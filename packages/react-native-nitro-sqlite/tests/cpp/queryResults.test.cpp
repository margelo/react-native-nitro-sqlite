#include "NitroSQLiteQueryResults.hpp"
#include <hermes/hermes.h>
#include <iostream>

using namespace facebook;
using namespace margelo::nitro;
using namespace margelo::nitro::rnnitrosqlite;

namespace {

constexpr auto kCheckRows = R"(
  (rows, expectedJSON) => {
    const expectedRows = JSON.parse(expectedJSON);
    const assert = (condition, message) => {
      if (!condition) throw new Error(message);
    };

    assert(Array.isArray(rows) && rows.length === expectedRows.length, "Unexpected row count");
    assert(new Set(rows).size === rows.length, "Rows share objects");

    rows.forEach((row, index) => {
      const expected = expectedRows[index];
      assert(Object.getPrototypeOf(row) === Object.prototype, "Row has a different prototype");
      assert(JSON.stringify(Reflect.ownKeys(row)) === JSON.stringify(Object.keys(expected)), "Unexpected row keys");

      for (const [key, value] of Object.entries(expected)) {
        const descriptor = Object.getOwnPropertyDescriptor(row, key);
        assert(descriptor.writable && descriptor.enumerable && descriptor.configurable, key + " has the wrong descriptor");
        if (Array.isArray(value)) {
          assert(descriptor.value instanceof ArrayBuffer, key + " is not an ArrayBuffer");
          assert(String(new Uint8Array(descriptor.value)) === String(value), key + " has the wrong bytes");
        } else {
          assert(descriptor.value === value, key + " has the wrong value");
        }
      }
    });
  }
)";

} // namespace

int main() {
  auto runtime = facebook::hermes::makeHermesRuntime();
  auto checkRows =
      runtime->evaluateJavaScript(std::make_shared<jsi::StringBuffer>(kCheckRows), "checkRows").getObject(*runtime).getFunction(*runtime);

  const SQLiteQueryResults inheritedRows(
      {"key", "__proto__", "constructor", "toString", "key", "__proto__"},
      {
          {1.0, 7.0, std::string("ctor"), std::string("str"), 2.0, ArrayBuffer::copy(std::vector<uint8_t>{1, 2})},
          {1.0, 7.0, std::string("ctor"), std::string("str"), 2.0, 42.0},
          {1.0, 7.0, std::string("ctor"), std::string("str"), 2.0, std::string("text")},
          {1.0, 7.0, std::string("ctor"), std::string("str"), 2.0, NullType::null},
      });
  const SQLiteQueryResults ordinaryRows({"id", "value"}, {{1.0, NullType::null}});
  const SQLiteQueryResults inheritedDataProperties({"constructor", "toString"}, {{1.0, 2.0}});
  const SQLiteQueryResults emptyRows({"__proto__"}, {});

  const auto check = [&](const SQLiteQueryResults& rows, const char* expectedJSON) {
    checkRows.call(*runtime, JSIConverter<SQLiteQueryResults>::toJSI(*runtime, rows), jsi::String::createFromAscii(*runtime, expectedJSON));
  };

  try {
    check(ordinaryRows, R"([{"id":1,"value":null}])");
    check(inheritedDataProperties, R"([{"constructor":1,"toString":2}])");
    check(emptyRows, "[]");
    check(inheritedRows, R"([
      {"key":2,"__proto__":[1,2],"constructor":"ctor","toString":"str"},
      {"key":2,"__proto__":42,"constructor":"ctor","toString":"str"},
      {"key":2,"__proto__":"text","constructor":"ctor","toString":"str"},
      {"key":2,"__proto__":null,"constructor":"ctor","toString":"str"}
    ])");

    runtime->evaluateJavaScript(std::make_shared<jsi::StringBuffer>(R"(
      Object.defineProperty(Object.prototype, "customColumn", {
        set() { throw new Error("Row assignment called an inherited setter"); }
      });
    )"),
                                "installInheritedSetter");
    check(SQLiteQueryResults({"customColumn"}, {{42.0}}), R"([{"customColumn":42}])");
  } catch (const jsi::JSError& error) {
    std::cerr << error.getMessage() << '\n';
    return 1;
  }

  std::cout << "Query result conversion tests passed\n";
}
