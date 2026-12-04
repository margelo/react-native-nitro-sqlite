#include <NitroModules/ArrayBuffer.hpp>
#include <NitroModules/JSIConverter.hpp>
#include <stdexcept>
#include <tuple>
#include <vector>

using namespace margelo::nitro;

void verifyWindowsNitroConverters(facebook::jsi::Runtime& runtime) {
  for (size_t size : {size_t{0}, size_t{1}, size_t{9}}) {
    std::vector<double> values(size, 42);
    auto encoded = JSIConverter<std::vector<double>>::toJSI(runtime, values);
    if (JSIConverter<std::vector<double>>::fromJSI(runtime, encoded) != values) {
      throw std::runtime_error("Windows vector conversion changed the values");
    }
  }

  const std::tuple<double, std::string> tuple{42, "Windows"};
  auto encodedTuple = JSIConverter<std::tuple<double, std::string>>::toJSI(runtime, tuple);
  if (JSIConverter<std::tuple<double, std::string>>::fromJSI(runtime, encodedTuple) != tuple) {
    throw std::runtime_error("Windows tuple conversion changed the values");
  }

  auto encodedError = JSIConverter<std::exception_ptr>::toJSI(runtime, std::make_exception_ptr(std::runtime_error("Windows error")));
  auto message = encodedError.asObject(runtime).getProperty(runtime, "message").asString(runtime).utf8(runtime);
  if (message != "Windows error") {
    throw std::runtime_error("Windows exception conversion lost the message");
  }

  for (const std::vector<uint8_t>& bytes : {std::vector<uint8_t>{}, std::vector<uint8_t>{0, 42, 255}}) {
    auto native = ArrayBuffer::copy(bytes);
    auto encoded = JSIConverter<ArrayBuffer>::toJSI(runtime, native);
    auto decoded = JSIConverter<ArrayBuffer>::fromJSI(runtime, encoded);
    auto owned = decoded.asOwning();
    if (owned.size() != bytes.size()) {
      throw std::runtime_error("Windows BLOB conversion changed the size");
    }
    for (size_t index = 0; index < bytes.size(); ++index) {
      if (owned.data()[index] != bytes[index]) {
        throw std::runtime_error("Windows BLOB conversion changed the bytes");
      }
    }
  }
}
