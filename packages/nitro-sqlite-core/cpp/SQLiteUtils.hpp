#pragma once

#include <filesystem>
#include <string>
#include <system_error>
#ifndef _WIN32
#include <cerrno>
#include <sys/stat.h>
#endif

namespace margelo::nitro::nitrosqlite {

// JS and SQLite use UTF-8, while Windows filesystem paths use UTF-16.
inline std::filesystem::path pathFromUtf8(const std::string& path) {
#ifdef _WIN32
  return std::filesystem::u8path(path);
#else
  return std::filesystem::path(path);
#endif
}

inline std::string pathToUtf8(const std::filesystem::path& path) {
#ifdef _WIN32
  const auto utf8 = path.u8string();
  return {utf8.begin(), utf8.end()};
#else
  return path.native();
#endif
}

inline std::string getWritableDatabasePath(const std::string& dbName, const std::string& directory) {
#ifdef _WIN32
  std::error_code error;
  std::filesystem::create_directories(pathFromUtf8(directory), error);
#else
  // Keep the existing POSIX creation mode without changing the process-wide umask.
  std::filesystem::path current;
  for (const auto& component : pathFromUtf8(directory)) {
    current /= component;
    if (::mkdir(current.c_str(), 0755) != 0 && errno != EEXIST)
      break;
  }
#endif
  // Let SQLite report an open error if it can't access the directory.
  return directory + "/" + dbName;
}

} // namespace margelo::nitro::nitrosqlite
