// swift-tools-version: 6.4
import PackageDescription

let core: Target.Dependency = .product(name: "NitroModules", package: "nitro-core")
let sqlite: Target.Dependency = .product(name: "NitroSQLite", package: "app-nitrosqlite")
let flags: [CXXSetting] = [
  .headerSearchPath("cpp"),
  .headerSearchPath("cpp/vendor"),
  .headerSearchPath("cpp/vendor/sqlite"),
  .define("SQLITE_CORE", to: "1"),
  .define("SQLITE_VEC_STATIC", to: "1"),
]

// NitroUI CLI aliases native modules by module name in .nitro/native.
let package = Package(
  name: "NitroSQLiteVec",
  platforms: [.iOS(.v16)],
  products: [.library(name: "NitroSQLiteVec", targets: ["NitroSQLiteVec", "NitroSQLiteVecRegistration"])],
  dependencies: [.package(path: "../nitro-core"), .package(path: "../app-nitrosqlite")],
  targets: [
    .target(
      name: "NitroSQLiteVec", dependencies: [core, sqlite], path: ".",
      sources: ["cpp", "nitrogen/generated/shared/c++"],
      resources: [.copy("ios/PrivacyInfo.xcprivacy")],
      publicHeadersPath: "nitrogen/generated/shared/c++/include",
      cSettings: [.headerSearchPath("cpp/vendor/sqlite"), .define("SQLITE_CORE", to: "1"), .define("SQLITE_VEC_STATIC", to: "1")],
      cxxSettings: flags
    ),
    .target(
      name: "NitroSQLiteVecRegistration", dependencies: ["NitroSQLiteVec", core],
      path: "nitrogen/generated/apple", sources: ["c++", "NitroSQLiteVecAutolinking.cpp"],
      publicHeadersPath: "c++/include",
      cxxSettings: [.headerSearchPath("../../../cpp")]
    ),
  ],
  cxxLanguageStandard: .cxx20
)
