#include "pch.h"

#include "ReactPackageProvider.h"
#if __has_include("ReactPackageProvider.g.cpp")
#include "ReactPackageProvider.g.cpp"
#endif

#include "CallInvokerDispatcher.hpp"
#include "HybridObjectRegistry.hpp"
#include "InstallNitro.hpp"
#include "NitroSQLiteUtils.hpp"
#include <JSI/JsiApiContext.h>
#include <NativeModules.h>
#include <filesystem>
#include <mutex>
#include <optional>

// WinNT also uses DELETE as an access-mask macro.
#undef DELETE
#include "HybridNitroSQLite.hpp"

namespace winrt::RNNitroSQLite::implementation {

using namespace winrt::Microsoft::ReactNative;
using namespace margelo::nitro;
using namespace margelo::nitro::rnnitrosqlite;

namespace {

  REACT_MODULE(NitroModules, L"NitroModules")
  struct NitroModules {
    REACT_INIT(initialize)
    void initialize(React::ReactContext const& context) noexcept {
      _context = context;
    }

    REACT_SYNC_METHOD(install)
    std::optional<std::string> install() noexcept {
      try {
        auto* runtime = TryGetOrCreateContextRuntime(_context);
        if (runtime == nullptr) {
          return "Nitro SQLite could not access the React Native Windows JSI runtime.";
        }
        auto callInvoker = _context.CallInvoker();
        if (!callInvoker) {
          return "Nitro SQLite could not access the React Native Windows JS call invoker.";
        }

        static std::once_flag registered;
        std::call_once(registered, [] {
          const auto appData = Windows::Storage::ApplicationData::Current().LocalFolder().Path();
          HybridNitroSQLite::docPath = pathToUtf8(std::filesystem::path{appData.c_str()});
          HybridObjectRegistry::registerHybridObjectConstructor("NitroSQLite", [] { return std::make_shared<HybridNitroSQLite>(); });
        });

        margelo::nitro::install(*runtime, std::make_shared<CallInvokerDispatcher>(std::move(callInvoker)));
        return std::nullopt;
      } catch (const winrt::hresult_error& error) {
        return "Nitro SQLite Windows initialization failed: " + winrt::to_string(error.message());
      } catch (const std::exception& error) {
        return error.what();
      } catch (...) {
        return "Nitro SQLite Windows initialization failed.";
      }
    }

  private:
    React::ReactContext _context;
  };

} // namespace

void ReactPackageProvider::CreatePackage(IReactPackageBuilder const& packageBuilder) noexcept {
  AddAttributedModules(packageBuilder, true);
}

} // namespace winrt::RNNitroSQLite::implementation
