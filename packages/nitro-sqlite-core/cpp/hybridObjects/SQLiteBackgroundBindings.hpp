#pragma once

#include "../SQLiteTypes.hpp"

namespace margelo::nitro::nitrosqlite {

// Copy any JS-backed ArrayBuffers on the JS thread so they can be safely
// accessed from the connection's background worker.
inline std::optional<SQLiteQueryParams> copyArrayBufferParamsForBackground(const std::optional<SQLiteQueryParams>& params) {
  if (!params) {
    return std::nullopt;
  }

  SQLiteQueryParams copiedParams;
  copiedParams.reserve(params->size());

  for (const auto& value : *params) {
    if (value && std::holds_alternative<ArrayBuffer>(*value)) {
      const auto& buffer = std::get<ArrayBuffer>(*value);
      const auto copiedBuffer = ArrayBuffer::copy(buffer);
      copiedParams.push_back(copiedBuffer);
    } else {
      copiedParams.push_back(value);
    }
  }

  return copiedParams;
}

} // namespace margelo::nitro::nitrosqlite
