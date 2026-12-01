#!/usr/bin/env bash
set -euo pipefail

python3 scripts/generate-sqlite-symbol-prefix.py --check
sh scripts/test-private-sqlite-symbols.sh

clang \
  -std=c11 \
  -DSQLITE_THREADSAFE=2 \
  -c packages/react-native-nitro-sqlite/cpp/sqlite/sqlite3.c \
  -o /tmp/sqlite3.o

clang++ \
  -std=c++20 \
  -Wall \
  -Wextra \
  -Werror \
  -Ipackages/react-native-nitro-sqlite/cpp \
  -Ipackages/react-native-nitro-sqlite/cpp/sqlite \
  packages/react-native-nitro-sqlite/cpp/NitroSQLiteDatabaseMigration.cpp \
  packages/react-native-nitro-sqlite/tests/cpp/databaseMigration.test.cpp \
  /tmp/sqlite3.o \
  -ldl \
  -lm \
  -pthread \
  -o /tmp/databaseMigrationTests

/tmp/databaseMigrationTests

clang++ \
  -std=c++20 \
  -Wall \
  -Wextra \
  -Werror \
  -Ipackages/react-native-nitro-sqlite/cpp \
  -Ipackages/react-native-nitro-sqlite/cpp/sqlite \
  packages/react-native-nitro-sqlite/cpp/NitroSQLiteDatabaseConnections.cpp \
  packages/react-native-nitro-sqlite/cpp/NitroSQLiteDatabaseMigration.cpp \
  packages/react-native-nitro-sqlite/tests/cpp/databaseConnections.test.cpp \
  /tmp/sqlite3.o \
  -ldl \
  -lm \
  -pthread \
  -o /tmp/databaseConnectionsTests

/tmp/databaseConnectionsTests

clang++ \
  -std=c++20 \
  -Wall \
  -Wextra \
  -Werror \
  -Ipackages/react-native-nitro-sqlite/cpp \
  -Ipackages/react-native-nitro-sqlite/cpp/sqlite \
  packages/react-native-nitro-sqlite/tests/cpp/statementGroup.test.cpp \
  /tmp/sqlite3.o \
  -ldl \
  -lm \
  -pthread \
  -o /tmp/statementGroupTests
/tmp/statementGroupTests

clang++ \
  -std=c++20 \
  -Wall \
  -Wextra \
  -Werror \
  -Ipackages/react-native-nitro-sqlite/cpp \
  -Ipackages/react-native-nitro-sqlite/cpp/sqlite \
  packages/react-native-nitro-sqlite/tests/cpp/statementCache.test.cpp \
  /tmp/sqlite3.o \
  -ldl \
  -lm \
  -pthread \
  -o /tmp/statementCacheTests
/tmp/statementCacheTests

clang++ \
  -std=c++20 \
  -Wall \
  -Wextra \
  -Werror \
  -Ipackages/react-native-nitro-sqlite/cpp \
  -Ipackages/react-native-nitro-sqlite/cpp/sqlite \
  packages/react-native-nitro-sqlite/cpp/NitroSQLiteDatabaseConnections.cpp \
  packages/react-native-nitro-sqlite/cpp/NitroSQLiteDatabaseMigration.cpp \
  packages/react-native-nitro-sqlite/tests/cpp/serialWorker.test.cpp \
  /tmp/sqlite3.o \
  -ldl \
  -lm \
  -pthread \
  -o /tmp/serialWorkerTests
/tmp/serialWorkerTests

clang++ \
  -std=c++20 \
  -Wall \
  -Wextra \
  -Werror \
  -Ipackages/react-native-nitro-sqlite/cpp \
  -Ipackages/react-native-nitro-sqlite/cpp/sqlite \
  packages/react-native-nitro-sqlite/tests/cpp/statementTail.test.cpp \
  /tmp/sqlite3.o \
  -ldl \
  -lm \
  -pthread \
  -o /tmp/statementTailTests
/tmp/statementTailTests

clang \
  -std=c11 \
  -DSQLITE_THREADSAFE=0 \
  -c packages/react-native-nitro-sqlite/cpp/sqlite/sqlite3.c \
  -o /tmp/sqlite3-threadsafe-0.o
clang++ \
  -std=c++20 \
  -Wall \
  -Wextra \
  -Werror \
  -Ipackages/react-native-nitro-sqlite/cpp \
  -Ipackages/react-native-nitro-sqlite/cpp/sqlite \
  packages/react-native-nitro-sqlite/cpp/NitroSQLiteDatabaseConnections.cpp \
  packages/react-native-nitro-sqlite/cpp/NitroSQLiteDatabaseMigration.cpp \
  packages/react-native-nitro-sqlite/tests/cpp/databaseConnectionsThreadsafe.test.cpp \
  /tmp/sqlite3-threadsafe-0.o \
  -ldl \
  -lm \
  -pthread \
  -o /tmp/databaseConnectionsThreadsafeTests
/tmp/databaseConnectionsThreadsafeTests

# Point this at the Hermes destroot from the example's iOS pods to run the JSI tests on macOS.
if [ -z "${NITRO_SQLITE_HERMES_DIR:-}" ]; then
  echo "Skipping query result conversion tests: NITRO_SQLITE_HERMES_DIR is not set"
  exit 0
fi

query_test_dir="$(mktemp -d)"
trap 'rm -rf "$query_test_dir"' EXIT
nitro_core="$PWD/node_modules/react-native-nitro-modules/cpp/core"
hermes_frameworks="$NITRO_SQLITE_HERMES_DIR/Library/Frameworks/macosx"

# Mirror the public header layout provided by the NitroModules framework.
mkdir "$query_test_dir/NitroModules"
ln -s "$nitro_core/core/ArrayBuffer.hpp" "$nitro_core/jsi/"{JSIConverter,JSIHelpers}.hpp \
  "$nitro_core/utils/"{NitroDefines,PropNameIDCache}.hpp "$query_test_dir/NitroModules/"

clang++ \
  -std=c++20 \
  -Wall \
  -Wextra \
  -Werror \
  -Ipackages/react-native-nitro-sqlite/cpp \
  -Ipackages/react-native-nitro-sqlite/nitrogen/generated/shared/c++ \
  -isystem "$query_test_dir" \
  -isystem "$NITRO_SQLITE_HERMES_DIR/include" \
  -isystem "$nitro_core/core" \
  -isystem "$nitro_core/jsi" \
  -isystem "$nitro_core/platform" \
  -isystem "$nitro_core/templates" \
  -isystem "$nitro_core/threading" \
  -isystem "$nitro_core/utils" \
  "$nitro_core/core/ArrayBuffer.cpp" \
  packages/react-native-nitro-sqlite/tests/cpp/queryResults.test.cpp \
  -F"$hermes_frameworks" \
  -framework hermesvm \
  -Wl,-rpath,"$hermes_frameworks" \
  -o "$query_test_dir/queryResultsTests"
"$query_test_dir/queryResultsTests"
