#pragma once

#include "../SQLiteDatabaseConnections.hpp"
#include "../SQLiteOperationCancellation.hpp"
#include <NitroModules/Promise.hpp>
#include <exception>
#include <memory>
#include <optional>
#include <utility>

namespace margelo::nitro::nitrosqlite {

/** Run @p operation on the connection's FIFO worker and settle the returned promise with its result.
 * Calls on one connection run in submission order, one at a time. A cancellation token
 * can remove a pending call or win against its result before the worker commits completion.
 */
template <typename Result, typename Operation>
Promise<Result> enqueueConnectionOperation(const SQLiteConnectionPtr& connection, Operation&& operation,
                                                            const std::shared_ptr<SQLiteOperationCancellation>& cancellation = nullptr,
                                                            std::function<void()> onRejected = {}) {
  auto promise = Promise<Result>::pending();
  const auto reject = [promise, onRejected = std::move(onRejected)](const std::exception_ptr& error) {
    if (onRejected) {
      onRejected();
    }
    promise.reject(error);
  };
  try {
    auto run = [promise, reject, cancellation, operation = std::forward<Operation>(operation)]() mutable {
      std::optional<Result> result;
      std::exception_ptr error;
      try {
        result.emplace(operation());
      } catch (...) {
        error = std::current_exception();
      }
      if (cancellation && !cancellation->finish()) {
        error = std::make_exception_ptr(SQLiteException::Cancelled());
      }
      if (error) {
        reject(error);
        return;
      }
      // Resolving may dispatch to JavaScript and throw after the native promise
      // has settled. Do not try to reject that same promise again.
      try {
        promise.resolve(std::move(*result));
      } catch (...) {
        if (promise.isPending()) {
          reject(std::current_exception());
          return;
        }
        throw;
      }
    };
    if (cancellation) {
      connection->enqueueAsync(std::move(run), cancellation,
                               [reject] { reject(std::make_exception_ptr(SQLiteException::Cancelled())); });
    } else {
      connection->enqueueAsync(std::move(run));
    }
  } catch (...) {
    if (promise.isPending()) {
      reject(std::current_exception());
    }
  }
  return promise;
}

} // namespace margelo::nitro::nitrosqlite
