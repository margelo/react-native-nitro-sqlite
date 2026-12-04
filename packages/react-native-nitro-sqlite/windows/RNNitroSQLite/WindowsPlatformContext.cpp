#include "SQLiteUtils.hpp"
#include "hybridObjects/HybridPlatformContext.hpp"
#include "pch.h"
#include <appmodel.h>
#include <filesystem>
#include <stdexcept>

namespace margelo::nitro::rnnitrosqlite {

std::string HybridPlatformContext::getDatabaseDirectory() {
  UINT32 packageNameLength = 0;
  if (GetCurrentPackageFullName(&packageNameLength, nullptr) == APPMODEL_ERROR_NO_PACKAGE) {
    throw std::runtime_error("Nitro SQLite on Windows requires a packaged app. Unpackaged apps are not supported.");
  }
  const auto applicationData = winrt::Windows::Storage::ApplicationData::Current();
  if (!applicationData) {
    throw std::runtime_error("Nitro SQLite on Windows requires packaged app storage. ApplicationData.Current is unavailable.");
  }
  return pathToUtf8(std::filesystem::path{applicationData.LocalFolder().Path().c_str()});
}

std::optional<std::string> HybridPlatformContext::getTemporaryDirectory() {
  return std::nullopt;
}

std::optional<std::string> HybridPlatformContext::getLegacyDatabaseDirectory() {
  return std::nullopt;
}

} // namespace margelo::nitro::rnnitrosqlite
