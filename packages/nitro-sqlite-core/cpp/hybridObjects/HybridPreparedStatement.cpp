#include "HybridPreparedStatement.hpp"
#include "SQLiteConnectionOperation.hpp"
#include <NitroModules/ArrayBuffer.hpp>

namespace margelo::nitro::nitrosqlite {

namespace {

  std::optional<SQLiteQueryParams> copyArrayBufferParamsForBackground(const std::optional<SQLiteQueryParams>& params) {
    if (!params) {
      return std::nullopt;
    }

    SQLiteQueryParams copiedParams;
    copiedParams.reserve(params->size());

    for (const auto& value : *params) {
      if (value && std::holds_alternative<ArrayBuffer>(*value)) {
        copiedParams.push_back(ArrayBuffer::copy(std::get<ArrayBuffer>(*value)));
      } else {
        copiedParams.push_back(value);
      }
    }

    return copiedParams;
  }

} // namespace

HybridPreparedStatement::HybridPreparedStatement(std::shared_ptr<SQLitePreparedStatement> statement) : _statement(std::move(statement)) {}

NativeQueryResult HybridPreparedStatement::execute(const std::optional<SQLiteQueryParams>& params) {
  return _statement->execute(params, SQLiteExecutionMode::Synchronous);
}

Promise<NativeQueryResult> HybridPreparedStatement::executeAsync(const std::optional<SQLiteQueryParams>& params) {
  auto copiedParams = copyArrayBufferParamsForBackground(params);
  const auto statement = _statement;
  return enqueueConnectionOperation<NativeQueryResult>(statement->connection(), [statement, copiedParams = std::move(copiedParams)]() {
    return statement->execute(copiedParams, SQLiteExecutionMode::Asynchronous);
  });
}

NativeRawQueryResult HybridPreparedStatement::executeRaw(const std::optional<SQLiteQueryParams>& params) {
  return _statement->executeRaw(params);
}

NativeLazyQueryResult HybridPreparedStatement::executeLazy(const std::optional<SQLiteQueryParams>& params) {
  return _statement->executeLazy(params);
}

Promise<NativeLazyQueryResult> HybridPreparedStatement::executeLazyAsync(const std::optional<SQLiteQueryParams>& params) {
  const auto copiedParams = copyArrayBufferParamsForBackground(params);
  const auto statement = _statement;
  return enqueueConnectionOperation<NativeLazyQueryResult>(statement->connection(),
                                                           [statement, copiedParams]() { return statement->executeLazy(copiedParams); });
}

Promise<NativeRawQueryResult> HybridPreparedStatement::executeRawAsync(const std::optional<SQLiteQueryParams>& params) {
  const auto copiedParams = copyArrayBufferParamsForBackground(params);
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
