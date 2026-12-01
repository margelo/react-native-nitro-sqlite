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
  packages/react-native-nitro-sqlite/cpp/SQLiteJSON.cpp \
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
  -Ipackages/react-native-nitro-sqlite/cpp \
  -Ipackages/react-native-nitro-sqlite/cpp/sqlite \
  packages/react-native-nitro-sqlite/cpp/SQLiteDatabaseMigration.cpp \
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
  packages/react-native-nitro-sqlite/cpp/SQLiteDatabaseConnections.cpp \
  packages/react-native-nitro-sqlite/cpp/SQLiteDatabaseMigration.cpp \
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
  packages/react-native-nitro-sqlite/cpp/SQLiteDatabaseConnections.cpp \
  packages/react-native-nitro-sqlite/cpp/SQLiteDatabaseMigration.cpp \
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

clang++ \
  -std=c++20 \
  -Wall \
  -Wextra \
  -Werror \
  -Ipackages/react-native-nitro-sqlite/cpp \
  -Ipackages/react-native-nitro-sqlite/cpp/sqlite \
  packages/react-native-nitro-sqlite/cpp/SQLiteDatabaseConnections.cpp \
  packages/react-native-nitro-sqlite/cpp/SQLiteDatabaseMigration.cpp \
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
  -c packages/react-native-nitro-sqlite/cpp/sqlite/sqlite3.c \
  -o /tmp/sqlite3-threadsafe-0.o
clang++ \
  -std=c++20 \
  -Wall \
  -Wextra \
  -Werror \
  -Ipackages/react-native-nitro-sqlite/cpp \
  -Ipackages/react-native-nitro-sqlite/cpp/sqlite \
  packages/react-native-nitro-sqlite/cpp/SQLiteDatabaseConnections.cpp \
  packages/react-native-nitro-sqlite/cpp/SQLiteDatabaseMigration.cpp \
  packages/react-native-nitro-sqlite/tests/cpp/databaseConnectionsThreadsafe.test.cpp \
  /tmp/sqlite3-threadsafe-0.o \
  -ldl \
  -lm \
  -pthread \
  -o /tmp/databaseConnectionsThreadsafeTests
/tmp/databaseConnectionsThreadsafeTests

# Query result conversion needs a JavaScript engine. Point NITRO_SQLITE_HERMES_DIR at a Hermes destroot, for example
# example/ios/Pods/hermes-engine/destroot after installing the example's pods on macOS.
if [ -z "${NITRO_SQLITE_HERMES_DIR:-}" ]; then
  echo "Skipping query result conversion tests: NITRO_SQLITE_HERMES_DIR is not set"
  exit 0
fi
hermes_frameworks="$NITRO_SQLITE_HERMES_DIR/Library/Frameworks/macosx"
clang++ \
  -std=c++20 \
  -Wall \
  -Wextra \
  -Werror \
  -Ipackages/react-native-nitro-sqlite/cpp \
  -Ipackages/react-native-nitro-sqlite/nitrogen/generated/shared/c++/include \
  -Inode_modules/nitro-core/native/cpp/include \
  -I"$NITRO_SQLITE_HERMES_DIR/include" \
  packages/react-native-nitro-sqlite/cpp/SQLiteJSON.cpp \
  packages/react-native-nitro-sqlite/cpp/SQLiteQueryResults.cpp \
  node_modules/nitro-core/native/cpp/src/ArrayBuffer.cpp \
  packages/react-native-nitro-sqlite/tests/cpp/queryResults.test.cpp \
  /tmp/sqlite3.o \
  -F"$hermes_frameworks" \
  -framework hermesvm \
  -Wl,-rpath,"$hermes_frameworks" \
  -o /tmp/queryResultsTests
/tmp/queryResultsTests
nitro=node_modules/react-native-nitro-modules
clang++ \
  -std=c++20 \
  -Wall \
  -Wextra \
  -Werror \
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
  /tmp/sqlite3.o \
  -F"$hermes_frameworks" \
  -framework hermesvm \
  -Wl,-rpath,"$hermes_frameworks" \
  -o /tmp/nativeQueryResultTests
/tmp/nativeQueryResultTests
