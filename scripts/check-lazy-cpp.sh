#!/usr/bin/env bash
set -euo pipefail

node scripts/prepare-workspace-sources.mjs
(cd packages/nitro-sqlite && node_modules/.bin/nitrogen)
(cd packages/react-native-nitro-sqlite && ../../node_modules/.bin/nitrogen)

build_dir=$(mktemp -d)
trap 'rm -rf "$build_dir"' EXIT
nitro_core_manifest=$(node -p 'require.resolve("nitro-core/package.json", { paths: ["./packages/nitro-sqlite"] })')
nitro_manifest=$(node -p 'require.resolve("react-native-nitro-modules/package.json", { paths: ["./packages/react-native-nitro-sqlite"] })')
react_manifest=$(node -p 'require.resolve("react-native/package.json")')

for host in standalone react-native; do
  if [ "$host" = standalone ]; then
    sources=packages/nitro-sqlite-core/cpp
    generated=packages/nitro-sqlite/nitrogen/generated/shared/c++/include
    includes=(-I"${nitro_core_manifest%/package.json}/native/cpp/include")
  else
    sources=packages/react-native-nitro-sqlite/cpp
    generated=packages/react-native-nitro-sqlite/nitrogen/generated/shared/c++/include
    nitro_cpp=${NITRO_CPP_DIR:-${nitro_manifest%/package.json}/cpp}
    includes=(-I"$nitro_cpp/core/include" -I"${nitro_manifest%/package.json}/apple/core/include")
  fi
  sources_to_compile=(SQLiteLazyQueryRows.cpp hybridObjects/HybridNitroSQLite.cpp hybridObjects/HybridPreparedStatement.cpp)
  # Operations includes the platform filesystem helper. Mobile app jobs cover it on Linux CI.
  if [ "$(uname -s)" = Darwin ]; then
    sources_to_compile+=(SQLiteOperations.cpp)
  fi
  for source in "${sources_to_compile[@]}"; do
    clang++ -std=c++20 -Wall -Wextra -Werror -c \
      -I"$sources" -I"$sources/sqlite" -I"$generated" \
      -I"${react_manifest%/package.json}/ReactCommon/jsi" "${includes[@]}" \
      "$sources/$source" -o "$build_dir/$host-$(basename "$source").o"
  done
done
