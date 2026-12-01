#pragma once

#include "../SQLiteOperationCancellation.hpp"
#include "HybridReadCancellationSpec.hpp"

namespace margelo::nitro::nitrosqlite {

/** The native token created by NitroSQLite for one asynchronous read. */
class HybridReadCancellation final : public HybridReadCancellationSpec {
public:
  HybridReadCancellation() : HybridObject(TAG) {}

  /** Request cancellation without accessing the connection's SQLite handle. */
  void cancel() override {
    state->cancel();
  }

  const std::shared_ptr<SQLiteOperationCancellation> state = std::make_shared<SQLiteOperationCancellation>();
};

inline std::shared_ptr<SQLiteOperationCancellation>
getReadCancellation(const std::optional<std::shared_ptr<HybridReadCancellationSpec>>& cancellation) {
  if (!cancellation) {
    return nullptr;
  }
  const auto nativeCancellation = std::dynamic_pointer_cast<HybridReadCancellation>(*cancellation);
  if (!nativeCancellation) {
    throw SQLiteException::SqlExecution("Expected a read cancellation token created by NitroSQLite");
  }
  return nativeCancellation->state;
}

} // namespace margelo::nitro::nitrosqlite
