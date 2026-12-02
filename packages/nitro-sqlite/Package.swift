// swift-tools-version: 6.4
import PackageDescription

let core: Target.Dependency = .product(name: "NitroModules", package: "nitro-core")
let settings: [CXXSetting] = [
  .headerSearchPath("cpp"),
  .headerSearchPath("cpp/sqlite"),
  .headerSearchPath("cpp/hybridObjects"),
  .define("DEBUG", .when(configuration: .debug)),
  .define("NDEBUG", .when(configuration: .release)),
]

// The CLI evaluates this manifest in its app-nitrosqlite wrapper beside nitro-core.
let package = Package(
  name: "NitroSQLite",
  platforms: [.iOS(.v16)],
  products: [.library(name: "NitroSQLite", targets: ["NitroSQLite", "NitroSQLiteRegistration"])],
  dependencies: [.package(path: "../nitro-core")],
  targets: [
    .target(
      name: "NitroSQLite",
      dependencies: [core],
      path: ".",
      sources: ["cpp", "ios", "nitrogen/generated/shared/c++"],
      publicHeadersPath: "nitrogen/generated/shared/c++/include",
      cSettings: [.define("SQLITE_THREADSAFE", to: "1"), .define("SQLITE_ENABLE_RTREE", to: "1")],
      cxxSettings: settings
    ),
    .target(
      name: "NitroSQLiteRegistration",
      dependencies: ["NitroSQLite", core],
      path: "nitrogen/generated/apple",
      sources: ["c++", "NitroSQLiteAutolinking.cpp"],
      publicHeadersPath: "c++/include",
      cxxSettings: [
        .headerSearchPath("../../../cpp"),
        .define("DEBUG", .when(configuration: .debug)),
        .define("NDEBUG", .when(configuration: .release)),
      ]
    ),
  ],
  cxxLanguageStandard: .cxx20
)
