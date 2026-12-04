#!/usr/bin/env bash
set -euo pipefail

node packages/react-native-nitro-sqlite/scripts/prepare-sources.mjs

if [ "$(uname -s)" = "Darwin" ]; then
  clang++ \
    -std=c++20 \
    -Wall \
    -Wextra \
    -Werror \
    -fobjc-arc \
    -Ipackages/nitro-sqlite-core/cpp \
    packages/react-native-nitro-sqlite/tests/cpp/platformConfiguration.test.mm \
    -framework Foundation \
    -o /tmp/sqlitePlatformConfigurationTests
  /tmp/sqlitePlatformConfigurationTests
fi

python3 scripts/generate-sqlite-symbol-prefix.py --check
sh scripts/test-private-sqlite-symbols.sh

clang \
  -std=c11 \
  -DSQLITE_THREADSAFE=2 \
  -c packages/nitro-sqlite-core/cpp/sqlite/sqlite3.c \
  -o /tmp/sqlite3.o

clang++ \
  -std=c++20 \
  -Wall \
  -Wextra \
  -Werror \
  -Ipackages/nitro-sqlite-core/cpp \
  packages/nitro-sqlite-core/cpp/SQLiteJSON.cpp \
  packages/react-native-nitro-sqlite/tests/cpp/json.test.cpp \
  /tmp/sqlite3.o \
  -ldl \
  -lm \
  -pthread \
  -o /tmp/sqliteJSONTests
/tmp/sqliteJSONTests

clang++ \
  -std=c++20 \
  -Wall \
  -Wextra \
  -Werror \
  -Ipackages/nitro-sqlite-core/cpp \
  -Ipackages/nitro-sqlite-core/cpp/sqlite \
  packages/nitro-sqlite-core/cpp/SQLiteDatabaseMigration.cpp \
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
  -Ipackages/nitro-sqlite-core/cpp \
  -Ipackages/nitro-sqlite-core/cpp/sqlite \
  packages/nitro-sqlite-core/cpp/SQLiteDatabaseConnections.cpp \
  packages/nitro-sqlite-core/cpp/SQLiteDatabaseMigration.cpp \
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
  -Ipackages/nitro-sqlite-core/cpp \
  -Ipackages/nitro-sqlite-core/cpp/sqlite \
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
  -Ipackages/nitro-sqlite-core/cpp \
  -Ipackages/nitro-sqlite-core/cpp/sqlite \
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
  -Ipackages/nitro-sqlite-core/cpp \
  -Ipackages/nitro-sqlite-core/cpp/sqlite \
  packages/nitro-sqlite-core/cpp/SQLiteDatabaseConnections.cpp \
  packages/nitro-sqlite-core/cpp/SQLiteDatabaseMigration.cpp \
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
  -Ipackages/nitro-sqlite-core/cpp \
  -Ipackages/nitro-sqlite-core/cpp/sqlite \
  packages/react-native-nitro-sqlite/tests/cpp/statementTail.test.cpp \
  /tmp/sqlite3.o \
  -ldl \
  -lm \
  -pthread \
  -o /tmp/statementTailTests
/tmp/statementTailTests

clang++ \
  -std=c++20 \
  -Wall \
  -Wextra \
  -Werror \
  -Ipackages/nitro-sqlite-core/cpp \
  -Ipackages/nitro-sqlite-core/cpp/sqlite \
  packages/nitro-sqlite-core/cpp/SQLiteDatabaseConnections.cpp \
  packages/nitro-sqlite-core/cpp/SQLiteDatabaseMigration.cpp \
  packages/react-native-nitro-sqlite/tests/cpp/transactionGuard.test.cpp \
  /tmp/sqlite3.o \
  -ldl \
  -lm \
  -pthread \
  -o /tmp/transactionGuardTests
/tmp/transactionGuardTests

clang \
  -std=c11 \
  -DSQLITE_THREADSAFE=0 \
  -c packages/nitro-sqlite-core/cpp/sqlite/sqlite3.c \
  -o /tmp/sqlite3-threadsafe-0.o
clang++ \
  -std=c++20 \
  -Wall \
  -Wextra \
  -Werror \
  -Ipackages/nitro-sqlite-core/cpp \
  -Ipackages/nitro-sqlite-core/cpp/sqlite \
  packages/nitro-sqlite-core/cpp/SQLiteDatabaseConnections.cpp \
  packages/nitro-sqlite-core/cpp/SQLiteDatabaseMigration.cpp \
  packages/react-native-nitro-sqlite/tests/cpp/databaseConnectionsThreadsafe.test.cpp \
  /tmp/sqlite3-threadsafe-0.o \
  -ldl \
  -lm \
  -pthread \
  -o /tmp/databaseConnectionsThreadsafeTests
/tmp/databaseConnectionsThreadsafeTests

header_directory=$(mktemp -d)
trap 'rm -rf "$header_directory"' EXIT
node scripts/prepare-cpp-test-headers.cjs "$header_directory"
clang++ \
  -std=c++20 \
  -Wall -Wextra -Werror \
  -I"$header_directory" -I"$header_directory/NitroModules" \
  -Ipackages/react-native-nitro-sqlite/cpp/sqlite \
  -Inode_modules/react-native/ReactCommon/jsi \
  -Ipackages/react-native-nitro-sqlite/cpp \
  -Ipackages/react-native-nitro-sqlite/nitrogen/generated/shared/c++/include \
  packages/react-native-nitro-sqlite/cpp/SQLiteDatabaseConnections.cpp \
  packages/react-native-nitro-sqlite/cpp/SQLiteDatabaseMigration.cpp \
  packages/react-native-nitro-sqlite/cpp/SQLiteOperations.cpp \
  packages/react-native-nitro-sqlite/cpp/SQLiteImportSqlFile.cpp \
  packages/react-native-nitro-sqlite/cpp/SQLiteQueryResults.cpp \
  packages/react-native-nitro-sqlite/cpp/SQLiteJSON.cpp \
  packages/react-native-nitro-sqlite/cpp/NativeQueryResult.cpp \
  node_modules/react-native-nitro-modules/cpp/core/src/ArrayBuffer.cpp \
  node_modules/react-native/ReactCommon/jsi/jsi/jsi.cpp \
  packages/react-native-nitro-sqlite/tests/cpp/databasePaths.test.cpp \
  /tmp/sqlite3.o -ldl -lm -pthread \
  -o /tmp/databasePathsTests
/tmp/databasePathsTests

if [ -n "${NITRO_SQLITE_HERMES_DIR:-}" ]; then
  bash scripts/test-cpp-hermes.sh
else
  echo "Skipping Hermes conversion tests here; CI runs scripts/test-cpp-hermes.sh on macOS."
fi
