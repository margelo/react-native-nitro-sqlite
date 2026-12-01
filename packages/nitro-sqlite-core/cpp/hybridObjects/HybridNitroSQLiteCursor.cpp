#include "HybridNitroSQLiteCursor.hpp"
#include "../SQLiteException.hpp"
#include "../SQLiteOperations.hpp"
#include "SQLiteConnectionOperation.hpp"
#include <NitroModules/JSICache.hpp>
#include <NitroModules/JSIConverter.hpp>

namespace margelo::nitro::nitrosqlite {

HybridNitroSQLiteCursor::HybridNitroSQLiteCursor(std::shared_ptr<SQLiteReadCursor> cursor)
    : HybridObject(TAG), _cursor(std::move(cursor)), _reader(_cursor->connection()) {}

std::shared_ptr<Promise<NitroSQLiteCursorPage>> HybridNitroSQLiteCursor::readPage() {
  std::lock_guard lock(_submissionMutex);
  const auto reader = _reader.lock();
  if (_closePromise || !reader) {
    throw SQLiteException::SqlExecution("The query cursor is closed");
  }
  if (const auto pending = _pendingRead.lock(); pending && pending->isPending()) {
    throw SQLiteException::SqlExecution("A cursor page is already pending");
  }

  auto promise = enqueueConnectionOperation<NitroSQLiteCursorPage>(reader, [cursor = _cursor, reader] {
    // Keep the worker available for close until this request has settled.
    (void)reader;
    try {
      return sqliteReadCursorPage(*cursor);
    } catch (...) {
      cursor->close();
      throw;
    }
  });
  _pendingRead = promise;
  return promise;
}

std::shared_ptr<Promise<void>> HybridNitroSQLiteCursor::close() {
  std::lock_guard lock(_submissionMutex);
  if (!_closePromise || _closePromise->isRejected()) {
    if (const auto reader = _reader.lock()) {
      _closePromise = enqueueConnectionOperation<void>(reader, [cursor = _cursor] { cursor->close(); });
    } else {
      _closePromise = Promise<void>::resolved();
    }
  }
  return _closePromise;
}

size_t HybridNitroSQLiteCursor::getExternalMemorySize() noexcept {
  return sizeof(*this) + _cursor->getExternalMemorySize();
}

void HybridNitroSQLiteCursor::loadHybridMethods() {
  HybridNitroSQLiteCursorSpec::loadHybridMethods();
  registerHybrids(this, [](Prototype& prototype) {
    prototype.registerRawHybridMethod("readPage", 0, &HybridNitroSQLiteCursor::readPageRaw);
    prototype.registerRawHybridMethod("close", 0, &HybridNitroSQLiteCursor::closeRaw);
  });
}

jsi::Value HybridNitroSQLiteCursor::readPageRaw(jsi::Runtime& runtime, const jsi::Value& thisArg, const jsi::Value*, size_t count) {
  if (count != 0) {
    throw jsi::JSError(runtime, "`NitroSQLiteCursor.readPage` expected 0 arguments, but received " + std::to_string(count) + "!");
  }
  return refreshMemoryOnSettlement(runtime, thisArg,
                                   JSIConverter<std::shared_ptr<Promise<NitroSQLiteCursorPage>>>::toJSI(runtime, readPage()));
}

jsi::Value HybridNitroSQLiteCursor::closeRaw(jsi::Runtime& runtime, const jsi::Value& thisArg, const jsi::Value*, size_t count) {
  if (count != 0) {
    throw jsi::JSError(runtime, "`NitroSQLiteCursor.close` expected 0 arguments, but received " + std::to_string(count) + "!");
  }
  return refreshMemoryOnSettlement(runtime, thisArg, JSIConverter<std::shared_ptr<Promise<void>>>::toJSI(runtime, close()));
}

jsi::Value HybridNitroSQLiteCursor::refreshMemoryOnSettlement(jsi::Runtime& runtime, const jsi::Value& thisArg, jsi::Value promise) {
  BorrowingReference<jsi::WeakObject> wrapper;
  {
    std::lock_guard lock(_submissionMutex);
    auto& cached = _settlementWrappers[&runtime];
    const auto value = cached == nullptr ? jsi::Value::undefined() : cached->lock(runtime);
    if (!jsi::Value::strictEquals(runtime, value, thisArg)) {
      auto cache = JSICache::getOrCreateCache(runtime);
      cached = cache.makeShared(jsi::WeakObject(runtime, thisArg.asObject(runtime)));
    }
    wrapper = cached;
  }
  const std::weak_ptr<HybridNitroSQLiteCursor> cursor = shared_cast<HybridNitroSQLiteCursor>();
  const auto onSettled = [wrapper, cursor](bool rejected) {
    return [wrapper, cursor, rejected](jsi::Runtime& runtime, const jsi::Value&, const jsi::Value* args, size_t count) -> jsi::Value {
      // Promise reactions run on the JS thread. Neither reference keeps the cursor wrapper alive.
      if (const auto native = cursor.lock(); native && wrapper != nullptr) {
        const auto value = wrapper->lock(runtime);
        if (value.isObject()) {
          auto object = value.asObject(runtime);
          if (object.hasNativeState(runtime) && object.getNativeState(runtime) == native) {
            object.setExternalMemoryPressure(runtime, native->getExternalMemorySize());
          }
        }
      }
      auto result = count == 0 ? jsi::Value::undefined() : jsi::Value(runtime, args[0]);
      if (rejected) {
        throw jsi::JSError(runtime, std::move(result));
      }
      return result;
    };
  };
  auto resolved = jsi::Function::createFromHostFunction(runtime, jsi::PropNameID::forAscii(runtime, "cursorResolved"), 1, onSettled(false));
  auto rejected = jsi::Function::createFromHostFunction(runtime, jsi::PropNameID::forAscii(runtime, "cursorRejected"), 1, onSettled(true));
  auto object = promise.asObject(runtime);
  return object.getPropertyAsFunction(runtime, "then").callWithThis(runtime, object, resolved, rejected);
}

} // namespace margelo::nitro::nitrosqlite
