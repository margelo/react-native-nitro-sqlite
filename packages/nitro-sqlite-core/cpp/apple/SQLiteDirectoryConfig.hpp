#pragma once

#import <Foundation/Foundation.h>
#include <stdexcept>
#include <string>

namespace margelo::nitro::nitrosqlite::detail {

/** Reads a directory setting, falling back only when the preferred key is absent.
 * @returns The selected string, including an empty string, or nil when neither key exists.
 * @throws std::runtime_error If the selected value is not a string. The error names its key.
 */
inline NSString* directorySetting(NSDictionary* configuration, NSString* preferredKey, NSString* legacyKey) {
  id value = configuration[preferredKey];
  NSString* selectedKey = preferredKey;
  if (value == nil) {
    value = configuration[legacyKey];
    selectedKey = legacyKey;
  }
  if (value == nil) {
    return nil;
  }
  if (![value isKindOfClass:[NSString class]]) {
    throw std::runtime_error(std::string(selectedKey.UTF8String) + " must be a string.");
  }
  return value;
}

} // namespace margelo::nitro::nitrosqlite::detail
