#include "hybridObjects/HybridNitroSQLiteCursor.hpp"
#include <JSCRuntime.h>
#include <NitroModules/Dispatcher.hpp>
#include <condition_variable>
#include <iostream>
#include <jsi/decorator.h>
#include <thread>
using namespace facebook;
using namespace margelo::nitro;
using namespace margelo::nitro::rnnitrosqlite;
void expect(bool ok, const char* message) {
  if (!ok) {
    throw std::runtime_error(message);
  }
}
class ObservedRuntime : public jsi::RuntimeDecorator<> {
public:
  explicit ObservedRuntime(jsi::Runtime& runtime) : RuntimeDecorator(runtime), owner(std::this_thread::get_id()) {}
  std::vector<size_t> sizes;
  size_t weakObjects = 0;
  jsi::WeakObject createWeakObject(const jsi::Object& object) override {
    weakObjects++;
    return RuntimeDecorator::createWeakObject(object);
  }
  void setExternalMemoryPressure(const jsi::Object& object, size_t bytes) override {
    expect(std::this_thread::get_id() == owner, "memory pressure must run on JS thread");
    sizes.push_back(bytes);
    RuntimeDecorator::setExternalMemoryPressure(object, bytes);
  }

private:
  std::thread::id owner;
};
class TestDispatcher : public Dispatcher {
public:
  bool isOnDispatcher() override {
    return std::this_thread::get_id() == owner;
  }
  void runSync(std::function<void()>&& action) override {
    action();
  }
  void runAsync(std::function<void()>&& action) override {
    std::lock_guard lock(mutex);
    actions.push(std::move(action));
    condition.notify_one();
  }
  void drainOne() {
    std::function<void()> action;
    {
      std::unique_lock lock(mutex);
      expect(condition.wait_for(lock, std::chrono::seconds(5), [&] { return !actions.empty(); }), "JS callback timed out");
      action = std::move(actions.front());
      actions.pop();
    }
    action();
  }

private:
  const std::thread::id owner = std::this_thread::get_id();
  std::mutex mutex;
  std::condition_variable condition;
  std::queue<std::function<void()>> actions;
};
jsi::Value eval(jsi::Runtime& runtime, const std::string& code) {
  return runtime.evaluateJavaScript(std::make_shared<jsi::StringBuffer>(code), "cursor-memory-test.js");
}
void settle(jsi::Runtime& runtime, TestDispatcher& dispatcher) {
  while (!runtime.global().getProperty(runtime, "done").getBool()) {
    dispatcher.drainOne();
  }
}
int main() {
  try {
    const auto path = std::filesystem::temp_directory_path() /
                      ("cursor-jsi-memory-" + std::to_string(std::chrono::steady_clock::now().time_since_epoch().count()) + ".sqlite");
    std::filesystem::remove(path);
    DatabaseConnections registry;
    registry.open("source", path, false);
    auto source = registry.get("source");
    expect(sqlite3_exec(source->database,
                        "CREATE TABLE items (id, data); INSERT INTO items VALUES (1, zeroblob(131072)), (2, zeroblob(131072))", nullptr,
                        nullptr, nullptr) == SQLITE_OK,
           "create fixture");
    auto jsc = jsc::makeJSCRuntime();
    ObservedRuntime runtime(*jsc);
    auto dispatcher = std::make_shared<TestDispatcher>();
    Dispatcher::installRuntimeGlobalDispatcher(runtime, dispatcher);
    auto native = std::make_shared<HybridNitroSQLiteCursor>(
        std::make_shared<SQLiteReadCursor>(source, "SELECT id, hex(data) AS data FROM items", 1, std::nullopt));
    runtime.global().setProperty(runtime, "cursor", native->toObject(runtime));
    expect(eval(runtime, "['readPage', 'close'].every(name => { try { cursor[name]('unexpected'); return false; } "
                         "catch (error) { return error.message.includes('expected 0 arguments'); } })")
               .getBool(),
           "invalid arguments must throw before scheduling cursor work");
    const auto initial = runtime.sizes.back();
    const auto calls = runtime.sizes.size();
    eval(runtime, "globalThis.done=false; cursor.readPage().then(p=>{globalThis.row=p.rows[0].id; globalThis.columns=p.columns; "
                  "globalThis.done=true},e=>{globalThis.failure=e;globalThis.done=true})");
    settle(runtime, *dispatcher);
    expect(runtime.global().getProperty(runtime, "row").getNumber() == 1, "page value survives chaining");
    expect(eval(runtime, "columns.length === 2 && columns[0].name === 'id' && columns[0].index === 0 && "
                         "columns[0].type === 5 && columns[1].name === 'data' && columns[1].index === 1")
               .getBool(),
           "cursor metadata keeps column names, types, and positions");
    expect(runtime.sizes.size() > calls && runtime.sizes.back() == native->getExternalMemorySize(),
           "page settlement must refresh current pressure");
    expect(runtime.sizes.back() > initial, "page increases reader allocations");
    eval(runtime, "globalThis.done=false; cursor.close().then(()=>{globalThis.done=true})");
    settle(runtime, *dispatcher);
    expect(runtime.sizes.back() == native->getExternalMemorySize() && runtime.sizes.back() < initial, "close releases pressure");
    const auto weakObjectsAfterClose = runtime.weakObjects;
    for (size_t request = 0; request < 100; request++) {
      eval(runtime, "globalThis.done=false; cursor.close().then(()=>{globalThis.done=true})");
      settle(runtime, *dispatcher);
    }
    expect(runtime.weakObjects == weakObjectsAfterClose, "repeated requests must reuse the wrapper's cached weak reference");
    native = std::make_shared<HybridNitroSQLiteCursor>(
        std::make_shared<SQLiteReadCursor>(source, "SELECT abs(-9223372036854775808)", 1, std::nullopt));
    runtime.global().setProperty(runtime, "cursor", native->toObject(runtime));
    const auto beforeError = runtime.sizes.size();
    eval(
        runtime,
        "globalThis.done=false; cursor.readPage().then(()=>{globalThis.done=true},e=>{globalThis.failure=e.message;globalThis.done=true})");
    settle(runtime, *dispatcher);
    expect(runtime.global().getProperty(runtime, "failure").asString(runtime).utf8(runtime).find("integer overflow") != std::string::npos,
           "rejection survives chaining");
    expect(runtime.sizes.size() > beforeError && runtime.sizes.back() == native->getExternalMemorySize(), "failure releases pressure");
    auto abandoned = std::make_shared<SQLiteReadCursor>(source, "SELECT id FROM items", 1, std::nullopt);
    auto reader = abandoned->connection();
    std::promise<void> release;
    auto gate = release.get_future().share();
    reader->enqueueAsync([gate] { gate.wait(); });
    native = std::make_shared<HybridNitroSQLiteCursor>(abandoned);
    const std::weak_ptr<HybridNitroSQLiteCursor> weak = native;
    runtime.global().setProperty(runtime, "cursor", native->toObject(runtime));
    const auto beforeDispose = runtime.sizes.size();
    eval(runtime, "globalThis.done=false; cursor.readPage().then(()=>{globalThis.done=true}); cursor.dispose()");
    native.reset();
    expect(weak.expired(), "pending settlement callbacks must not retain the disposed native cursor");
    release.set_value();
    settle(runtime, *dispatcher);
    expect(runtime.sizes.size() == beforeDispose, "a disposed wrapper must not receive pressure updates");
    abandoned->close();
    registry.close("source");
    std::filesystem::remove(path);
    std::cout << "[PASS] real JSI cursor reactions refresh pressure on page, close, error, and disposal on the JS thread\n";
  } catch (const std::exception& e) {
    std::cerr << "[FAIL] " << e.what() << '\n';
    return 1;
  }
}
