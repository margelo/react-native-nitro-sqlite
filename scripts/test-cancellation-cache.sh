#!/usr/bin/env bash
set -euo pipefail

node packages/react-native-nitro-sqlite/scripts/prepare-sources.mjs
build_dir=$(mktemp -d)
trap 'rm -rf "$build_dir"' EXIT
nitro_manifest=$(node -p 'require.resolve("react-native-nitro-modules/package.json")')
nitro="${nitro_manifest%/package.json}"
react_manifest=$(node -p 'require.resolve("react-native/package.json")')
react_native="${react_manifest%/package.json}"
package=packages/react-native-nitro-sqlite

clang -std=c11 -DSQLITE_THREADSAFE=2 -fsanitize=address \
  -c "$package/cpp/sqlite/sqlite3.c" -o "$build_dir/sqlite3.o"
clang++ -std=c++20 -fsanitize=address -fno-omit-frame-pointer -g \
  -I"$package/cpp" -I"$package/cpp/sqlite" \
  -I"$package/nitrogen/generated/shared/c++/include" \
  -I"$nitro/cpp/core/include" -I"$nitro/apple/core/include" \
  -I"$react_native/ReactCommon/jsi" \
  "$package/cpp/SQLiteDatabaseConnections.cpp" \
  "$package/cpp/SQLiteDatabaseMigration.cpp" \
  "$package/cpp/SQLiteOperations.cpp" \
  "$package/cpp/SQLiteQueryResults.cpp" \
  "$package/cpp/SQLiteJSON.cpp" \
  "$package/cpp/NativeQueryResult.cpp" \
  "$nitro/cpp/core/src/ArrayBuffer.cpp" \
  "$react_native/ReactCommon/jsi/jsi/jsi.cpp" \
  "$package/tests/cpp/cachedReadRejection.test.cpp" \
  "$build_dir/sqlite3.o" -pthread -o "$build_dir/cachedReadRejectionTests"
ASAN_OPTIONS=detect_stack_use_after_return=1 "$build_dir/cachedReadRejectionTests"
