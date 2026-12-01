#ifndef NITRO_SQLITE_TEST_STOCK_CONVERTER
#include "NitroSQLiteNamedQueryParams.hpp"
#endif
#include "NitroSQLiteOperations.hpp"
#include "hybridObjects/NitroSQLiteBackgroundBindings.hpp"
#include <JSCRuntime.h>
#include <NitroModules/ArrayBuffer.hpp>
#include <NitroModules/JSIConverter.hpp>
#include <algorithm>
#include <functional>
#include <iostream>
#include <jsi/decorator.h>
#include <stdexcept>

using namespace facebook;
using namespace margelo::nitro;
using namespace margelo::nitro::rnnitrosqlite;

namespace {

// JSC accepts UTF-8 in its ASCII API, masking the invalid input that breaks Hermes.
class AsciiCheckedRuntime final : public jsi::RuntimeDecorator<> {
public:
  explicit AsciiCheckedRuntime(jsi::Runtime& runtime) : RuntimeDecorator(runtime) {}

  jsi::PropNameID createPropNameIDFromAscii(const char* name, size_t length) override {
    if (std::any_of(name, name + length, [](unsigned char byte) { return byte > 0x7f; })) {
      throw std::runtime_error("non-ASCII parameter passed to the ASCII-only JSI property-name API");
    }
    return RuntimeDecorator::createPropNameIDFromAscii(name, length);
  }
};

// A zero-length buffer has no bytes to read, regardless of its storage pointer.
class EmptyBufferWithoutReadableData final : public ArrayBuffer {
public:
  uint8_t* data() override {
    throw std::runtime_error("empty buffer data must not be read for async copying");
  }
  size_t size() const override {
    return 0;
  }
  bool isOwner() const noexcept override {
    return false;
  }
};

void expect(bool condition, const std::string& message) {
  if (!condition) {
    throw std::runtime_error(message);
  }
}

jsi::Value evaluate(jsi::Runtime& runtime, const std::string& code) {
  return runtime.evaluateJavaScript(std::make_shared<jsi::StringBuffer>(code), "named-bindings-test.js");
}

void expectNumber(const SQLiteValue& value, double expected, const std::string& message) {
  expect(value && std::holds_alternative<double>(*value) && std::get<double>(*value) == expected, message);
}

void expectText(const SQLiteValue& value, const std::string& expected, const std::string& message) {
  expect(value && std::holds_alternative<std::string>(*value) && std::get<std::string>(*value) == expected, message);
}

void checkUnicodeBinding(jsi::Runtime& runtime, const SQLiteConnectionPtr& connection, const std::string& name) {
  auto input = evaluate(runtime, "({'" + name + "': 42})");
  expect(JSIConverter<SQLiteQueryBindings>::canConvert(runtime, input), "valid named bindings must be accepted");
  auto bindings = JSIConverter<SQLiteQueryBindings>::fromJSI(runtime, input);
  const auto& named = std::get<SQLiteNamedQueryParams>(bindings);
  expect(named.size() == 1 && named.contains(name), "conversion must preserve the exact parameter name");
  auto result = sqliteExecute(connection, "SELECT " + name, bindings);
  expectNumber(result.results.data->rows.at(0).at(0), 42, "Unicode parameter must reach SQLite as 42, not NULL");

  auto roundTrip = JSIConverter<SQLiteNamedQueryParams>::toJSI(runtime, named).asObject(runtime);
  auto value = roundTrip.getProperty(runtime, jsi::String::createFromUtf8(runtime, name));
  expect(value.isNumber() && value.asNumber() == 42, "round trip must preserve the Unicode property and value");
}

void checkUnsupportedValue(jsi::Runtime& runtime, const std::string& name) {
  auto input = evaluate(runtime, "({'" + name + "': {unsupported: true}})");
  expect(!JSIConverter<SQLiteNamedQueryParams>::canConvert(runtime, input), "unsupported Unicode-keyed value must be rejected");
}

void checkBlob(const SQLiteConnectionPtr& connection, const SQLiteQueryBindings& bindings, const std::string& placeholder, double length) {
  auto result =
      sqliteExecute(connection, "SELECT typeof(" + placeholder + "), length(" + placeholder + "), " + placeholder + " IS NULL", bindings);
  const auto& row = result.results.data->rows.at(0);
  expectText(row.at(0), "blob", "ArrayBuffer must bind as BLOB, not NULL");
  expectNumber(row.at(1), length, "BLOB length must match the buffer size");
  expectNumber(row.at(2), 0, "BLOB must remain distinct from SQL NULL");
}

} // namespace

