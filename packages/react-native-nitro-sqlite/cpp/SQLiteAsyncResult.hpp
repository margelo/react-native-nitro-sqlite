#pragma once

#include "SQLiteCompletionQueue.hpp"
#include <NitroModules/CommonGlobals.hpp>
#include <NitroModules/Dispatcher.hpp>
#include <NitroModules/GlobalErrorHandler.hpp>
#include <NitroModules/JSIConverter+Promise.hpp>
#include <NitroModules/JSIConverter.hpp>
#include <NitroModules/Promise.hpp>

namespace margelo::nitro::rnnitrosqlite {

/** Result of an operation running on a connection worker.
 * The native promise settles on the worker. When exposed to JavaScript, the connection can deliver
 * several ready results in one dispatcher job. A rejected operation that never reached the worker
 * has no completion queue.
 */
template <typename Result>
struct SQLiteAsyncResult {
  Promise<Result> promise;
  std::shared_ptr<SQLiteCompletionQueue> completionQueue;
};

struct NativeQueryResult;
struct NativeRawQueryResult;
struct BatchQueryResult;
struct FileLoadResult;

using AsyncQueryResult = SQLiteAsyncResult<NativeQueryResult>;
using AsyncRawQueryResult = SQLiteAsyncResult<NativeRawQueryResult>;
using AsyncBatchQueryResult = SQLiteAsyncResult<BatchQueryResult>;
using AsyncFileLoadResult = SQLiteAsyncResult<FileLoadResult>;

} // namespace margelo::nitro::rnnitrosqlite

namespace margelo::nitro {

template <typename Result>
struct JSIConverter<rnnitrosqlite::SQLiteAsyncResult<Result>> final {
  using AsyncResult = rnnitrosqlite::SQLiteAsyncResult<Result>;
  using Resolve = Callback<void(Result)>;
  using Reject = Callback<void(std::exception_ptr)>;

  static jsi::Value toJSI(jsi::Runtime& runtime, const AsyncResult& result) {
    if (!result.completionQueue) {
      return JSIConverter<Promise<Result>>::toJSI(runtime, result.promise);
    }
    jsi::HostFunctionType executor = [result](jsi::Runtime& runtime, const jsi::Value&, const jsi::Value* args, size_t) {
      auto resolve = JSIConverter<Resolve>::fromJSI(runtime, args[0]);
      auto reject = JSIConverter<Reject>::fromJSI(runtime, args[1]);
      std::weak_ptr<Dispatcher> dispatcher = Dispatcher::getRuntimeGlobalDispatcher(runtime);
      auto post = [queue = result.completionQueue, lifetime = getRuntimeLifetime(runtime),
                   dispatcher](rnnitrosqlite::SQLiteCompletionQueue::Job job) {
        const auto liveRuntime = lifetime.lock();
        const auto liveDispatcher = dispatcher.lock();
        if (liveRuntime && liveDispatcher) {
          queue->post(liveRuntime, std::move(job), [&](auto job) { liveDispatcher->runAsync(std::move(job)); });
        }
      };

      // Even if the worker has finished, post the result behind the connection's earlier completions.
      result.promise.addOnResolvedListener([post, resolve = std::move(resolve), reject](const Result& value) {
        post([resolve, reject, value]() mutable {
          try {
            resolve.callSync(std::move(value));
          } catch (...) {
            rejectOnJS(reject, std::current_exception());
          }
        });
      });
      result.promise.addOnRejectedListener([post = std::move(post), reject = std::move(reject)](const std::exception_ptr& error) {
        post([reject, error] { rejectOnJS(reject, error); });
      });
      return jsi::Value::undefined();
    };
    return CommonGlobals::Promise::callConstructor(runtime, std::move(executor));
  }

private:
  static std::weak_ptr<void> getRuntimeLifetime(jsi::Runtime& runtime) {
    static constexpr jsi::UUID key{0xe851de28, 0x98b9, 0x4f2a, 0xb191, 0x64fcdb1734b3};
    auto lifetime = runtime.getRuntimeData(key);
    if (!lifetime) {
      lifetime = std::make_shared<int>(0);
      runtime.setRuntimeData(key, lifetime);
    }
    return lifetime;
  }

  static void rejectOnJS(const Reject& reject, const std::exception_ptr& error) noexcept {
    try {
      reject.callSync(error);
    } catch (...) {
      GlobalErrorHandler::reportError(ErrorSource::JSCallback, std::current_exception());
    }
  }
};

} // namespace margelo::nitro
