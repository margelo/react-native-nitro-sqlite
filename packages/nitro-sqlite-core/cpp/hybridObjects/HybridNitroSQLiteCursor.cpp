#include "HybridNitroSQLiteCursor.hpp"
#include "../SQLiteException.hpp"
#include "../SQLiteOperations.hpp"
#include "SQLiteConnectionOperation.hpp"

namespace margelo::nitro::nitrosqlite {

HybridNitroSQLiteCursor::HybridNitroSQLiteCursor(std::shared_ptr<SQLiteReadCursor> cursor)
    : HybridObject(TAG), _cursor(std::move(cursor)), _reader(_cursor->connection()) {}

std::shared_ptr<Promise<NitroSQLiteCursorPage>> HybridNitroSQLiteCursor::readPage() {
  std::lock_guard lock(_submissionMutex);
  const auto reader = _reader.lock();
  if (_closePromise || !reader) {
    throw SQLiteException::SqlExecution("The query cursor is closed");
  }
  if (const auto pending = _pendingRead.lock(); pending && pending->isPending()) {
    throw SQLiteException::SqlExecution("A cursor page is already pending");
  }

  auto promise = enqueueConnectionOperation<NitroSQLiteCursorPage>(reader, [cursor = _cursor, reader] {
    // Keep the worker available for close until this request has settled.
    (void)reader;
    try {
      return sqliteReadCursorPage(*cursor);
    } catch (...) {
      cursor->close();
      throw;
    }
  });
  _pendingRead = promise;
  return promise;
}

std::shared_ptr<Promise<void>> HybridNitroSQLiteCursor::close() {
  std::lock_guard lock(_submissionMutex);
  if (!_closePromise || _closePromise->isRejected()) {
    if (const auto reader = _reader.lock()) {
      _closePromise = enqueueConnectionOperation<void>(reader, [cursor = _cursor] { cursor->close(); });
    } else {
      _closePromise = Promise<void>::resolved();
    }
  }
  return _closePromise;
}

size_t HybridNitroSQLiteCursor::getExternalMemorySize() noexcept {
  return sizeof(*this) + _cursor->getExternalMemorySize();
}

} // namespace margelo::nitro::nitrosqlite
