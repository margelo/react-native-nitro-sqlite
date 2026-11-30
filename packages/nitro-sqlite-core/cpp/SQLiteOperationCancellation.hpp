#pragma once

#include "SQLiteException.hpp"
#include <atomic>
#include <functional>
#include <mutex>
#include <utility>

namespace margelo::nitro::rnnitrosqlite {

/** Single-use cancellation shared by the submitter and the connection's worker. */
class SQLiteOperationCancellation final {
public:
  /** Register the removal callback. Returns false if cancellation already won. */
  bool submit(std::function<void()> removeFromQueue) {
    std::lock_guard lock(_mutex);
    if (_isSubmitted) {
      throw SQLiteException::SqlExecution("A cancellation token can only be used once");
    }
    _isSubmitted = true;
    if (isCancelled()) {
      return false;
    }
    _removeFromQueue = std::move(removeFromQueue);
    return true;
  }

  /** Remove a queued job, or ask the active job to stop at its next cancellation check. */
  void cancel() {
    std::function<void()> removeFromQueue;
    {
      std::lock_guard lock(_mutex);
      if (_state != State::Pending) {
        return;
      }
      _state = State::Cancelled;
      removeFromQueue = std::move(_removeFromQueue);
    }
    if (removeFromQueue) {
      removeFromQueue();
    }
  }

  /** Commit the operation's result or error. Returns false if cancellation won. */
  bool finish() {
    std::lock_guard lock(_mutex);
    if (isCancelled()) {
      return false;
    }
    _state = State::Finished;
    _removeFromQueue = nullptr;
    return true;
  }

  /** Safe to poll from SQLite's progress handler without taking a lock. */
  bool isCancelled() const noexcept {
    return _state.load() == State::Cancelled;
  }

  /** Throw the operation-specific error if cancelled. */
  void throwIfCancelled() const {
    if (isCancelled()) {
      throw SQLiteException::Cancelled();
    }
  }

private:
  enum class State { Pending, Cancelled, Finished };
  std::atomic<State> _state = State::Pending;
  std::mutex _mutex;
  bool _isSubmitted = false;
  std::function<void()> _removeFromQueue;
};

} // namespace margelo::nitro::rnnitrosqlite
