#include "SQLiteException.hpp"
#include "SQLiteOperationCancellation.hpp"
#include "SQLiteOperations.hpp"
#include <iostream>
#include <stdexcept>

using namespace margelo::nitro::rnnitrosqlite;

int main() {
  try {
    for (const bool retry : {false, true}) {
      sqlite3* database = nullptr;
      if (sqlite3_open(":memory:", &database) != SQLITE_OK)
        throw std::runtime_error("open SQLite");
      auto connection = std::make_shared<SQLiteConnection>("cached-rejection", ":memory:", false, database);
      sqliteExecuteCommand(connection, "CREATE TABLE notes(value)");
      const std::string write = "INSERT INTO notes VALUES(1)";
      sqliteExecuteRaw(connection, write, std::nullopt);
      SQLiteOperationCancellation cancellation;
      bool rejected = false;
      try {
        sqliteExecuteRaw(connection, write, std::nullopt, false, &cancellation);
      } catch (const SQLiteException& error) {
        rejected = std::string(error.what()).find("read-only") != std::string::npos;
      }
      if (!rejected)
        throw std::runtime_error("cached writes must be rejected as cancellable reads");
      if (retry)
        sqliteExecuteRaw(connection, write, std::nullopt);
      sqlite3_stmt* count = nullptr;
      sqlite3_prepare_v2(database, "SELECT count(*) FROM notes", -1, &count, nullptr);
      const bool correct = sqlite3_step(count) == SQLITE_ROW && sqlite3_column_int(count, 0) == (retry ? 2 : 1);
      sqlite3_finalize(count);
      if (!correct)
        throw std::runtime_error("rejection must not execute the write or prevent retry");
      connection.reset();
    }
    std::cout << "[PASS] cached read rejection, retry and connection cleanup\n";
  } catch (const std::exception& error) {
    std::cerr << "[FAIL] " << error.what() << '\n';
    return 1;
  }
}
