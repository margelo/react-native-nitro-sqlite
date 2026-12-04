#pragma once

#include "../SQLiteDatabaseConnections.hpp"
#include <NitroModules/Promise.hpp>
#include <exception>
#include <memory>
#include <type_traits>
#include <utility>

namespace margelo::nitro::nitrosqlite {

/** Run @p operation on the connection's FIFO worker and settle the returned promise with its result.
 * Calls on one connection run in submission order, one at a time.
 */
template <typename Result, typename Operation>
Promise<Result> enqueueConnectionOperation(const SQLiteConnectionPtr& connection, Operation&& operation) {
  auto promise = Promise<Result>::pending();
  try {
    connection->enqueueAsync([promise, operation = std::forward<Operation>(operation)]() mutable {
      try {
        if constexpr (std::is_void_v<Result>) {
          operation();
          promise.resolve();
        } else {
          promise.resolve(operation());
        }
      } catch (...) {
        // Dispatch can throw after the native promise has settled.
        if (promise.isPending()) {
          promise.reject(std::current_exception());
          return;
        }
        throw;
      }
    });
  } catch (...) {
    promise.reject(std::current_exception());
  }
  return promise;
}

} // namespace margelo::nitro::nitrosqlite
