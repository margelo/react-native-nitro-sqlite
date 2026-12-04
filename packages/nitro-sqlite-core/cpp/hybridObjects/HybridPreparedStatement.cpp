#include "HybridPreparedStatement.hpp"
#include "../SQLiteLogs.hpp"
#include "HybridReadCancellation.hpp"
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

  std::shared_ptr<SQLitePreparedStatement> retainStatement(const std::shared_ptr<SQLitePreparedStatement>& statement,
                                                           const std::shared_ptr<SQLiteOperationCancellation>& token) {
    if (!token) {
      return statement;
    }
    return std::shared_ptr<SQLitePreparedStatement>(statement.get(), [retained = statement, token](SQLitePreparedStatement*) mutable {
      if (!token->isCancelled()) {
        return;
      }
      // Finalization takes the connection mutex. Let the worker release the reference
      // when a cancelled job is removed on the JavaScript thread.
      const auto connection = retained->connection();
      try {
        connection->enqueueAsync([retained = std::move(retained)] {});
      } catch (const std::exception& error) {
        LOGE("Could not defer release of cancelled SQLite statement: %s", error.what());
      }
    });
  }

} // namespace

HybridPreparedStatement::HybridPreparedStatement(std::shared_ptr<SQLitePreparedStatement> statement) : _statement(std::move(statement)) {}

NativeQueryResult HybridPreparedStatement::execute(const std::optional<SQLiteQueryParams>& params) {
  return _statement->execute(params, SQLiteExecutionMode::Synchronous);
}

Promise<NativeQueryResult>
HybridPreparedStatement::executeAsync(const std::optional<SQLiteQueryParams>& params,
                                      const std::optional<std::shared_ptr<HybridReadCancellationSpec>>& cancellation) {
  const auto token = getReadCancellation(cancellation);
  const auto copiedParams = copyArrayBufferParamsForBackground(params);
  const auto statement = retainStatement(_statement, token);

  // The connection's worker keeps executions in call order, so JavaScript can submit several without
  // waiting for each result.
  return enqueueConnectionOperation<NativeQueryResult>(
      statement->connection(),
      [statement, copiedParams, token]() { return statement->execute(copiedParams, SQLiteExecutionMode::Asynchronous, token.get()); },
      token);
}

NativeRawQueryResult HybridPreparedStatement::executeRaw(const std::optional<SQLiteQueryParams>& params) {
  return _statement->executeRaw(params);
}

Promise<NativeRawQueryResult>
HybridPreparedStatement::executeRawAsync(const std::optional<SQLiteQueryParams>& params,
                                         const std::optional<std::shared_ptr<HybridReadCancellationSpec>>& cancellation) {
  const auto token = getReadCancellation(cancellation);
  const auto copiedParams = copyArrayBufferParamsForBackground(params);
  const auto statement = retainStatement(_statement, token);

  return enqueueConnectionOperation<NativeRawQueryResult>(
      statement->connection(), [statement, copiedParams, token]() { return statement->executeRaw(copiedParams, token.get()); }, token);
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
