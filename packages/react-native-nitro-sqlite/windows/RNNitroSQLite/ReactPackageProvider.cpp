#include "pch.h"

#include "ReactPackageProvider.h"
#if __has_include("ReactPackageProvider.g.cpp")
#include "ReactPackageProvider.g.cpp"
#endif

#include <JSI/JsiApiContext.h>
#include <NativeModules.h>
#include <NitroModules/InstallNitro.hpp>
#include <NitroModulesReactNative/detail/CallInvokerDispatcher.hpp>
#include <RNNitroSQLite/RNNitroSQLiteAutolinking.hpp>
#include <mutex>
#include <optional>
#include <stdexcept>

namespace winrt::RNNitroSQLite::implementation {

using namespace winrt::Microsoft::ReactNative;
using namespace margelo::nitro;
using namespace margelo::nitro::rnnitrosqlite;

namespace {

  REACT_MODULE(NitroModules, L"NitroModules")
  struct NitroModules {
    REACT_INIT(initialize)
    void initialize(React::ReactContext const& context, facebook::jsi::Runtime& runtime) noexcept {
      _context = context;
      // Nitro 1 resolves the TurboModule without calling an exported install method.
      if (auto error = installRuntime(runtime)) {
        OutputDebugStringA(error->c_str());
      }
    }

    REACT_SYNC_METHOD(install)
    std::optional<std::string> install() noexcept {
      auto* runtime = TryGetOrCreateContextRuntime(_context);
      if (runtime == nullptr) {
        return "Nitro SQLite could not access the React Native Windows JSI runtime.";
      }
      return installRuntime(*runtime);
    }

  private:
    std::optional<std::string> installRuntime(facebook::jsi::Runtime& runtime) noexcept {
      try {
        auto callInvoker = _context.CallInvoker();
        if (!callInvoker) {
          return "Nitro SQLite could not access the React Native Windows JS call invoker.";
        }

        static std::once_flag registered;
        std::call_once(registered, [] { registerHybridClasses(); });

        margelo::nitro::install(runtime, std::make_shared<margelo::nitro::detail::CallInvokerDispatcher>(std::move(callInvoker)));
        return std::nullopt;
      } catch (const winrt::hresult_error& error) {
        return "Nitro SQLite Windows initialization failed: " + winrt::to_string(error.message());
      } catch (const std::exception& error) {
        return error.what();
      } catch (...) {
        return "Nitro SQLite Windows initialization failed.";
      }
    }

    React::ReactContext _context;
  };

} // namespace

void ReactPackageProvider::CreatePackage(IReactPackageBuilder const& packageBuilder) noexcept {
  AddAttributedModules(packageBuilder, true);
}

} // namespace winrt::RNNitroSQLite::implementation
