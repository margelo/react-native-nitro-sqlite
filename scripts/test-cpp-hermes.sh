#!/usr/bin/env bash
set -euo pipefail

if [ -z "${NITRO_SQLITE_HERMES_DIR:-}" ]; then
  echo 'NITRO_SQLITE_HERMES_DIR is required; run scripts/setup-hermes-host.mjs first.' >&2
  exit 1
fi
hermes_frameworks="$NITRO_SQLITE_HERMES_DIR/Library/Frameworks/macosx"
if [ ! -f "$NITRO_SQLITE_HERMES_DIR/include/hermes/hermes.h" ] ||
   [ ! -f "$hermes_frameworks/hermesvm.framework/hermesvm" ]; then
  echo 'Hermes host SDK is incomplete.' >&2
  exit 1
fi

node scripts/prepare-workspace-sources.mjs

build_dir=$(mktemp -d)
trap 'rm -rf "$build_dir"' EXIT
clang -std=c11 -DSQLITE_THREADSAFE=2 \
  -c packages/nitro-sqlite-core/cpp/sqlite/sqlite3.c \
  -o "$build_dir/sqlite3.o"
nitro_core_manifest="$(node -p 'require.resolve("nitro-core/package.json", { paths: ["./packages/nitro-sqlite"] })')"
nitro_core_cpp="${nitro_core_manifest%/package.json}/native/cpp"
clang++ \
  -std=c++20 \
  -Wall \
  -Wextra \
  -Werror \
  -Ipackages/nitro-sqlite-core/cpp \
  -Ipackages/nitro-sqlite/nitrogen/generated/shared/c++/include \
  -I"$nitro_core_cpp/include" \
  -I"$NITRO_SQLITE_HERMES_DIR/include" \
  packages/nitro-sqlite-core/cpp/SQLiteJSON.cpp \
  packages/nitro-sqlite-core/cpp/SQLiteQueryResults.cpp \
  "$nitro_core_cpp/src/ArrayBuffer.cpp" \
  packages/react-native-nitro-sqlite/tests/cpp/queryResults.test.cpp \
  "$build_dir/sqlite3.o" \
  -F"$hermes_frameworks" \
  -framework hermesvm \
  -Wl,-rpath,"$hermes_frameworks" \
  -o "$build_dir/queryResultsTests"
echo 'Running queryResultsTests'
"$build_dir/queryResultsTests"
clang++ \
  -std=c++20 \
  -Wall \
  -Wextra \
  -Werror \
  -DNITRO_SQLITE_STANDALONE \
  -Ipackages/nitro-sqlite-core/cpp \
  -I"$nitro_core_cpp/include" \
  -I"$NITRO_SQLITE_HERMES_DIR/include" \
  packages/nitro-sqlite-core/cpp/NativeQueryResult.cpp \
  packages/nitro-sqlite-core/cpp/SQLiteQueryResults.cpp \
  packages/nitro-sqlite-core/cpp/SQLiteJSON.cpp \
  packages/react-native-nitro-sqlite/tests/cpp/nativeQueryResult.test.cpp \
  "$nitro_core_cpp/src/ArrayBuffer.cpp" \
  "$build_dir/sqlite3.o" \
  -F"$hermes_frameworks" \
  -framework hermesvm \
  -Wl,-rpath,"$hermes_frameworks" \
  -o "$build_dir/nativeQueryResultStandaloneTests"
echo 'Running nativeQueryResultStandaloneTests'
"$build_dir/nativeQueryResultStandaloneTests"
nitro_manifest="$(node -p 'require.resolve("react-native-nitro-modules/package.json", { paths: ["./packages/react-native-nitro-sqlite"] })')"
nitro="${nitro_manifest%/package.json}"
react_native_manifest="$(node -p 'require.resolve("react-native/package.json", { paths: ["./packages/react-native-nitro-sqlite"] })')"
react_native="${react_native_manifest%/package.json}"
clang++ \
  -std=c++20 \
  -Wall \
  -Wextra \
  -Werror \
  -Ipackages/react-native-nitro-sqlite/cpp \
  -Ipackages/react-native-nitro-sqlite/cpp/sqlite \
  -I"$nitro/cpp/core/include" \
  -I"$nitro/apple/core/include" \
  -I"$react_native/ReactCommon/jsi" \
  -I"$NITRO_SQLITE_HERMES_DIR/include" \
  packages/react-native-nitro-sqlite/cpp/NativeQueryResult.cpp \
  packages/react-native-nitro-sqlite/cpp/SQLiteQueryResults.cpp \
  packages/react-native-nitro-sqlite/cpp/SQLiteJSON.cpp \
  packages/react-native-nitro-sqlite/tests/cpp/nativeQueryResult.test.cpp \
  "$nitro/cpp/core/src/ArrayBuffer.cpp" \
  "$react_native/ReactCommon/jsi/jsi/jsi.cpp" \
  "$build_dir/sqlite3.o" \
  -F"$hermes_frameworks" \
  -framework hermesvm \
  -Wl,-rpath,"$hermes_frameworks" \
  -o "$build_dir/nativeQueryResultTests"
echo 'Running nativeQueryResultTests'
"$build_dir/nativeQueryResultTests"

bash scripts/test-cancellation-cache.sh
