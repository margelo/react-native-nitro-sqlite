#include "hybridObjects/HybridPlatformContext.hpp"
#include "apple/SQLiteDirectoryConfig.hpp"
#import <Foundation/Foundation.h>
#include <stdexcept>

namespace margelo::nitro::nitrosqlite {
namespace {
  NSString* configuredLocation() {
    return detail::directorySetting([[NSBundle mainBundle] infoDictionary], @"NitroSQLite_DatabaseLocation",
                                    @"RNNitroSQLite_DatabaseLocation");
  }

  NSString* appGroup() {
    return detail::directorySetting([[NSBundle mainBundle] infoDictionary], @"NitroSQLite_AppGroup", @"RNNitroSQLite_AppGroup");
  }

  NSString* directory(NSSearchPathDirectory location) {
    NSError* error = nil;
    NSURL* url = [[NSFileManager defaultManager] URLForDirectory:location
                                                        inDomain:NSUserDomainMask
                                               appropriateForURL:nil
                                                          create:YES
                                                           error:&error];
    if (url == nil) {
      throw std::runtime_error(std::string("Cannot resolve SQLite directory: ") + error.localizedDescription.UTF8String);
    }
    return url.path;
  }
} // namespace

std::string HybridPlatformContext::getDatabaseDirectory() {
  @autoreleasepool {
    if (NSString* group = appGroup()) {
      NSURL* url = [[NSFileManager defaultManager] containerURLForSecurityApplicationGroupIdentifier:group];
      if (url == nil) {
        throw std::runtime_error(
            "Cannot resolve the SQLite app group. Check NitroSQLite_AppGroup or RNNitroSQLite_AppGroup and the app's entitlement.");
      }
      return url.path.UTF8String;
    }
    NSString* location = configuredLocation();
    if (location != nil && ![location isEqualToString:@"Documents"] && ![location isEqualToString:@"ApplicationSupport"]) {
      throw std::runtime_error("NitroSQLite_DatabaseLocation or RNNitroSQLite_DatabaseLocation must be Documents or ApplicationSupport.");
    }
    return directory([location isEqualToString:@"ApplicationSupport"] ? NSApplicationSupportDirectory : NSDocumentDirectory).UTF8String;
  }
}

std::optional<std::string> HybridPlatformContext::getTemporaryDirectory() {
  return std::nullopt;
}

std::optional<std::string> HybridPlatformContext::getLegacyDatabaseDirectory() {
  @autoreleasepool {
    if (appGroup() == nil && [configuredLocation() isEqualToString:@"ApplicationSupport"]) {
      return directory(NSDocumentDirectory).UTF8String;
    }
    return std::nullopt;
  }
}
} // namespace margelo::nitro::nitrosqlite
