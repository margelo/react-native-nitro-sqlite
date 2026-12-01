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

node packages/react-native-nitro-sqlite/scripts/prepare-sources.mjs

nitro=node_modules/react-native-nitro-modules
build_dir=$(mktemp -d)
trap 'rm -rf "$build_dir"' EXIT
clang -std=c11 -DSQLITE_THREADSAFE=2 \
  -c packages/react-native-nitro-sqlite/cpp/sqlite/sqlite3.c \
  -o "$build_dir/sqlite3.o"
clang++ \
  -std=c++20 \
  -Wall -Wextra -Werror \
  -Ipackages/react-native-nitro-sqlite/cpp \
  -Ipackages/react-native-nitro-sqlite/nitrogen/generated/shared/c++/include \
  -I"$nitro/cpp/core/include" \
  -I"$nitro/apple/core/include" \
  -Inode_modules/react-native/ReactCommon/jsi \
  -I"$NITRO_SQLITE_HERMES_DIR/include" \
  packages/react-native-nitro-sqlite/cpp/SQLiteJSON.cpp \
  packages/react-native-nitro-sqlite/cpp/SQLiteQueryResults.cpp \
  "$nitro/cpp/core/src/ArrayBuffer.cpp" \
  node_modules/react-native/ReactCommon/jsi/jsi/jsi.cpp \
  packages/react-native-nitro-sqlite/tests/cpp/queryResults.test.cpp \
  "$build_dir/sqlite3.o" \
  -F"$hermes_frameworks" -framework hermesvm \
  -Wl,-rpath,"$hermes_frameworks" \
  -o "$build_dir/queryResultsTests"
echo 'Running queryResultsTests'
"$build_dir/queryResultsTests"

clang++ \
  -std=c++20 \
  -Wall -Wextra -Werror \
  -Ipackages/react-native-nitro-sqlite/cpp \
  -Ipackages/react-native-nitro-sqlite/cpp/sqlite \
  -I"$nitro/cpp/core/include" \
  -I"$nitro/apple/core/include" \
  -Inode_modules/react-native/ReactCommon/jsi \
  -I"$NITRO_SQLITE_HERMES_DIR/include" \
  packages/react-native-nitro-sqlite/cpp/NativeQueryResult.cpp \
  packages/react-native-nitro-sqlite/cpp/SQLiteQueryResults.cpp \
  packages/react-native-nitro-sqlite/cpp/SQLiteJSON.cpp \
  packages/react-native-nitro-sqlite/tests/cpp/nativeQueryResult.test.cpp \
  "$nitro/cpp/core/src/ArrayBuffer.cpp" \
  node_modules/react-native/ReactCommon/jsi/jsi/jsi.cpp \
  "$build_dir/sqlite3.o" \
  -F"$hermes_frameworks" -framework hermesvm \
  -Wl,-rpath,"$hermes_frameworks" \
  -o "$build_dir/nativeQueryResultTests"
echo 'Running nativeQueryResultTests'
"$build_dir/nativeQueryResultTests"