int main() {
  int failures = 0;
  auto run = [&failures](const std::string& name, const std::function<void()>& test) {
    try {
      test();
      std::cout << "[PASS] " << name << '\n';
    } catch (const std::exception& error) {
      failures++;
      std::cerr << "[FAIL] " << name << ": " << error.what() << '\n';
    }
  };

  auto engine = jsc::makeJSCRuntime();
  auto runtime = std::make_unique<AsciiCheckedRuntime>(*engine);
  DatabaseConnections connections;
  connections.open("bindings", std::filesystem::temp_directory_path() / "named-bindings.sqlite", false);
  auto connection = connections.get("bindings");
  const std::vector<std::pair<std::string, std::string>> names = {
      {"ASCII", ":value"}, {"accented", ":caf\u00e9"}, {"supplementary", ":\U00010437"}, {"BOM", ":\ufeffvalue"}, {"NBSP", ":\u00a0value"}};
  for (const auto& [label, name] : names) {
    run(label + " exact name and SQL value", [&] { checkUnicodeBinding(*runtime, connection, name); });
    run(label + " unsupported value", [&] { checkUnsupportedValue(*runtime, name); });
  }

  for (const size_t size : {0, 3}) {
    auto buffer = ArrayBuffer::allocate(size);
    std::fill_n(buffer->data(), size, 42);
    run("native positional BLOB size " + std::to_string(size), [&] { checkBlob(connection, SQLiteQueryParams{buffer}, "?1", size); });
    run("native named BLOB size " + std::to_string(size),
        [&] { checkBlob(connection, SQLiteNamedQueryParams{{":buffer", buffer}}, ":buffer", size); });
  }
  // Moving an empty vector supplies a null data pointer on libc++, unlike allocate(0).
  auto emptyVectorBuffer = ArrayBuffer::move(std::vector<uint8_t>{});
  run("native moved empty positional BLOB", [&] { checkBlob(connection, SQLiteQueryParams{emptyVectorBuffer}, "?1", 0); });
  run("native moved empty named BLOB",
      [&] { checkBlob(connection, SQLiteNamedQueryParams{{":buffer", emptyVectorBuffer}}, ":buffer", 0); });
  run("async positional empty buffer snapshot", [&] {
    SQLiteQueryBindings params = SQLiteQueryParams{std::make_shared<EmptyBufferWithoutReadableData>()};
    checkBlob(connection, copyArrayBufferParamsForBackground(std::move(params)), "?1", 0);
  });
  run("async named empty buffer snapshot", [&] {
    SQLiteQueryBindings params = SQLiteNamedQueryParams{{":buffer", std::make_shared<EmptyBufferWithoutReadableData>()}};
    checkBlob(connection, copyArrayBufferParamsForBackground(std::move(params)), ":buffer", 0);
  });
  run("JavaScript positional empty ArrayBuffer", [&] {
    auto input = evaluate(*runtime, "[new ArrayBuffer(0)]");
    checkBlob(connection, JSIConverter<SQLiteQueryBindings>::fromJSI(*runtime, input), "?1", 0);
  });
  run("JavaScript named empty ArrayBuffer", [&] {
    auto input = evaluate(*runtime, "({':buffer': new ArrayBuffer(0)})");
    checkBlob(connection, JSIConverter<SQLiteQueryBindings>::fromJSI(*runtime, input), ":buffer", 0);
  });
  run("explicit null remains SQL NULL", [&] {
    auto input = evaluate(*runtime, "({':value': null})");
    auto result =
        sqliteExecute(connection, "SELECT typeof(:value), :value IS NULL", JSIConverter<SQLiteQueryBindings>::fromJSI(*runtime, input));
    const auto& row = result.results.data->rows.at(0);
    expectText(row.at(0), "null", "explicit null must remain SQL NULL");
    expectNumber(row.at(1), 1, "SQL must recognize explicit null");
  });
  connections.close("bindings");
  return failures == 0 ? 0 : 1;
}
