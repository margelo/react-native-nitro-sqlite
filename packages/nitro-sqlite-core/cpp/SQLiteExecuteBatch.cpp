/**
 * SQL Batch execution implementation using default sqliteBridge implementation
 */
#include "SQLiteExecuteBatch.hpp"
#include "SQLiteException.hpp"
#include "SQLiteOperations.hpp"
#include <utility>

namespace margelo::nitro::nitrosqlite {

std::vector<BatchQuery> batchParamsToCommands(const std::vector<BatchQueryCommand>& batchParams) {
  auto commands = std::vector<BatchQuery>();
  commands.reserve(batchParams.size());

  for (const auto& command : batchParams) {
    BatchQuery groupedCommand{command.query, {}};
    if (command.params) {
      using ParameterSets = std::vector<SQLiteQueryBindings>;
      if (const auto* sets = std::get_if<ParameterSets>(&*command.params)) {
        groupedCommand.parameterSets = *sets;
      } else {
        const auto& bindings = std::get<SQLiteQueryBindings>(*command.params);
        const auto* positional = std::get_if<SQLiteQueryParams>(&bindings);
        if (positional == nullptr || !positional->empty()) {
          groupedCommand.parameterSets.push_back(bindings);
        }
      }
    } else {
      groupedCommand.parameterSets.emplace_back();
    }
    if (!groupedCommand.parameterSets.empty()) {
      commands.push_back(std::move(groupedCommand));
    }
  }

  return commands;
}

SQLiteOperationResult sqliteExecuteBatch(const SQLiteConnectionPtr& connection, const std::vector<BatchQuery>& commands) {
  std::lock_guard lock(connection->mutex);
  if (commands.empty()) {
    throw SQLiteException(SQLiteExceptionType::NoBatchCommandsProvided, "No SQL batch commands provided");
  }

  try {
    int rowsAffected = 0;
    int commandCount = 0;
    sqliteExecuteCommand(connection, "BEGIN EXCLUSIVE TRANSACTION");
    for (const auto& command : commands) {
      auto result = sqliteExecuteCommandGroup(connection, command.sql, command.parameterSets);
      rowsAffected += result.rowsAffected;
      commandCount += result.commands;
    }

    sqliteExecuteCommand(connection, "COMMIT");
    return {
        .rowsAffected = rowsAffected,
        .commands = commandCount,
    };
  } catch (...) {
    // Roll back exactly once; a failed ROLLBACK must not mask the original error.
    try {
      sqliteExecuteCommand(connection, "ROLLBACK");
    } catch (...) {
      // ignore — surface the original error below
    }
    throw;
  }
}

} // namespace margelo::nitro::nitrosqlite
