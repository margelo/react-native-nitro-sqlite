#pragma once

#define NITRO_SQLITE_LOG_TAG "react-native-nitro-sqlite"

#ifdef ANDROID
// LOGS ANDROID
#include <android/log.h>
#define LOGV(...) __android_log_print(ANDROID_LOG_VERBOSE, NITRO_SQLITE_LOG_TAG, __VA_ARGS__)
#define LOGD(...) __android_log_print(ANDROID_LOG_DEBUG, NITRO_SQLITE_LOG_TAG, __VA_ARGS__)
#define LOGI(...) __android_log_print(ANDROID_LOG_INFO, NITRO_SQLITE_LOG_TAG, __VA_ARGS__)
#define LOGW(...) __android_log_print(ANDROID_LOG_WARN, NITRO_SQLITE_LOG_TAG, __VA_ARGS__)
#define LOGE(...) __android_log_print(ANDROID_LOG_ERROR, NITRO_SQLITE_LOG_TAG, __VA_ARGS__)
#define LOGSIMPLE(...)
#elif defined(_WIN32)
#ifndef NOMINMAX
#define NOMINMAX
#endif
#include <Windows.h>
// WinNT's access mask conflicts with the generated SQLite change-operation enum.
#undef DELETE
#include <cstdio>
#include <string>

namespace margelo::nitro::rnnitrosqlite::detail {

template <typename... Args>
inline void logWindows(const char* level, const char* format, Args... args) noexcept {
  try {
    const int size = std::snprintf(nullptr, 0, format, args...);
    if (size < 0) {
      OutputDebugStringW(L"react-native-nitro-sqlite: Could not format log message.\n");
      return;
    }
    std::string message(static_cast<size_t>(size) + 1, '\0');
    std::snprintf(message.data(), message.size(), format, args...);
    message.resize(static_cast<size_t>(size));
    const std::string line = std::string(NITRO_SQLITE_LOG_TAG) + " [" + level + "]: " + message + "\n";
    const int length = MultiByteToWideChar(CP_UTF8, 0, line.c_str(), -1, nullptr, 0);
    if (length == 0) {
      OutputDebugStringW(L"react-native-nitro-sqlite: Could not decode UTF-8 log message.\n");
      return;
    }
    std::wstring wide(static_cast<size_t>(length), L'\0');
    MultiByteToWideChar(CP_UTF8, 0, line.c_str(), -1, wide.data(), length);
    OutputDebugStringW(wide.c_str());
  } catch (...) {
    OutputDebugStringW(L"react-native-nitro-sqlite: Could not write log message.\n");
  }
}

} // namespace margelo::nitro::rnnitrosqlite::detail

#define LOGV(...) margelo::nitro::rnnitrosqlite::detail::logWindows("Verbose", __VA_ARGS__)
#define LOGD(...) margelo::nitro::rnnitrosqlite::detail::logWindows("Debug", __VA_ARGS__)
#define LOGI(...) margelo::nitro::rnnitrosqlite::detail::logWindows("Info", __VA_ARGS__)
#define LOGW(...) margelo::nitro::rnnitrosqlite::detail::logWindows("Warning", __VA_ARGS__)
#define LOGE(...) margelo::nitro::rnnitrosqlite::detail::logWindows("Error", __VA_ARGS__)
#define LOGSIMPLE(...) margelo::nitro::rnnitrosqlite::detail::logWindows("Info", __VA_ARGS__)
#else
// LOGS NO ANDROID
#include <stdio.h>
#define LOGV(...)                                                                                                                          \
  printf("  ");                                                                                                                            \
  printf(__VA_ARGS__);                                                                                                                     \
  printf("\t -  <%s> \n", NITRO_SQLITE_LOG_TAG);
#define LOGD(...)                                                                                                                          \
  printf("  ");                                                                                                                            \
  printf(__VA_ARGS__);                                                                                                                     \
  printf("\t -  <%s> \n", NITRO_SQLITE_LOG_TAG);
#define LOGI(...)                                                                                                                          \
  printf("  ");                                                                                                                            \
  printf(__VA_ARGS__);                                                                                                                     \
  printf("\t -  <%s> \n", NITRO_SQLITE_LOG_TAG);
#define LOGW(...)                                                                                                                          \
  printf("  * Warning: ");                                                                                                                 \
  printf(__VA_ARGS__);                                                                                                                     \
  printf("\t -  <%s> \n", NITRO_SQLITE_LOG_TAG);
#define LOGE(...)                                                                                                                          \
  printf("  *** Error:  ");                                                                                                                \
  printf(__VA_ARGS__);                                                                                                                     \
  printf("\t -  <%s> \n", NITRO_SQLITE_LOG_TAG);
#define LOGSIMPLE(...)                                                                                                                     \
  printf(" ");                                                                                                                             \
  printf(__VA_ARGS__);
#endif // ANDROID
