#pragma once

#include <functional>
#include <memory>
#include <mutex>
#include <utility>
#include <vector>

namespace margelo::nitro::rnnitrosqlite {

// Each job owns a bounded group of completions. A connection only offers its latest
// group to producers, and a group stops accepting work as soon as its job starts.
class SQLiteCompletionQueue final : public std::enable_shared_from_this<SQLiteCompletionQueue> {
public:
  using Job = std::function<void()>;

  template <typename Dispatch>
  void post(const std::shared_ptr<void>& runtime, Job completion, Dispatch&& dispatch) {
    std::shared_ptr<Group> group;
    {
      std::lock_guard lock(_mutex);
      group = _open.lock();
      if (group && !group->runtime.owner_before(runtime) && !runtime.owner_before(group->runtime) &&
          group->rest.size() < kMaxCompletions - 1) {
        group->rest.push_back(std::move(completion));
        return;
      }
      group = std::make_shared<Group>(runtime, std::move(completion), std::vector<Job>{});
      if (_unbatchedDispatches == 0) {
        _open = group;
      }
    }

    dispatch([queue = shared_from_this(), group = std::move(group)] { queue->drain(*group); });
  }

  // Row batches and change notifications keep their own dispatcher jobs. Don't
  // let a completion posted after one of these callbacks join an earlier job.
  template <typename Dispatch>
  decltype(auto) postUnbatched(Dispatch&& dispatch) {
    {
      std::lock_guard lock(_mutex);
      _open.reset();
      ++_unbatchedDispatches;
    }
    struct DispatchScope {
      SQLiteCompletionQueue& queue;
      ~DispatchScope() {
        std::lock_guard lock(queue._mutex);
        --queue._unbatchedDispatches;
      }
    } scope{*this};
    return std::forward<Dispatch>(dispatch)();
  }

private:
  static constexpr size_t kMaxCompletions = 16;

  struct Group {
    std::weak_ptr<void> runtime;
    Job first;
    std::vector<Job> rest;
  };

  void drain(Group& group) {
    {
      std::lock_guard lock(_mutex);
      if (_open.lock().get() == &group) {
        _open.reset();
      }
    }
    if (group.runtime.expired()) {
      return;
    }
    group.first();
    for (auto& completion : group.rest) {
      completion();
    }
  }

  std::mutex _mutex;
  std::weak_ptr<Group> _open;
  size_t _unbatchedDispatches = 0;
};

} // namespace margelo::nitro::rnnitrosqlite
