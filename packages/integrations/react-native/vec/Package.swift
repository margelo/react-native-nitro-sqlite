// swift-tools-version: 6.2

import Foundation
import PackageDescription

let expoProperties = readExpoProperties()
let useSystemSQLite = readFlag(expoProperties, "nitroSqlite.useSystemSqlite", "NITRO_SQLITE_USE_PHONE_VERSION") ?? false
let enableVectorSearch = readFlag(expoProperties, "nitroSqlite.vec", "NITRO_SQLITE_VEC") ?? true
let defines: [(name: String, value: String)] =
  [("SQLITE_CORE", "1"), ("SQLITE_VEC_STATIC", "1")] +
  (useSystemSQLite ? [("NITRO_SQLITE_USE_PHONE_VERSION", "1")] : []) +
  (enableVectorSearch ? [] : [("NITRO_SQLITE_DISABLE_VEC", "1")])
// sqlite-vec must use the core's sqlite3.h, which renames the bundled SQLite symbols.
let coreSQLiteHeaders = findCoreSQLiteHeaders()

let package = Package(
  name: "RNNitroSqliteVec",
  platforms: [.iOS(.v16)],
  products: [
    .library(name: "RNNitroSqliteVec", targets: ["RNNitroSqliteVec"])
  ],
  targets: [
    .target(
      name: "RNNitroSqliteVec",
      path: "cpp",
      publicHeadersPath: ".",
      cSettings: defines.map { .define($0.name, to: $0.value) } + [
        .unsafeFlags(["-I", coreSQLiteHeaders]),
        .disableWarning("shorten-64-to-32"),
        .disableWarning("comma"),
        .disableWarning("unreachable-code"),
        .disableWarning("conditional-uninitialized"),
      ],
      cxxSettings: defines.map { .define($0.name, to: $0.value) } + [
        .unsafeFlags(["-I", coreSQLiteHeaders])
      ]
    )
  ],
  cxxLanguageStandard: .cxx20
)

// This separate Swift package must choose the same SQLite symbols as the core package.
func readExpoProperties() -> [String: Any] {
  var directory = URL(fileURLWithPath: Context.packageDirectory).deletingLastPathComponent()
  while directory.path != "/" {
    if FileManager.default.fileExists(atPath: directory.appendingPathComponent("package.json").path) {
      let file = directory.appendingPathComponent("ios/Podfile.properties.json")
      guard FileManager.default.fileExists(atPath: file.path) else { return [:] }
      do {
        guard let properties = try JSONSerialization.jsonObject(with: Data(contentsOf: file)) as? [String: Any] else {
          fatalError("Podfile.properties.json must contain an object")
        }
        return properties
      } catch {
        fatalError("Failed to read \(file.path): \(error)")
      }
    }
    directory.deleteLastPathComponent()
  }
  return [:]
}

func readFlag(_ properties: [String: Any], _ key: String, _ environmentKey: String) -> Bool? {
  let environment = Context.environment[environmentKey]
  guard let property = properties[key] else { return environment.map { $0 == "1" } }
  guard let value = property as? String, value == "true" || value == "false" else {
    fatalError("\(key) in Podfile.properties.json must be true or false")
  }
  if let environment, (environment == "1") != (value == "true") {
    fatalError("\(environmentKey) conflicts with \(key) in Podfile.properties.json")
  }
  return value == "true"
}

/// Finds `cpp/sqlite` of react-native-nitro-sqlite next to this package, either through React Native's
/// `libs/<SwiftName>` alias or in node_modules.
func findCoreSQLiteHeaders() -> String {
  let packageDirectory = URL(fileURLWithPath: Context.packageDirectory)
  let parent = packageDirectory.deletingLastPathComponent()
  var candidates = ["RNNitroSQLite", "react-native-nitro-sqlite"].map {
    parent.appendingPathComponent($0).appendingPathComponent("cpp/sqlite")
  }
  candidates.append(
    packageDirectory.resolvingSymlinksInPath()
      .appendingPathComponent("../../../react-native-nitro-sqlite/cpp/sqlite")
      .standardizedFileURL
  )
  guard
    let headers = candidates.first(where: {
      FileManager.default.fileExists(atPath: $0.appendingPathComponent("sqlite3.h").path)
    })
  else {
    fatalError("react-native-nitro-sqlite-vec requires react-native-nitro-sqlite. Install it in your app.")
  }
  return headers.path
}
