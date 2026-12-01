#pragma once

#include "../SQLiteCompletionQueue.hpp"
#include "../SQLiteLogs.hpp"
#include "../SQLiteQueryResults.hpp"
#include <NitroModules/Callback.hpp>
#include <NitroModules/Promise.hpp>
#include <NitroModules/ThreadPool.hpp>
#include <chrono>
#include <exception>
#include <functional>
#include <memory>
#include <mutex>
#include <optional>
#include <queue>
#include <utility>

namespace margelo::nitro::rnnitrosqlite {

using RowBatchHandler = Callback<void(double, SQLiteQueryResults)>;

/** Hands one query's row batches to the JS thread one at a time. The next batch is posted only after
 * JavaScript has handled the previous one, so frames and other JS work can run between batches even
 * when SQLite reads rows faster than JavaScript converts them (#497). The worker never waits.
 */
class RowBatchSender final : public std::enable_shared_from_this<RowBatchSender> {
public:
  RowBatchSender(RowBatchHandler handler, double rowBatchId, std::chrono::steady_clock::time_point submittedAt,
                 std::shared_ptr<SQLiteCompletionQueue> completionQueue)
      : _handler(std::move(handler)), _rowBatchId(rowBatchId), _completionQueue(std::move(completionQueue)), _lastYield(submittedAt) {}

  void send(SQLiteQueryResults rows) {
    std::unique_lock lock(_mutex);
    if (_isCancelled) {
      return;
    }
    if (_isBatchInFlight) {
      _waitingBatches.push(std::move(rows));
      return;
    }
    _isBatchInFlight = true;
    post(std::move(rows), std::move(lock));
  }

  /** Drops the batches that were not posted yet, and every later one. */
  void cancel() {
    std::lock_guard lock(_mutex);
    _isCancelled = true;
    _waitingBatches = {};
  }

private:
  void post(SQLiteQueryResults rows, std::unique_lock<std::mutex> lock) {
    std::optional<Promise<void>> handled;
    try {
      handled.emplace(_completionQueue->postUnbatched([&] { return _handler.callAsync(_rowBatchId, std::move(rows)); }));
    } catch (const std::exception& error) {
      // The JS runtime is gone, so nothing can receive the rest of the rows.
      LOGE("Could not hand rows to JavaScript: %s", error.what());
      _isCancelled = true;
      _waitingBatches = {};
      return;
    }
    // Submission must finish before cancel() returns. Attaching a listener can
    // call it inline if the dispatched callback has already finished.
    lock.unlock();
    isAttachingListeners = true;
    handled->addOnResolvedListener([self = shared_from_this()]() { self->onBatchHandled(); });
    handled->addOnRejectedListener([self = shared_from_this()](const std::exception_ptr&) { self->onBatchHandled(); });
    isAttachingListeners = false;
  }

  // Usually runs on the JS thread right after the handler returned.
  void onBatchHandled() {
    // React Native's scheduler runs queued tasks until its queue is empty, and iOS delivers frame
    // callbacks to the JS thread outside that queue. Every few milliseconds, the next batch is
    // posted from another thread instead, so the queue can drain and the JS thread takes a frame.
    // The same hop avoids recursion when the batch was handled before its listener was attached.
    const auto now = std::chrono::steady_clock::now();
    const bool shouldYield = isAttachingListeners || now - _lastYield >= kYieldInterval;
    if (!shouldYield) {
      postNext();
      return;
    }
    _lastYield = now;
    ThreadPool::shared().run([self = shared_from_this()]() { self->postNext(); });
  }

  void postNext() {
    std::unique_lock lock(_mutex);
    if (_waitingBatches.empty()) {
      _isBatchInFlight = false;
      return;
    }
    auto next = std::move(_waitingBatches.front());
    _waitingBatches.pop();
    post(std::move(next), std::move(lock));
  }

  // Shorter than a frame at 120 Hz, but long enough that few batches pay for the extra hop.
  static constexpr auto kYieldInterval = std::chrono::milliseconds(4);
  static inline thread_local bool isAttachingListeners = false;

  RowBatchHandler _handler;
  double _rowBatchId;
  std::shared_ptr<SQLiteCompletionQueue> _completionQueue;
  std::mutex _mutex;
  std::queue<SQLiteQueryResults> _waitingBatches;
  bool _isBatchInFlight = false;
  bool _isCancelled = false;
  // Only the thread that handles the batch in flight touches this.
  std::chrono::steady_clock::time_point _lastYield;
};

} // namespace margelo::nitro::rnnitrosqlite
