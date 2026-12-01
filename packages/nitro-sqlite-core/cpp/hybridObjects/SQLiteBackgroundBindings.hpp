#pragma once

#include "../SQLiteTypes.hpp"

namespace margelo::nitro::nitrosqlite {

// JS-backed ArrayBuffers must be copied on the JS thread before work is queued.
inline void copyArrayBufferParamsForBackgroundInPlace(SQLiteQueryBindings& bindings) {
  auto copyBuffer = [](SQLiteValue& value) {
    if (value) {
      if (auto* buffer = std::get_if<ArrayBuffer>(&*value)) {
        *buffer = buffer->size() == 0 ? ArrayBuffer::allocate(0) : ArrayBuffer::copy(*buffer);
      }
    }
  };

  if (auto* positional = std::get_if<SQLiteQueryParams>(&bindings)) {
    for (auto& value : *positional) {
      copyBuffer(value);
    }
  } else {
    for (auto& [name, value] : std::get<SQLiteNamedQueryParams>(bindings)) {
      copyBuffer(value);
    }
  }

}

inline SQLiteQueryBindings copyArrayBufferParamsForBackground(SQLiteQueryBindings bindings) {
  copyArrayBufferParamsForBackgroundInPlace(bindings);
  return bindings;
}

inline std::optional<SQLiteQueryBindings> copyArrayBufferParamsForBackground(const std::optional<SQLiteQueryBindings>& params) {
  if (!params) {
    return std::nullopt;
  }
  return copyArrayBufferParamsForBackground(*params);
}

} // namespace margelo::nitro::nitrosqlite
