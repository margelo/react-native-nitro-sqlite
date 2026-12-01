#include "apple/SQLiteDirectoryConfig.hpp"
#include <iostream>
#include <stdexcept>

void expectEqual(NSString* actual, NSString* expected) {
  if (actual != expected && ![actual isEqualToString:expected]) {
    throw std::runtime_error("Unexpected Info.plist configuration precedence");
  }
}

using margelo::nitro::nitrosqlite::detail::directorySetting;

int main() {
  @autoreleasepool {
    for (NSString* name in @[ @"AppGroup", @"DatabaseLocation" ]) {
      NSString* preferredKey = [@"NitroSQLite_" stringByAppendingString:name];
      NSString* legacyKey = [@"RNNitroSQLite_" stringByAppendingString:name];
      expectEqual(directorySetting(@{}, preferredKey, legacyKey), nil);
      expectEqual(directorySetting(@{legacyKey : @"legacy"}, preferredKey, legacyKey), @"legacy");
      expectEqual(directorySetting(@{preferredKey : @"neutral"}, preferredKey, legacyKey), @"neutral");
      expectEqual(directorySetting(@{preferredKey : @"neutral", legacyKey : @"legacy"}, preferredKey, legacyKey), @"neutral");
      expectEqual(directorySetting(@{preferredKey : @"", legacyKey : @"legacy"}, preferredKey, legacyKey), @"");
      expectEqual(directorySetting(@{preferredKey : @"neutral", legacyKey : @42}, preferredKey, legacyKey), @"neutral");
      for (NSString* invalidKey in @[ preferredKey, legacyKey ]) {
        bool rejectedInvalidValue = false;
        try {
          directorySetting(@{invalidKey : @42}, preferredKey, legacyKey);
        } catch (const std::runtime_error& error) {
          rejectedInvalidValue = std::string(error.what()) == std::string(invalidKey.UTF8String) + " must be a string.";
        }
        if (!rejectedInvalidValue) {
          throw std::runtime_error("Non-string Info.plist directory settings must be rejected");
        }
      }
      for (NSString* value in @[ @"Documents", @"ApplicationSupport", @"group.example.shared" ]) {
        expectEqual(directorySetting(@{preferredKey : value}, preferredKey, legacyKey),
                    directorySetting(@{legacyKey : value}, preferredKey, legacyKey));
      }
    }
  }
  std::cout << "[PASS] neutral Info.plist keys take precedence and preserve legacy values" << std::endl;
}
