#!/usr/bin/env bash
set -euo pipefail

# CocoaPods and CMake flatten Nitro's public headers into NitroModules/.
headers=$(mktemp -d)
trap 'rm -rf "$headers"' EXIT
python3 - "$headers" "${NITRO_CPP_DIR:-node_modules/react-native-nitro-modules/cpp}" <<'PY'
from pathlib import Path
import sys
output = Path(sys.argv[1]) / 'NitroModules'
output.mkdir()
for header in Path(sys.argv[2]).resolve().rglob('*.hpp'):
    (output / header.name).symlink_to(header)
PY

# Native application jobs compile Operations with the target platform's filesystem APIs.
clang++ -std=c++20 -c -o "$headers/lazy-rows.o" \
  -I"$headers" \
  -Inode_modules/react-native/ReactCommon/jsi \
  -Ipackages/react-native-nitro-sqlite/cpp \
  -Ipackages/react-native-nitro-sqlite/cpp/sqlite \
  -Ipackages/react-native-nitro-sqlite/nitrogen/generated/shared/c++ \
  packages/react-native-nitro-sqlite/cpp/NitroSQLiteLazyQueryRows.cpp
