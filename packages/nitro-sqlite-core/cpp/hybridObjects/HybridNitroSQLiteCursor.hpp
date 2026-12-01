#pragma once

#include "../SQLiteReadCursor.hpp"
#include "HybridNitroSQLiteCursorSpec.hpp"
#include <mutex>

namespace margelo::nitro::nitrosqlite {

/** Schedules cursor operations on its reader's worker and retains pending work through disposal. */
class HybridNitroSQLiteCursor final : public HybridNitroSQLiteCursorSpec {
public:
  /** Wrap a prepared cursor for JavaScript. */
  explicit HybridNitroSQLiteCursor(std::shared_ptr<SQLiteReadCursor> cursor);

  /** Read one page. Reject overlapping reads and reads after close or exhaustion. */
  std::shared_ptr<Promise<NitroSQLiteCursorPage>> readPage() override;
  /** Close after any pending page. Repeated calls wait for the same cleanup. */
  std::shared_ptr<Promise<void>> close() override;
  /** Report the cursor and its reader's sampled native allocations to the JavaScript GC. */
  size_t getExternalMemorySize() noexcept override;

private:
  std::shared_ptr<SQLiteReadCursor> _cursor;
  std::weak_ptr<SQLiteConnection> _reader;
  std::mutex _submissionMutex;
  std::weak_ptr<Promise<NitroSQLiteCursorPage>> _pendingRead;
  std::shared_ptr<Promise<void>> _closePromise;
};

} // namespace margelo::nitro::nitrosqlite
