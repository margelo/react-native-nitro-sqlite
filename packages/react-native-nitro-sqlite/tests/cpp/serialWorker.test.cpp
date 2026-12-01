#include "SQLiteDatabaseConnections.hpp"
#include "SQLiteReadCancellation.hpp"
#include <atomic>
#include <chrono>
#include <condition_variable>
#include <future>
#include <iostream>
#include <memory>
#include <mutex>
#include <stdexcept>
#include <string>
#include <thread>
#include <vector>

using margelo::nitro::nitrosqlite::SerialWorker;
using margelo::nitro::nitrosqlite::SQLiteConnection;
using margelo::nitro::nitrosqlite::SQLiteOperationCancellation;
using margelo::nitro::nitrosqlite::SQLiteReadCancellationScope;

namespace {

void expect(bool condition, const std::string& message) {
  if (!condition) {
    throw std::runtime_error(message);
  }
}

// Holds the worker from inside its own operation and signals once that reference is gone.
struct LastReference {
  std::shared_ptr<SerialWorker> worker;
  std::promise<void> released;

  ~LastReference() {
    worker.reset();
    released.set_value();
  }
};

void testQueuedCancellation() {
  SerialWorker worker("cancellation");
  std::promise<void> release;
  auto gate = release.get_future();
  worker.enqueue([&] { gate.wait(); });

  auto cancellation = std::make_shared<SQLiteOperationCancellation>();
  std::weak_ptr<int> queuedCapture;
  std::atomic<bool> didRun = false;
  std::atomic<bool> rejected = false;
  {
    auto capture = std::make_shared<int>(1);
    queuedCapture = capture;
    worker.enqueue([capture, &didRun] { didRun = true; }, cancellation, [&] { rejected = true; });
    cancellation->cancel();
  }
  const bool wasRejectedWhileQueued = rejected;
  const bool wasRemoved = queuedCapture.expired();

  auto cancelledBeforeEnqueue = std::make_shared<SQLiteOperationCancellation>();
  cancelledBeforeEnqueue->cancel();
  std::atomic<bool> rejectedBeforeEnqueue = false;
  worker.enqueue([&] { didRun = true; }, cancelledBeforeEnqueue, [&] { rejectedBeforeEnqueue = true; });

  std::promise<int> following;
  auto result = following.get_future();
  worker.enqueue([&] { following.set_value(42); });
  release.set_value();
  expect(result.get() == 42, "a later job must still run");
  expect(wasRejectedWhileQueued, "queued cancellation must settle while the older job is still blocked");
  expect(wasRemoved, "the native FIFO must release captures from removed jobs");
  expect(rejectedBeforeEnqueue, "an already cancelled operation must never enter the native FIFO");
  expect(!didRun, "neither cancelled job should run");
}

void testActiveCancellation(bool closeWhileRunning) {
  sqlite3* database = nullptr;
  expect(sqlite3_open(":memory:", &database) == SQLITE_OK, "open SQLite");
  SQLiteConnection connection("active", ":memory:", false, database);

  struct Gate {
    std::promise<void> started;
    std::future<void> release;
  };
  std::promise<void> release;
  Gate gate{.started = {}, .release = release.get_future()};
  auto started = gate.started.get_future();
  expect(sqlite3_create_function_v2(
             database, "wait_for_abort", 0, SQLITE_UTF8, &gate,
             [](sqlite3_context* context, int, sqlite3_value**) {
               auto& gate = *static_cast<Gate*>(sqlite3_user_data(context));
               gate.started.set_value();
               gate.release.wait();
               sqlite3_result_int(context, 1);
             },
             nullptr, nullptr, nullptr) == SQLITE_OK,
         "register test function");

  auto cancellation = std::make_shared<SQLiteOperationCancellation>();
  std::promise<int> interrupted;
  auto result = interrupted.get_future();
  connection.enqueueAsync(
      [&] {
        std::lock_guard lock(connection.mutex);
        SQLiteReadCancellationScope read(connection, cancellation.get());
        interrupted.set_value(sqlite3_exec(database,
                                           "WITH RECURSIVE t(x) AS (SELECT wait_for_abort() UNION ALL "
                                           "SELECT x+1 FROM t WHERE x<100000000) SELECT sum(x) FROM t",
                                           nullptr, nullptr, nullptr));
      },
      cancellation, [&] { interrupted.set_value(SQLITE_ABORT); });
  const auto wasActive = started.wait_for(std::chrono::seconds(5)) == std::future_status::ready;
  std::future<void> closed;
  if (closeWhileRunning) {
    closed = std::async(std::launch::async, [&] { connection.close(); });
  }
  cancellation->cancel();
  release.set_value();
  const int status = result.get();
  expect(wasActive && status == SQLITE_INTERRUPT, "an active read must stop inside SQLite");
  expect(!cancellation->finish(), "a cancelled operation cannot publish a result");
  if (closeWhileRunning) {
    closed.get();
    cancellation->cancel();
    expect(connection.database == nullptr, "the handle can close while cancellation is in flight");
    return;
  }

  auto completed = std::make_shared<SQLiteOperationCancellation>();
  expect(completed->finish(), "an uncancelled operation can publish its result");
  completed->cancel();
  expect(!completed->isCancelled(), "a late cancellation cannot change the completed result");

  std::promise<int> nextRead;
  auto nextReadResult = nextRead.get_future();
  connection.enqueueAsync([&] {
    std::lock_guard lock(connection.mutex);
    SQLiteOperationCancellation nextCancellation;
    SQLiteReadCancellationScope scope(connection, &nextCancellation);
    nextRead.set_value(sqlite3_exec(database, "SELECT 43", nullptr, nullptr, nullptr));
  });
  expect(nextReadResult.get() == SQLITE_OK, "an immediate second cancellable read must clear the previous interrupt");

  std::promise<int> following;
  auto next = following.get_future();
  connection.enqueueAsync([&] {
    std::lock_guard lock(connection.mutex);
    following.set_value(sqlite3_exec(database, "CREATE TABLE later(value); INSERT INTO later VALUES (42)", nullptr, nullptr, nullptr));
  });
  expect(next.get() == SQLITE_OK, "a later job must run with the default authorization policy");
  connection.close();
  cancellation->cancel();
}

void testCancellationBeforeFirstStep() {
  sqlite3* database = nullptr;
  expect(sqlite3_open(":memory:", &database) == SQLITE_OK, "open SQLite");
  SQLiteConnection connection("before-step", ":memory:", false, database);
  std::lock_guard lock(connection.mutex);
  SQLiteOperationCancellation cancellation;
  {
    SQLiteReadCancellationScope read(connection, &cancellation);
    sqlite3_stmt* statement = nullptr;
    expect(sqlite3_prepare_v2(database, "SELECT 42", -1, &statement, nullptr) == SQLITE_OK, "prepare the read");
    const std::unique_ptr<sqlite3_stmt, decltype(&sqlite3_finalize)> prepared(statement, sqlite3_finalize);
    cancellation.cancel();
    expect(sqlite3_step(prepared.get()) == SQLITE_INTERRUPT, "an interrupt before the first step must reach the read");
  }
  expect(sqlite3_exec(database, "SELECT 43", nullptr, nullptr, nullptr) == SQLITE_OK, "the next statement must clear the interrupt");
}

void testThrowingCancellationCallback() {
  SerialWorker worker("throwing-cancellation");
  std::promise<void> release;
  auto gate = release.get_future();
  worker.enqueue([&] { gate.wait(); });
  std::atomic<int> settlements = 0;
  auto token = std::make_shared<SQLiteOperationCancellation>();
  worker.enqueue([] { throw std::runtime_error("cancelled job ran"); }, token,
                 [&] {
                   settlements++;
                   throw std::runtime_error("expected cancellation callback failure");
                 });
  token->cancel();
  token->cancel();
  auto alreadyCancelled = std::make_shared<SQLiteOperationCancellation>();
  alreadyCancelled->cancel();
  worker.enqueue([] {}, alreadyCancelled,
                 [&] {
                   settlements++;
                   throw 42;
                 });
  std::promise<void> done;
  worker.enqueue([&] { done.set_value(); });
  release.set_value();
  done.get_future().get();
  expect(settlements == 2, "throwing cancellation callbacks settle once and do not escape");
  SQLiteOperationCancellation completed;
  expect(completed.finish(), "first completion wins");
  expect(!completed.finish(), "a completed token cannot settle again");
}

} // namespace

