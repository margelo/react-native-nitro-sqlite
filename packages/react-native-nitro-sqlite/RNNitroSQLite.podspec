require "json"
require_relative "ios/sqlite-config"
require Pod::Executable.execute_command('node', ['-p',
  'require.resolve("react-native-nitro-modules/cocoapods.rb", { paths: [process.argv[1]] })', __dir__]).strip

package = JSON.parse(File.read(File.join(__dir__, "package.json")))

# iOS apps build this library through Package.swift. CocoaPods builds it for platforms
# whose React Native has no Swift Package Manager support yet, such as react-native-macos.
# Keep these SQLite build settings in sync with Package.swift.
pod_properties = NitroSQLitePodConfig.read(Pod::Config.instance.installation_root)
system_sqlite = NitroSQLitePodConfig.enabled(pod_properties, "nitroSqlite.useSystemSqlite", "NITRO_SQLITE_USE_PHONE_VERSION")
nitro_sqlite_vec = NitroSQLitePodConfig.enabled(pod_properties, "nitroSqlite.vec", "NITRO_SQLITE_VEC")
nitro_sqlite_vec_cpp = File.expand_path(File.join(__dir__, "..", "react-native-nitro-sqlite-vec", "cpp"))

app_package_json_path = File.expand_path("../package.json", Pod::Config.instance.installation_root)
app_package = File.exist?(app_package_json_path) ? JSON.parse(File.read(app_package_json_path)) : {}
app_config = app_package.fetch("nitroSQLite", {})
raise "nitroSQLite in package.json must be an object" unless app_config.is_a?(Hash)

read_flag = lambda do |environment, key, default|
  if ENV.key?(environment)
    value = ENV[environment]
    raise "#{environment} must be true, false, 1, or 0" unless %w[true false 1 0].include?(value)
    next %w[true 1].include?(value)
  end
  value = app_config.fetch(key, default)
  raise "nitroSQLite.#{key} in package.json must be true or false" unless [true, false].include?(value)
  value
end

thread_safe = read_flag.call("NITRO_SQLITE_THREADSAFE", "threadSafe", true)
performance_mode = read_flag.call("NITRO_SQLITE_PERFORMANCE_MODE", "performanceMode", true)
enable_rtree = app_config.fetch("enableRTree", true)
raise "nitroSQLite.enableRTree in package.json must be true or false" unless [true, false].include?(enable_rtree)

performance_cflags = "-DSQLITE_DQS=0 -DSQLITE_DEFAULT_MEMSTATUS=0 -DSQLITE_DEFAULT_WAL_SYNCHRONOUS=1 -DSQLITE_LIKE_DOESNT_MATCH_BLOBS=1 " \
  "-DSQLITE_MAX_EXPR_DEPTH=0 -DSQLITE_OMIT_DEPRECATED=1 -DSQLITE_OMIT_PROGRESS_CALLBACK=1 -DSQLITE_OMIT_SHARED_CACHE=1 -DSQLITE_USE_ALLOCA=1"
other_cflags = "$(inherited)"
other_cflags += " #{performance_cflags}" if performance_mode
# SQLite checks whether this macro is defined, so disabling RTree must omit it.
other_cflags += " -DSQLITE_ENABLE_RTREE=1" if enable_rtree
other_cflags += " -DSQLITE_THREADSAFE=#{thread_safe ? 1 : 0} "
other_cflags += NitroSQLitePodConfig.flags(pod_properties, other_cflags, system_sqlite)

Pod::Spec.new do |s|
  s.name         = "RNNitroSQLite"
  s.version      = package["version"]
  s.summary      = package["description"]
  s.homepage     = package["homepage"]
  s.license      = package["license"]
  s.authors      = package["author"]
  s.source       = { :git => "https://github.com/margelo/nitro-sqlite.git", :tag => "#{s.version}" }
  s.platforms    = {
    :ios => "16.0",
    :visionos => "1.0",
    # Nitro V1 requires macOS 13.
    :osx => "13.0",
  }

  s.pod_target_xcconfig = {
    "WARNING_CFLAGS" => "-Wno-shorten-64-to-32 -Wno-comma -Wno-unreachable-code -Wno-conditional-uninitialized -Wno-deprecated-declarations",
    "HEADER_SEARCH_PATHS" => "$(inherited)" + (nitro_sqlite_vec ? " \"#{nitro_sqlite_vec_cpp}\"" : ""),
    "GCC_PREPROCESSOR_DEFINITIONS" => "$(inherited) HAVE_FULLFSYNC=1" + (nitro_sqlite_vec ? " NITRO_SQLITE_VEC=1" : "") + (system_sqlite ? " NITRO_SQLITE_USE_PHONE_VERSION=1" : ""),
    "OTHER_CFLAGS" => other_cflags,
  }

  if system_sqlite
    s.exclude_files = "cpp/sqlite/sqlite3.c", "cpp/sqlite/sqlite3.h"
    s.library = "sqlite3"
  end

  # SwiftPM cannot build Objective-C++ in a Swift target, so HybridPlatformContext.mm builds with the C++ sources.
  Nitro::CocoaPods.configure_library(s,
    generated_directory: "nitrogen/generated",
    swift_sources: [],
    cxx_sources: ["cpp", "ios/HybridPlatformContext.mm"])
end
