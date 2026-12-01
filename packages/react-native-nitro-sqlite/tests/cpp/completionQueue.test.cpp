#include "SQLiteCompletionQueue.hpp"
#include <cassert>
#include <deque>
#include <memory>
#include <numeric>
#include <vector>

using margelo::nitro::rnnitrosqlite::SQLiteCompletionQueue;

int main() {
  const auto queue = std::make_shared<SQLiteCompletionQueue>();
  const auto runtime = std::make_shared<int>(0);
  std::deque<SQLiteCompletionQueue::Job> jobs;
  std::vector<int> delivered;
  const auto dispatch = [&](auto job) { jobs.push_back(std::move(job)); };
  const auto post = [&](int value) { queue->post(runtime, [&, value] { delivered.push_back(value); }, dispatch); };
  const auto runNext = [&] {
    auto job = std::move(jobs.front());
    jobs.pop_front();
    job();
  };

  post(0);
  assert(jobs.size() == 1 && delivered.empty());
  for (int value = 1; value < 32; ++value) {
    post(value);
  }
  assert(jobs.size() == 2);
  runNext();
  assert(delivered.size() == 16);
  runNext();
  std::vector<int> expected(32);
  std::iota(expected.begin(), expected.end(), 0);
  assert(delivered == expected);

  delivered.clear();
  post(1);
  queue->postUnbatched([&] { dispatch([&] { delivered.push_back(2); }); });
  post(3);
  assert(jobs.size() == 3);
  while (!jobs.empty()) {
    runNext();
  }
  assert((delivered == std::vector{1, 2, 3}));

  queue->post(runtime, [&] { post(4); }, dispatch);
  runNext();
  assert(jobs.size() == 1 && delivered.size() == 3);
  runNext();
  assert(delivered.back() == 4);

  auto expiredRuntime = std::make_shared<int>(0);
  queue->post(expiredRuntime, [] { assert(false && "Ran a completion after runtime teardown"); }, dispatch);
  post(5);
  assert(jobs.size() == 2);
  expiredRuntime.reset();
  runNext();
  runNext();
  assert((delivered == std::vector{1, 2, 3, 4, 5}));
}
