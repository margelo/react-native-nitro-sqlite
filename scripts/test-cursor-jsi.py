#!/usr/bin/env python3
"""Run cursor memory-pressure regressions against Nitro and JavaScriptCore on macOS."""

import os
import pathlib
import subprocess
import sys
import tempfile


def main():
    if sys.platform != "darwin":
        raise SystemExit("The cursor JSI test requires the macOS JavaScriptCore framework")

    root = pathlib.Path(__file__).resolve().parent.parent
    nitro = root / "node_modules/react-native-nitro-modules"
    react = root / "node_modules/react-native/ReactCommon"
    cpp = root / "packages/react-native-nitro-sqlite/cpp"
    generated = root / "packages/react-native-nitro-sqlite/nitrogen/generated/shared/c++"
    test = root / "packages/react-native-nitro-sqlite/tests/cpp/cursorMemory.test.cpp"

    with tempfile.TemporaryDirectory(prefix="nitro-cursor-jsi-") as temporary:
        build = pathlib.Path(temporary)

        sqlite = build / "sqlite.o"
        subprocess.run([
            "clang", "-std=c11", "-DSQLITE_THREADSAFE=2", "-c",
            str(cpp / "sqlite/sqlite3.c"), "-o", str(sqlite),
        ], check=True)

        sources = [cpp / name for name in (
            "SQLiteDatabaseConnections.cpp",
            "SQLiteDatabaseMigration.cpp",
            "SQLiteReadCursor.cpp",
            "SQLiteOperations.cpp",
            "SQLiteQueryResults.cpp",
            "SQLiteJSON.cpp",
            "NativeQueryResult.cpp",
            "hybridObjects/HybridNitroSQLiteCursor.cpp",
        )]
        sources.extend((
            generated / "HybridNitroSQLiteCursorSpec.cpp",
            generated / "NitroSQLiteCursorPage.cpp",
            root / "packages/react-native-nitro-sqlite/nitrogen/generated/apple/c++/HybridNitroSQLiteCursorSpecClass.cpp",
            react / "jsi/jsi/jsi.cpp",
            react / "jsc/JSCRuntime.cpp",
            nitro / "apple/core/src/NitroLogger.cpp",
            nitro / "apple/core/src/ThreadUtils.cpp",
            nitro / "apple/core/src/UIThreadDispatcher.cpp",
        ))
        sources.extend(
            source for source in (nitro / "cpp/core").rglob("*.cpp")
            if source.name not in {
                "InstallNitro.cpp", "HybridNitroModulesProxy.cpp",
                "BoxedHybridObject.cpp", "HybridClassRegistry.cpp",
            }
        )
        includes = (
            nitro / "cpp/core/include", nitro / "apple/core/include",
            cpp, cpp / "sqlite", generated / "include", react / "jsi", react, react / "jsc",
        )
        executable = build / "cursor-memory-test"
        subprocess.run([
            "clang++", "-std=c++20", "-DNDEBUG", "-fblocks",
            *("-I" + str(path) for path in includes),
            *(str(source) for source in sources), str(test), str(sqlite),
            "-framework", "JavaScriptCore", "-pthread", "-o", str(executable),
        ], check=True)
        subprocess.run([str(executable)], check=True, env={**os.environ, "TMPDIR": temporary})


if __name__ == "__main__":
    main()
