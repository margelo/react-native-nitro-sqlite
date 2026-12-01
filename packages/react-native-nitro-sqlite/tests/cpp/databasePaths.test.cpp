#include "NitroSQLiteImportSqlFile.hpp"
#include "NitroSQLiteOperations.hpp"
#include "NitroSQLiteUtils.hpp"
#include <chrono>
#include <filesystem>
#include <fstream>
#include <iostream>
#include <stdexcept>
#ifndef _WIN32
#include <sys/stat.h>
#endif

using namespace margelo::nitro::rnnitrosqlite;
namespace fs = std::filesystem;

int main() {
  const auto root =
      fs::temp_directory_path() / ("nitro-paths-" + std::to_string(std::chrono::steady_clock::now().time_since_epoch().count()));
  DatabaseConnections connections;
  try {
#ifndef _WIN32
    for (mode_t mask : {mode_t(0), mode_t(0077)}) {
      const auto directory = root / std::to_string(mask) / "nested";
      const auto previous = umask(mask);
      try {
        getWritableDatabasePath("permissions.sqlite", pathToUtf8(directory));
      } catch (...) {
        umask(previous);
        throw;
      }
      umask(previous);
      for (const auto& created : {directory.parent_path(), directory}) {
        const auto permissions = fs::status(created).permissions() & fs::perms::all;
        if (permissions != static_cast<fs::perms>(0755 & ~mask))
          throw std::runtime_error("created database directories must preserve the 0755 permission ceiling and umask");
      }
      fs::permissions(directory, fs::perms::owner_all);
      getWritableDatabasePath("permissions.sqlite", pathToUtf8(directory));
      if ((fs::status(directory).permissions() & fs::perms::all) != fs::perms::owner_all)
        throw std::runtime_error("opening an existing directory must preserve its permissions");
    }
#endif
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
    struct AliasCase {
      const char* attachAlias;
      const char* schema;
      const char* detachAlias;
    };
    const AliasCase aliases[] = {
        {"archive", "archive", "archive"},
        {" \tarchive\r\n\f", "archive", "archive"},
        {" \t数据_2$\r\n\f", "数据_2$", "数据_2$"},
        {" x ", "x", "x"},
        {R"(" archive ")", " archive ", R"(" archive ")"},
        {" sales archive ", " sales archive ", " sales archive "},
        {"sales archive", "sales archive", R"("sales archive")"},
        {R"("sales archive")", "sales archive", "sales archive"},
        {R"("sales ""archive""")", "sales \"archive\"", R"("sales ""archive""")"},
        {"'sales ''archive'''", "sales 'archive'", "'sales ''archive'''"},
        {"`sales ``archive```", "sales `archive`", "`sales ``archive```"},
        {"[sales archive]", "sales archive", "[sales archive]"},
        {" \t\"sales archive\"\n", "sales archive", " \t[sales archive]\n"},
        {" \v\"sales archive\"\t\v", "sales archive", "sales archive"},
        {R"("""archive""")", R"("archive")", R"("""archive""")"},
        {R"("raw"quote")", R"("raw"quote")", R"("raw"quote")"},
        {"raw; SELECT 1", "raw; SELECT 1", "raw; SELECT 1"},
    };
    for (const auto& test : aliases) {
      sqliteAttachDb(main, docPath, attachedName, test.attachAlias);
      const auto schema =
          sqliteExecuteRaw(main, "SELECT name FROM pragma_database_list WHERE name = ?", SQLiteQueryParams{std::string(test.schema)});
      if (schema.rows.data->rows.size() != 1) {
        throw std::runtime_error(std::string("attachment changed alias compatibility: ") + test.attachAlias);
      }
      sqliteDetachDb(main, test.detachAlias);
      const auto remaining =
          sqliteExecuteRaw(main, "SELECT name FROM pragma_database_list WHERE name = ?", SQLiteQueryParams{std::string(test.schema)});
      if (!remaining.rows.data->rows.empty())
        throw std::runtime_error("detach left the alias attached");
    }
    sqliteAttachDb(main, docPath, attachedName, "archive");
    sqliteAttachDb(main, docPath, attachedName, " \tarchive\v");
    sqliteDetachDb(main, " \tarchive\v");
    const auto bareAlias = sqliteExecuteRaw(main, "SELECT name FROM pragma_database_list WHERE name = 'archive'", std::nullopt);
    if (bareAlias.rows.data->rows.size() != 1)
      throw std::runtime_error("detaching a raw vertical-tab alias must preserve the separate bare alias");
    sqliteDetachDb(main, "archive");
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
