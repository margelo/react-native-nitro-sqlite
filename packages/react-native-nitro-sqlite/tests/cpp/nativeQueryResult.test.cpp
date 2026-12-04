#include "results/NativeQueryResult.hpp"
#include <hermes/hermes.h>
#include <iostream>
#include <jsi/decorator.h>
#include <memory>
#include <stdexcept>
#include <string>

using namespace facebook;
using namespace margelo::nitro;
#if defined(NITRO_SQLITE_STANDALONE)
using namespace margelo::nitro::nitrosqlite;
#else
using namespace margelo::nitro::rnnitrosqlite;
#endif

namespace {

void expect(bool condition, const std::string& message) {
  if (!condition) {
    throw std::runtime_error(message);
  }
}

// Counts runtime data lookups, which go through a global mutex in JSI's default implementation.
class CountingRuntime final : public jsi::RuntimeDecorator<jsi::Runtime> {
public:
  explicit CountingRuntime(std::unique_ptr<jsi::Runtime> plain) : RuntimeDecorator(*plain), _plain(std::move(plain)) {}

  const void* getRuntimeDataImpl(const jsi::UUID& uuid) override {
    lookups++;
    return RuntimeDecorator::getRuntimeDataImpl(uuid);
  }

  size_t lookups = 0;

private:
  std::unique_ptr<jsi::Runtime> _plain;
};

std::unique_ptr<CountingRuntime> makeRuntime() {
  return std::make_unique<CountingRuntime>(facebook::hermes::makeHermesRuntime());
}

NativeQueryResult makeResult(double value, bool hasMetadata) {
  std::optional<SQLiteQueryTableMetadata> metadata;
  if (hasMetadata) {
    metadata.emplace();
    metadata->try_emplace("id", "id", ColumnType::INT64, 0);
    metadata->try_emplace("label", "label", ColumnType::TEXT, 1);
    metadata->try_emplace("duplicate", "duplicate", ColumnType::NULL_VALUE, 2);
  }
  SQLiteNativeQueryResults rows{{"id", "label", "duplicate", "duplicate"},
                                {{SQLiteValue{value}, SQLiteValue{std::string("row")}, SQLiteValue{1.0}, SQLiteValue{2.0}}}};
  return NativeQueryResult(value, value + 1, SQLiteQueryResults(std::move(rows)), std::nullopt, std::move(metadata), 0);
}

bool evaluate(jsi::Runtime& runtime, const char* script) {
  return runtime.evaluateJavaScript(std::make_shared<jsi::StringBuffer>(script), "nativeQueryResult.test.js").getBool();
}

void checkResult(jsi::Runtime& runtime, double value) {
  const auto result = makeResult(value, true);
  // Metadata keeps the map's iteration order, like Nitro's generic map converter did.
  std::string metadataKeys;
  for (const auto& [name, column] : *result.metadata) {
    metadataKeys += (metadataKeys.empty() ? "" : ",") + name;
  }
  runtime.global().setProperty(runtime, "result", JSIConverter<NativeQueryResult>::toJSI(runtime, result));
  runtime.global().setProperty(runtime, "expected", value);
  runtime.global().setProperty(runtime, "metadataKeys", jsi::String::createFromUtf8(runtime, metadataKeys));
  expect(evaluate(runtime, R"((() => {
    const columns = { id: [2, 0], label: [3, 1], duplicate: [5, 2] };
    return Object.keys(result).join() === 'rowsAffected,insertId,results,batchedRowCount,metadata,rowBatchCount' &&
      result.rowsAffected === expected && result.insertId === expected + 1 &&
      result.batchedRowCount === undefined && result.rowBatchCount === 0 &&
      result.results.length === 1 && Object.keys(result.results[0]).join() === 'id,label,duplicate' &&
      result.results[0].id === expected && result.results[0].label === 'row' && result.results[0].duplicate === 2 &&
      Object.keys(result.metadata).join() === metadataKeys &&
      Object.entries(columns).every(([name, [type, index]]) => {
        const column = result.metadata[name];
        return Object.keys(column).join() === 'name,type,index' && column.name === name && column.type === type &&
          column.index === index;
      });
  })())"),
         "wrong result shape for " + std::to_string(value));
}

