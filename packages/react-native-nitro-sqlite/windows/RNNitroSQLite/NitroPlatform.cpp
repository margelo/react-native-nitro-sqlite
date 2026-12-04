#include "pch.h"

#include <memory>
#include <stdexcept>

#include <NitroModules/NitroLogger.hpp>
#include <NitroModules/ThreadUtils.hpp>

namespace margelo::nitro {

void Logger::nativeLog(LogLevel, const char* tag, const std::string& message) {
  const auto line = winrt::to_hstring(std::string(tag) + ": " + message + "\n");
  OutputDebugStringW(line.c_str());
}

std::string ThreadUtils::getThreadName() {
  PWSTR description = nullptr;
  const auto result = GetThreadDescription(GetCurrentThread(), &description);
  const std::unique_ptr<wchar_t, decltype(&LocalFree)> name(description, LocalFree);
  if (SUCCEEDED(result) && name && *name.get() != L'\0') {
    return winrt::to_string(name.get());
  }
  return "Thread #" + std::to_string(GetCurrentThreadId());
}

void ThreadUtils::setThreadName(const std::string& name) {
  SetThreadDescription(GetCurrentThread(), winrt::to_hstring(name).c_str());
}

bool ThreadUtils::isUIThread() {
  // The installer gives each React runtime its own JS call invoker.
  return false;
}

std::shared_ptr<Dispatcher> ThreadUtils::createUIThreadDispatcher() {
  throw std::logic_error("Nitro SQLite installs a dispatcher on the React Native Windows JavaScript runtime.");
}

} // namespace margelo::nitro
