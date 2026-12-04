#include "HybridPreparedStatement.hpp"
#include "SQLiteBackgroundBindings.hpp"
#include "SQLiteConnectionOperation.hpp"

namespace margelo::nitro::nitrosqlite {

HybridPreparedStatement::HybridPreparedStatement(std::shared_ptr<SQLitePreparedStatement> statement) : _statement(std::move(statement)) {}

NativeQueryResult HybridPreparedStatement::execute(const std::optional<SQLiteQueryBindings>& params) {
  return _statement->execute(params, SQLiteExecutionMode::Synchronous);
}

Promise<NativeQueryResult> HybridPreparedStatement::executeAsync(const std::optional<SQLiteQueryBindings>& params) {
  auto copiedParams = copyArrayBufferParamsForBackground(params);
  const auto statement = _statement;
  return enqueueConnectionOperation<NativeQueryResult>(statement->connection(), [statement, copiedParams = std::move(copiedParams)]() {
    return statement->execute(copiedParams, SQLiteExecutionMode::Asynchronous);
  });
}

NativeRawQueryResult HybridPreparedStatement::executeRaw(const std::optional<SQLiteQueryBindings>& params) {
  return _statement->executeRaw(params);
}

Promise<NativeRawQueryResult> HybridPreparedStatement::executeRawAsync(const std::optional<SQLiteQueryBindings>& params) {
  auto copiedParams = copyArrayBufferParamsForBackground(params);
  const auto statement = _statement;
  return enqueueConnectionOperation<NativeRawQueryResult>(
      statement->connection(), [statement, copiedParams = std::move(copiedParams)]() { return statement->executeRaw(copiedParams); });
}

void HybridPreparedStatement::finalize() {
  _statement->finalize();
}

bool HybridPreparedStatement::getIsFinalized() {
  return _statement->isFinalized();
}

size_t HybridPreparedStatement::getExternalMemorySize() noexcept {
  return sizeof(*this) + _statement->getExternalMemorySize();
}

} // namespace margelo::nitro::nitrosqlite
