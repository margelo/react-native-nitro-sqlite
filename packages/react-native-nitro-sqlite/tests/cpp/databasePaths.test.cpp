#include "NitroSQLiteImportSqlFile.hpp"
#include "NitroSQLiteOperations.hpp"
#include "NitroSQLiteUtils.hpp"
#include <chrono>
#include <filesystem>
#include <fstream>
#include <iostream>
#include <stdexcept>

using namespace margelo::nitro::rnnitrosqlite;
namespace fs = std::filesystem;

int main() {
  const auto root =
      fs::temp_directory_path() / ("nitro-paths-" + std::to_string(std::chrono::steady_clock::now().time_since_epoch().count()));
  DatabaseConnections connections;
  try {
    const auto directory = root / pathFromUtf8("数据's files");
    const auto docPath = pathToUtf8(directory);
    const std::string attachedName = "café's.sqlite";
    sqliteOpenDb(connections, "main.sqlite", docPath, false, std::nullopt);
    const auto main = connections.get("main.sqlite");
    sqliteAttachDb(main, docPath, attachedName, "my \"quoted\" alias");
    sqliteExecuteCommand(main, R"sql(CREATE TABLE "my ""quoted"" alias".item (value INTEGER))sql");
    sqliteExecuteCommand(main, R"sql(INSERT INTO "my ""quoted"" alias".item VALUES (42))sql");
    sqliteDetachDb(main, "my \"quoted\" alias");
    if (!fs::exists(directory / pathFromUtf8(attachedName)))
      throw std::runtime_error("attachment used the wrong UTF-8 filename");
    sqliteOpenDb(connections, attachedName, docPath, false, std::nullopt);
    const auto attached = connections.get(attachedName);
    auto result = sqliteExecuteRaw(attached, "SELECT value FROM item", std::nullopt);
    if (std::get<double>(*result.rows.data->rows.at(0).at(0)) != 42)
      throw std::runtime_error("attached writes were not saved");
    const auto sqlFile = directory / pathFromUtf8("导入's.sql");
    {
      std::ofstream file(sqlFile);
      file << "INSERT INTO item VALUES (7)\n";
    }
    if (importSqlFile(attached, pathToUtf8(sqlFile)).rowsAffected != 1)
      throw std::runtime_error("UTF-8 SQL file import failed");
    connections.closeAll();
    fs::remove_all(root);
    std::cout << "[PASS] Unicode and quoted attachment paths, aliases, detach and SQL import\n";
    return 0;
  } catch (const std::exception& error) {
    connections.closeAll();
    fs::remove_all(root);
    std::cerr << "[FAIL] " << error.what() << '\n';
    return 1;
  }
}
