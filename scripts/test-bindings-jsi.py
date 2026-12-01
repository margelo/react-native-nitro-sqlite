#!/usr/bin/env python3
"""Run named-binding and empty-BLOB regressions with real Nitro, JSI, and SQLite."""

import argparse
import json
import os
import pathlib
import re
import subprocess
import sys
import tempfile


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--nitro-root", type=pathlib.Path,
                        help="Installed react-native-nitro-modules package to compile against")
    parser.add_argument("--stock-nitro-converter", action="store_true",
                        help="Use Nitro's stock map converter to reproduce the Unicode failure")
    args = parser.parse_args()
    if sys.platform != "darwin":
        parser.error("This test requires the macOS JavaScriptCore framework")

    root = pathlib.Path(__file__).resolve().parent.parent
    nitro = (args.nitro_root or root / "node_modules/react-native-nitro-modules").resolve()
    # Nitro 0.37 moved the platform-independent and Apple sources into core folders.
    nitro_cpp = nitro / "cpp/core" if (nitro / "apple/core").is_dir() else nitro / "cpp"
    nitro_apple = nitro / "apple/core" if (nitro / "apple/core").is_dir() else nitro / "ios"
    react = root / "node_modules/react-native/ReactCommon"
    package = root / "packages/react-native-nitro-sqlite"
    cpp = package / "cpp"
    generated = package / "nitrogen/generated/shared/c++"
    version = json.loads((nitro / "package.json").read_text())["version"]
    converter = "stock Nitro" if args.stock_nitro_converter else "SQLite named bindings"
    print(f"Nitro {version}; {converter} converter; JavaScriptCore; bundled SQLite", flush=True)

    with tempfile.TemporaryDirectory(prefix="nitro-bindings-jsi-") as temporary:
        build = pathlib.Path(temporary)
        headers = build / "headers"
        headers.mkdir()
        public_headers = build / "NitroModules"
        public_headers.mkdir()
        podspec = (nitro / "NitroModules.podspec").read_text()
        public_list = podspec.split("s.public_header_files = [", 1)[1].split("]", 1)[0]
        for pattern in re.findall(r'"([^"\n]+)"', public_list):
            for header in nitro.glob(pattern):
                (public_headers / header.name).symlink_to(header.resolve())
        for tree in (nitro_cpp, nitro_apple):
            for header in tree.rglob("*.hpp"):
                target = headers / header.name
                if not target.exists():
                    target.symlink_to(header)

        sqlite = build / "sqlite.o"
        subprocess.run([
            "clang", "-std=c11", "-DSQLITE_THREADSAFE=2", "-c",
            str(cpp / "sqlite/sqlite3.c"), "-o", str(sqlite),
        ], check=True)
        sources = [cpp / name for name in (
            "NitroSQLiteDatabaseConnections.cpp",
            "NitroSQLiteDatabaseMigration.cpp",
            "NitroSQLiteOperations.cpp",
        )]
        sources.extend((
            react / "jsi/jsi/jsi.cpp",
            react / "jsc/JSCRuntime.cpp",
            nitro_apple / "platform/NitroLogger.cpp",
            nitro_apple / "platform/ThreadUtils.cpp",
            nitro_apple / "threading/UIThreadDispatcher.cpp",
        ))
        sources.extend(
            source for source in nitro_cpp.rglob("*.cpp")
            if source.name not in {
                "InstallNitro.cpp", "HybridNitroModulesProxy.cpp",
                "BoxedHybridObject.cpp", "HybridObjectRegistry.cpp",
            }
        )
        includes = (build, headers, cpp, cpp / "sqlite", generated,
                    react / "jsi", react, react / "jsc")
        defines = ["-DNITRO_SQLITE_TEST_STOCK_CONVERTER"] if args.stock_nitro_converter else []
        compiler = ["clang++", "-std=c++20", "-DNDEBUG", "-fblocks", *defines,
                    *("-I" + str(path) for path in includes)]
        if not args.stock_nitro_converter:
            print("Checking generated root and prepared-statement bindings", flush=True)
            subprocess.run([
                *compiler, "-fsyntax-only",
                str(generated / "HybridNitroSQLiteSpec.cpp"),
                str(generated / "HybridNitroSQLitePreparedStatementSpec.cpp"),
            ], check=True)
        executable = build / "named-bindings-test"
        subprocess.run([
            *compiler,
            *(str(source) for source in sources),
            str(package / "tests/cpp/namedBindings.test.cpp"), str(sqlite),
            "-framework", "JavaScriptCore", "-pthread", "-o", str(executable),
        ], check=True)
        result = subprocess.run([str(executable)], env={**os.environ, "TMPDIR": temporary})
        return result.returncode


if __name__ == "__main__":
    sys.exit(main())