void checkWithoutMetadata(jsi::Runtime& runtime) {
  runtime.global().setProperty(runtime, "result", JSIConverter<NativeQueryResult>::toJSI(runtime, makeResult(7, false)));
  expect(evaluate(runtime, "'metadata' in result && result.metadata === undefined && result.rowsAffected === 7"),
         "a result without metadata should have an undefined metadata property");
}

void checkOneLookupPerResult(CountingRuntime& runtime) {
  checkResult(runtime, 0);
  for (const bool hasMetadata : {true, false}) {
    const auto result = makeResult(1, hasMetadata);
    const size_t before = runtime.lookups;
    JSIConverter<NativeQueryResult>::toJSI(runtime, result);
    expect(runtime.lookups - before == 1, "expected one runtime data lookup per result, got " + std::to_string(runtime.lookups - before));
  }
}

// More distinct aliases than the converter caches, so the cache is cleared while one result converts.
void checkManyAliases(jsi::Runtime& runtime) {
  constexpr int count = 600;
  SQLiteQueryTableMetadata metadata;
  for (int index = 0; index < count; index++) {
    const auto name = "alias" + std::to_string(index);
    metadata.try_emplace(name, name, ColumnType::INT64, index);
  }
  NativeQueryResult result(0, std::nullopt, SQLiteQueryResults(), std::nullopt, std::move(metadata), 0);
  for (int pass = 0; pass < 2; pass++) {
    runtime.global().setProperty(runtime, "result", JSIConverter<NativeQueryResult>::toJSI(runtime, result));
    expect(evaluate(runtime, R"((() => {
      const names = Object.keys(result.metadata);
      return names.length === 600 &&
        names.every((name) => result.metadata[name].name === name && result.metadata[name].index === Number(name.slice(5)));
    })())"),
           "every alias should name its own column metadata");
  }
}

void checkInheritedMetadata(jsi::Runtime& runtime) {
  SQLiteQueryTableMetadata metadata;
  for (const auto* name : {"liveSetter", "__proto__", "constructor"}) {
    metadata.try_emplace(name, name, ColumnType::INT64, 0);
  }
  expect(evaluate(runtime, R"((() => {
    Object.defineProperty(Object.prototype, 'liveSetter', {
      configurable: true,
      set() { throw new Error('metadata reached an inherited setter'); }
    });
    return true;
  })())"),
         "install metadata setter");
  const NativeQueryResult result(0, std::nullopt, SQLiteQueryResults(), std::nullopt, metadata, 0);
  for (const bool lazy : {false, true}) {
    auto converted = lazy ? JSIConverter<SQLiteQueryTableMetadata>::toJSI(runtime, metadata)
                          : JSIConverter<NativeQueryResult>::toJSI(runtime, result).asObject(runtime).getProperty(runtime, "metadata");
    runtime.global().setProperty(runtime, "metadata", std::move(converted));
    expect(evaluate(runtime, R"((() => {
      return Object.getPrototypeOf(metadata) === Object.prototype &&
        ['liveSetter', '__proto__', 'constructor'].every(name => {
          const property = Object.getOwnPropertyDescriptor(metadata, name);
          return property && property.enumerable && property.writable && property.configurable &&
            property.value.name === name && property.value.type === 2 && property.value.index === 0;
        });
    })())"),
           "metadata aliases must remain own data properties");
  }
  expect(evaluate(runtime, "delete Object.prototype.liveSetter"), "remove metadata setter");
}

} // namespace

int main() {
  try {
    auto first = makeRuntime();
    auto second = makeRuntime();
    checkOneLookupPerResult(*first);
    checkWithoutMetadata(*first);
    checkManyAliases(*first);
    checkInheritedMetadata(*first);
    checkResult(*first, 1);
    checkResult(*second, 2);
    checkResult(*first, 3);
    first.reset();
    checkResult(*second, 4);
    auto reloaded = makeRuntime();
    checkResult(*reloaded, 5);
    checkResult(*second, 6);
    checkOneLookupPerResult(*reloaded);
  } catch (const std::exception& error) {
    std::cerr << error.what() << '\n';
    return 1;
  }
  std::cout << "Native query results keep their shape across runtimes and reloads with one runtime data lookup each\n";
  return 0;
}