int main() {
  try {
    testQueuedCancellation();
    testThrowingCancellationCallback();
    testActiveCancellation(false);
    testActiveCancellation(true);
    testCancellationBeforeFirstStep();
    {
      SerialWorker worker("fifo");
      std::mutex mutex;
      std::vector<int> order;
      std::thread::id workerThread;
      std::promise<void> done;
      for (int i = 0; i < 100; i++) {
        worker.enqueue([&, i] {
          std::lock_guard lock(mutex);
          order.push_back(i);
          workerThread = std::this_thread::get_id();
        });
      }
      worker.enqueue([] { throw std::runtime_error("expected failure"); });
      worker.enqueue([&] { done.set_value(); });
      expect(done.get_future().wait_for(std::chrono::seconds(5)) == std::future_status::ready,
             "operations after a throwing operation must still run");
      std::lock_guard lock(mutex);
      expect(order.size() == 100, "every operation must run");
      for (int i = 0; i < 100; i++) {
        expect(order[i] == i, "operations must run in submission order");
      }
      expect(workerThread != std::this_thread::get_id(), "operations must run off the submitting thread");
    }

    {
      // Destroying the worker must run the operations it still holds before the thread stops.
      std::atomic<int> completed = 0;
      {
        SerialWorker worker("drain");
        for (int i = 0; i < 50; i++) {
          worker.enqueue([&] {
            std::this_thread::sleep_for(std::chrono::microseconds(100));
            completed++;
          });
        }
      }
      expect(completed == 50, "destruction must drain queued operations");
    }

    {
      // The last reference to a worker may be dropped by one of its own operations.
      std::mutex gateMutex;
      std::condition_variable gate;
      bool open = false;
      auto worker = std::make_shared<SerialWorker>("self-release");
      auto reference = std::make_shared<LastReference>();
      reference->worker = worker;
      auto releasedFuture = reference->released.get_future();
      worker->enqueue([reference = std::move(reference), &gateMutex, &gate, &open] {
        std::unique_lock lock(gateMutex);
        gate.wait(lock, [&] { return open; });
      });
      worker.reset();
      {
        std::lock_guard lock(gateMutex);
        open = true;
      }
      gate.notify_one();
      expect(releasedFuture.wait_for(std::chrono::seconds(5)) == std::future_status::ready,
             "a worker released by its own operation must not deadlock");
    }

    std::cout << "[PASS] serial worker order, cancellation, failures, draining and self-release\n";
    return 0;
  } catch (const std::exception& error) {
    std::cerr << "[FAIL] " << error.what() << '\n';
    return 1;
  }
}
