#pragma once

#include "SQLiteException.hpp"
#include "sqlite/sqlite3.h"
#include <atomic>
#include <functional>
#include <mutex>
#include <utility>

namespace margelo::nitro::nitrosqlite {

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

  /** Remove a queued job, or interrupt this operation's live SQLite handle. */
  void cancel() {
    std::function<void()> removeFromQueue;
    {
      std::lock_guard lock(_mutex);
      if (_state != State::Pending) {
        return;
      }
      _state = State::Cancelled;
      if (_activeDatabase != nullptr) {
        sqlite3_interrupt(_activeDatabase);
      }
      removeFromQueue = std::move(_removeFromQueue);
    }
    if (removeFromQueue) {
      removeFromQueue();
    }
  }

  /** Commit the operation's result or error once. Returns false if already finished or cancelled. */
  bool finish() {
    std::lock_guard lock(_mutex);
    if (_state != State::Pending) {
      return false;
    }
    _state = State::Finished;
    _removeFromQueue = nullptr;
    return true;
  }

  /** Whether cancellation won against completion. */
  bool isCancelled() const noexcept {
    return _state.load() == State::Cancelled;
  }

  /** Throw the operation-specific error if cancelled. */
  void throwIfCancelled() const {
    if (isCancelled()) {
      throw SQLiteException::Cancelled();
    }
  }

  /** Enable interrupts once the worker has started a statement on @p database. The
   * caller holds the connection lock until deactivate() has returned.
   */
  void activate(sqlite3* database) {
    std::lock_guard lock(_mutex);
    throwIfCancelled();
    _activeDatabase = database;
  }

  /** Wait for any concurrent interrupt and clear the handle before it can close. */
  void deactivate() {
    std::lock_guard lock(_mutex);
    _activeDatabase = nullptr;
  }

private:
  enum class State { Pending, Cancelled, Finished };
  std::atomic<State> _state = State::Pending;
  std::mutex _mutex;
  bool _isSubmitted = false;
  sqlite3* _activeDatabase = nullptr;
  std::function<void()> _removeFromQueue;
};

} // namespace margelo::nitro::nitrosqlite
