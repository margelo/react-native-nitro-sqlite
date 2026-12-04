#pragma once

#include "../SQLiteReadCursor.hpp"
#include <NitroModules/JSIConverter.hpp>
#include <NitroSQLite/HybridNitroSQLiteCursorSpec.hpp>
#include <mutex>
#include <unordered_map>

namespace margelo::nitro::nitrosqlite {

/** Schedules cursor operations on its reader's worker and retains pending work through disposal. */
class HybridNitroSQLiteCursor final : public HybridNitroSQLiteCursorSpec {
public:
  /** Wrap a prepared cursor for JavaScript. */
  explicit HybridNitroSQLiteCursor(std::shared_ptr<SQLiteReadCursor> cursor);

  /** Read one page. Reject overlapping reads and reads after close or exhaustion. */
  Promise<NitroSQLiteCursorPage> readPage() override;
  /** Close after any pending page. Repeated calls wait for the same cleanup. */
  Promise<void> close() override;
  /** Report the cursor and its reader's sampled native allocations to the JavaScript GC. */
  size_t getExternalMemorySize() noexcept override;

protected:
  const std::shared_ptr<const HybridClass>& getHybridClass() override;

private:
  struct Class {
    using Base = HybridNitroSQLiteCursorSpec::Class;
    static constexpr const char* name = "NitroSQLiteCursor";
    static const std::shared_ptr<const HybridClass>& get();
  };

private:
  jsi::Value readPageRaw(jsi::Runtime& runtime, const jsi::Value& thisArg, const jsi::Value* args, size_t count);
  jsi::Value closeRaw(jsi::Runtime& runtime, const jsi::Value& thisArg, const jsi::Value* args, size_t count);
  jsi::Value refreshMemoryOnSettlement(jsi::Runtime& runtime, const jsi::Value& thisArg, jsi::Value promise);

  std::shared_ptr<SQLiteReadCursor> _cursor;
  std::weak_ptr<SQLiteConnection> _reader;
  std::mutex _submissionMutex;
  std::weak_ptr<Promise<NitroSQLiteCursorPage>> _pendingRead;
  std::optional<Promise<void>> _closePromise;
  std::unordered_map<jsi::Runtime*, BorrowingReference<jsi::WeakObject>> _settlementWrappers;
};

} // namespace margelo::nitro::nitrosqlite
