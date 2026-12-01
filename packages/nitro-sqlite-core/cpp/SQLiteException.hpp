#pragma once

#include <exception>
#include <iostream>
#include <optional>
#include <string>
#include <unordered_map>

const std::string NITRO_SQLITE_EXCEPTION_PREFIX = "[NativeNitroSQLiteException]";

enum SQLiteExceptionType {
  UnknownError,
  DatabaseCannotBeOpened,
  EncryptionNotEnabled,
  DatabaseCannotBeDecrypted,
  DatabaseNotOpen,
  UnableToAttachToDatabase,
  SqlExecutionError,
  CouldNotLoadFile,
  NoBatchCommandsProvided
};

inline std::unordered_map<SQLiteExceptionType, std::string> exceptionTypeStrings = {
    {UnknownError, "UnknownError"},
    {DatabaseCannotBeOpened, "DatabaseCannotBeOpened"},
    {EncryptionNotEnabled, "EncryptionNotEnabled"},
    {DatabaseCannotBeDecrypted, "DatabaseCannotBeDecrypted"},
    {DatabaseNotOpen, "DatabaseNotOpen"},
    {UnableToAttachToDatabase, "UnableToAttachToDatabase"},
    {SqlExecutionError, "SqlExecutionError"},
    {CouldNotLoadFile, "CouldNotLoadFile"},
    {NoBatchCommandsProvided, "NoBatchCommandsProvided"}};

inline std::string typeToString(SQLiteExceptionType type) {
  return exceptionTypeStrings[type];
}

class SQLiteException : public std::exception {
public:
  explicit SQLiteException(const char* message) : SQLiteException(SQLiteExceptionType::UnknownError, message) {}
  explicit SQLiteException(const std::string& message) : SQLiteException(SQLiteExceptionType::UnknownError, message) {}
  SQLiteException(const SQLiteExceptionType& type, const char* message) : SQLiteException(type, std::string(message)) {}
  /** Preserve an optional SQLite result code across Nitro's string-based exception bridge. */
  SQLiteException(const SQLiteExceptionType& type, const std::string& message, std::optional<int> sqliteCode = std::nullopt)
      : _exceptionString(NITRO_SQLITE_EXCEPTION_PREFIX + "[" + typeToString(type) + "]" +
                         (sqliteCode ? "[SQLiteCode=" + std::to_string(*sqliteCode) + "]" : "") + " " + message),
        _sqliteCode(sqliteCode) {}

private:
  const std::string _exceptionString;
  const std::optional<int> _sqliteCode;

public:
  [[nodiscard]] const char* what() const noexcept override {
    return this->_exceptionString.c_str();
  }

  static SQLiteException DatabaseAlreadyOpen(const std::string& dbName) {
    return SQLiteException(SQLiteExceptionType::DatabaseCannotBeOpened,
                                "Database " + dbName + " is already open. There is already a connection to the database.");
  }

  static SQLiteException DatabaseNotOpen(const std::string& dbName) {
    return SQLiteException(SQLiteExceptionType::UnableToAttachToDatabase, dbName + " is not open");
  }

  /** SQLite result code when supplied by the failing operation, otherwise no value. */
  [[nodiscard]] std::optional<int> sqliteCode() const noexcept {
    return _sqliteCode;
  }

  static SQLiteException SqlExecution(const std::string& errorMessage, std::optional<int> sqliteCode = std::nullopt) {
    return SQLiteException(SQLiteExceptionType::SqlExecutionError, errorMessage, sqliteCode);
  }

  static SQLiteException DatabaseFileNotFound(const std::string& dbFilePath) {
    return SQLiteException(SQLiteExceptionType::SqlExecutionError, "Database file not found: " + dbFilePath);
  }

  static SQLiteException CouldNotLoadFile(const std::string& fileLocation, std::optional<std::string> additionalLine = std::nullopt) {
    const auto message = "Could not load file: " + fileLocation + (additionalLine ? (". " + *additionalLine) : "");
    return SQLiteException(SQLiteExceptionType::CouldNotLoadFile, message);
  }
};
