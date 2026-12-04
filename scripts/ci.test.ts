import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { matchesPaths, selectChecks } from './ci.ts'

const root = fileURLToPath(new URL('../', import.meta.url))

test('documentation content only selects the documentation build', () => {
  const checks = selectChecks(['docs/content/docs/transactions.mdx'], false)
  assert.deepEqual(enabled(checks), ['docs'])
})

test('Expo plugin changes select TypeScript and prebuild checks without rebuilding native apps', () => {
  const checks = selectChecks(
    ['packages/react-native-nitro-sqlite/plugin/src/index.ts'],
    false,
  )
  assert.equal(checks.typescript, true)
  assert.equal(checks.expo_plugin, true)
  assert.equal(checks.docs, true)
  assert.equal(checks.android, false)
  assert.equal(checks.ios, false)
})

test('Expo example changes select the prebuild check without rebuilding native apps', () => {
  const checks = selectChecks(['examples/react-native/expo/app.json'], false)
  assert.equal(checks.expo_plugin, true)
  assert.equal(checks.android, false)
  assert.equal(checks.ios, false)
})

test('release configuration changes only select release automation checks', () => {
  for (const file of [
    'release-please-config.json',
    '.release-please-manifest.json',
    'tsconfig.release.json',
  ]) {
    assert.deepEqual(enabled(selectChecks([file], false)), ['release'], file)
  }
})

test('platform changes only select their platform', () => {
  assert.deepEqual(
    enabled(
      selectChecks(['examples/react-native/android/app/build.gradle'], false),
    ),
    ['android', 'android_configuration'],
  )
  assert.deepEqual(
    enabled(selectChecks(['examples/react-native/ios/Podfile'], false)),
    ['ios'],
  )
  assert.deepEqual(
    enabled(selectChecks(['examples/react-native/macos/Podfile'], false)),
    ['macos'],
  )
})

test('shared native sources retain lifecycle and platform coverage', () => {
  const checks = selectChecks(
    ['packages/react-native-nitro-sqlite/cpp/SQLiteDatabaseConnections.cpp'],
    false,
  )
  assert.deepEqual(enabled(checks), [
    'cpp_format',
    'cpp_tests',
    'android',
    'ios',
    'macos',
  ])
})

test('native result conversion sources select the C++ tests', () => {
  for (const file of [
    'packages/nitro-sqlite-core/cpp/NativeQueryResult.cpp',
    'packages/nitro-sqlite-core/cpp/results/NativeQueryResult.hpp',
    'packages/nitro-sqlite-core/cpp/results/QueryColumnMetadata.hpp',
    'packages/nitro-sqlite-core/cpp/results/ColumnType.hpp',
  ]) {
    assert.ok(existsSync(join(root, file)), file)
    assert.equal(selectChecks([file], false).cpp_tests, true, file)
    const materialized = file.replace(
      'packages/nitro-sqlite-core/',
      'packages/react-native-nitro-sqlite/',
    )
    assert.equal(
      selectChecks([materialized], false).cpp_tests,
      true,
      materialized,
    )
  }
})

test('shared query result sources and headers select C++ and native platform checks', () => {
  for (const file of [
    'NativeQueryResult.cpp',
    'results/NativeQueryResult.hpp',
    'results/QueryColumnMetadata.hpp',
    'results/ColumnType.hpp',
  ]) {
    assert.deepEqual(
      enabled(selectChecks([`packages/nitro-sqlite-core/cpp/${file}`], false)),
      ['cpp_format', 'cpp_tests', 'android', 'ios', 'macos', 'nitro_ui'],
      file,
    )
  }
})

test('shared in-app tests select TypeScript and native platform checks', () => {
  assert.deepEqual(
    enabled(
      selectChecks(
        ['examples/shared/tests/unit/specs/operations/queryResults.spec.ts'],
        false,
      ),
    ),
    ['typescript', 'android', 'ios', 'macos', 'nitro_ui'],
  )
})

test('NitroUI example changes select its type checks and native build only', () => {
  assert.deepEqual(
    enabled(selectChecks(['examples/nitro-ui/src/App.tsx'], false)),
    ['typescript', 'nitro_ui'],
  )
  assert.deepEqual(
    enabled(selectChecks(['examples/nitro-ui/native-settings.json'], false)),
    ['typescript', 'nitro_ui'],
  )
  assert.equal(
    selectChecks(['examples/react-native/src/App.tsx'], false).nitro_ui,
    false,
  )
})

test('ORM package and shared driver changes select package and mobile checks', () => {
  for (const file of [
    'shared/orm/kysely/index.ts',
    'shared/orm/mikro-orm/sqlDump.ts',
    'packages/integrations/react-native/mikro-orm/metro.js',
    'packages/integrations/nitro-ui/typeorm/src/index.ts',
  ]) {
    const checks = selectChecks([file], false)
    for (const check of ['typescript', 'docs', 'android', 'ios'] as const) {
      assert.equal(checks[check], true, `${file} should select ${check}`)
    }
  }
})

test('materialization and Drizzle shared sources retain package and documentation coverage', () => {
  for (const file of [
    'scripts/materialize-sqlite-sources.test.mjs',
    'scripts/companion-materialize.test.mjs',
    'shared/orm/materialize.test.mjs',
    'packages/nitro-sqlite-drizzle-core/src/session.ts',
    'packages/integrations/react-native/drizzle/scripts/materialize.mjs',
    'packages/nitro-sqlite/platform/src/createNativeSQLite.ts',
    'packages/integrations/nitro-ui/vec/src/index.ts',
  ]) {
    const checks = selectChecks([file], false)
    assert.equal(checks.typescript, true, file)
    assert.equal(checks.docs, true, file)
  }
})

test('canonical engine and platform overlays retain the existing RN checks', () => {
  for (const [original, extracted] of [
    [
      'packages/react-native-nitro-sqlite/cpp/SQLiteDatabaseConnections.cpp',
      'packages/nitro-sqlite-core/cpp/SQLiteDatabaseConnections.cpp',
    ],
    [
      'packages/react-native-nitro-sqlite/src/operations/execute.ts',
      'packages/nitro-sqlite-core/src/operations/execute.ts',
    ],
    [
      'packages/react-native-nitro-sqlite/src/specs/PlatformContext.nitro.ts',
      'packages/react-native-nitro-sqlite/platform/src/specs/PlatformContext.nitro.ts',
    ],
    [
      'packages/react-native-nitro-sqlite/src/__tests__/execute.test.ts',
      'packages/react-native-nitro-sqlite/platform/src/__tests__/execute.test.ts',
    ],
    ...[
      'cpp/NativeQueryResult.cpp',
      'cpp/results/QueryColumnMetadata.hpp',
      'cpp/sqlite/sqlite3.c',
      'src/specs/NitroSQLite.nitro.ts',
    ].map(
      (file) =>
        [
          `packages/react-native-nitro-sqlite/${file}`,
          `packages/nitro-sqlite-core/${file}`,
        ] satisfies [string, string],
    ),
  ] satisfies [string, string][]) {
    // The shared core also builds into the NitroUI example.
    assert.deepEqual(
      { ...selectChecks([extracted], false), nitro_ui: false },
      selectChecks([original], false),
    )
  }
})

test('source preparation changes run wrapper, documentation, and native checks', () => {
  for (const file of [
    'packages/nitro-sqlite-core/scripts/materialize-sources.mjs',
    'scripts/prepare-workspace-sources.mjs',
    'packages/nitro-sqlite-core/package.json',
  ]) {
    const checks = selectChecks([file], false)
    assert.equal(checks.typescript, true)
    assert.equal(checks.docs, true)
    assert.equal(checks.android, true)
    assert.equal(checks.ios, true)
    assert.equal(checks.macos, true)
  }
})

test('platform test overlays do not rebuild native apps', () => {
  const checks = selectChecks(
    [
      'packages/react-native-nitro-sqlite/platform/src/__tests__/transaction.test.ts',
    ],
    false,
  )
  assert.equal(checks.typescript, true)
  assert.equal(checks.android, false)
  assert.equal(checks.ios, false)
  assert.equal(checks.macos, false)
})

test('UTF-8 path helpers select native C++ regressions', () => {
  const checks = selectChecks(
    ['packages/nitro-sqlite-core/cpp/SQLiteUtils.hpp'],
    false,
  )
  assert.equal(checks.cpp_tests, true)
})

test('host C++ dependency headers and Nitro patches select regressions', () => {
  for (const file of [
    'package.json',
    'bun.lock',
    'bunfig.toml',
    'examples/react-native/package.json',
    'packages/react-native-nitro-sqlite/package.json',
    'packages/react-native-nitro-sqlite/cpp/SQLiteStatementCache.hpp',
    'packages/react-native-nitro-sqlite/cpp/SQLiteException.hpp',
    'packages/react-native-nitro-sqlite/cpp/SQLiteLogs.hpp',
    'packages/react-native-nitro-sqlite/cpp/SQLiteTypes.hpp',
    'packages/react-native-nitro-sqlite/cpp/SQLiteQueryResults.hpp',
    'packages/react-native-nitro-sqlite/nitrogen/generated/shared/c++/include/RNNitroSQLite/NativeRawQueryResult.hpp',
    'patches/react-native-nitro-modules+1.0.0.patch',
  ]) {
    assert.equal(selectChecks([file], false).cpp_tests, true, file)
  }
})

test('generated platform bindings do not trigger the other mobile platform', () => {
  const checks = selectChecks(
    [
      'packages/react-native-nitro-sqlite/nitrogen/generated/android/JHybridNitroSQLiteSpec.hpp',
    ],
    false,
  )
  assert.equal(checks.android, true)
  assert.equal(checks.ios, false)
})

test('MikroORM Metro helper changes run both mobile integration checks', () => {
  const checks = selectChecks(
    ['packages/integrations/react-native/mikro-orm/metro.js'],
    false,
  )
  assert.equal(checks.android, true)
  assert.equal(checks.ios, true)
})

test('TypeORM adapter changes retain type, docs, and native integration coverage', () => {
  const checks = selectChecks(
    ['packages/integrations/react-native/typeorm/src/index.ts'],
    false,
  )
  assert.equal(checks.typescript, true)
  assert.equal(checks.docs, true)
  assert.equal(checks.android, true)
  assert.equal(checks.ios, true)
  assert.equal(checks.macos, true)
})

test('editing the packed TypeORM consumer test runs the JavaScript checks', () => {
  const checks = selectChecks(['scripts/typeorm-package.test.mjs'], false)
  assert.equal(checks.typescript, true)
})

test('JavaScript unit tests do not rebuild native apps', () => {
  const checks = selectChecks(
    ['packages/react-native-nitro-sqlite/src/__tests__/transaction.test.ts'],
    false,
  )
  assert.equal(checks.typescript, true)
  assert.equal(checks.android, false)
  assert.equal(checks.ios, false)
  assert.equal(checks.macos, false)
})

test('in-app tests and sqlite-vec wrappers retain native coverage', () => {
  for (const file of [
    'examples/react-native/src/tests/connection.test.ts',
    'packages/integrations/react-native/vec/src/index.ts',
  ]) {
    const checks = selectChecks([file], false)
    assert.equal(checks.android, true)
    assert.equal(checks.ios, true)
    assert.equal(checks.macos, true)
  }
})

test('dependency lockfile changes retain both mobile and desktop coverage', () => {
  const checks = selectChecks(['bun.lock'], false)
  assert.equal(checks.android, true)
  assert.equal(checks.ios, true)
  assert.equal(checks.macos, true)
})

test('Harness patches retain both mobile and desktop coverage', () => {
  const checks = selectChecks(
    ['patches/@react-native-harness+cli+1.6.0.patch'],
    false,
  )
  assert.equal(checks.android, true)
  assert.equal(checks.ios, true)
  assert.equal(checks.macos, true)
})

test('Ruby dependency changes only select macOS', () => {
  const checks = selectChecks(['examples/react-native/Gemfile'], false)
  assert.equal(checks.macos, true)
  assert.equal(checks.ios, false)
  assert.equal(checks.android, false)
})

test('Swift package changes select iOS without Android', () => {
  for (const file of [
    'packages/react-native-nitro-sqlite/Package.swift',
    'packages/integrations/react-native/vec/Package.swift',
    'patches/react-native-screens+4.30.0.patch',
  ]) {
    const checks = selectChecks([file], false)
    assert.equal(checks.ios, true)
    assert.equal(checks.android, false)
  }
})

test('a full run selects every check even without file changes', () => {
  assert.ok(Object.values(selectChecks([], true)).every(Boolean))
})

test('ordered exclusions can be followed by explicit inclusions', () => {
  assert.equal(
    matchesPaths('src/tests/special.ts', [
      'src/**',
      '!src/tests/**',
      'src/tests/special.ts',
    ]),
    true,
  )
  assert.equal(
    matchesPaths('src/tests/other.ts', [
      'src/**',
      '!src/tests/**',
      'src/tests/special.ts',
    ]),
    false,
  )
})

for (const file of ['package.json', '.release-please-manifest.json']) {
  test(`the CLI routes real Git commits for ${file}`, () => {
    const directory = mkdtempSync(join(tmpdir(), 'nitro-ci-routing-'))
    try {
      execFileSync('git', ['init', '-q'], { cwd: directory })
      writeFileSync(join(directory, file), '{}\n')
      execFileSync('git', ['add', '.'], { cwd: directory })
      execFileSync(
        'git',
        [
          '-c',
          'user.name=CI Test',
          '-c',
          'user.email=ci@example.invalid',
          '-c',
          'commit.gpgsign=false',
          'commit',
          '-qm',
          'chore: create fixture',
        ],
        { cwd: directory },
      )
      const base = execFileSync('git', ['rev-parse', 'HEAD'], {
        cwd: directory,
        encoding: 'utf8',
      }).trim()
      writeFileSync(join(directory, file), '{"changed":true}\n')
      execFileSync('git', ['add', '.'], { cwd: directory })
      execFileSync(
        'git',
        [
          '-c',
          'user.name=CI Test',
          '-c',
          'user.email=ci@example.invalid',
          '-c',
          'commit.gpgsign=false',
          'commit',
          '-qm',
          'chore: update fixture',
        ],
        { cwd: directory },
      )
      const output = join(directory, 'output')
      execFileSync(process.execPath, [join(root, 'scripts/ci.ts')], {
        cwd: directory,
        env: {
          ...process.env,
          CI_BASE_SHA: base,
          CI_FULL: 'false',
          GITHUB_OUTPUT: output,
        },
      })
      const values = readFileSync(output, 'utf8')
      assert.match(values, /release=true\n/)
      assert.match(values, /dependencies=true\n/)
      const isPackageManifest = file === 'package.json'
      assert.ok(values.includes(`typescript=${isPackageManifest}\n`))
      assert.ok(values.includes(`android=${isPackageManifest}\n`))
      assert.ok(values.includes(`ios=${isPackageManifest}\n`))
      assert.ok(values.includes(`macos=${isPackageManifest}\n`))
    } finally {
      rmSync(directory, { recursive: true, force: true })
    }
  })
}

test('the iOS SwiftPM matrix uses Xcode 27 and builds before booting the simulator', () => {
  const workflow = readFileSync(
    join(root, '.github/workflows/test-harness-ios.yml'),
    'utf8',
  )
  const match = workflow.match(
    /fromJSON\(inputs.full && '([^']+)' \|\| '([^']+)'\)/,
  )
  assert.ok(match)
  assert.deepEqual(JSON.parse(match[1]), [{ xcode: '27.0' }, { xcode: '27.1' }])
  assert.deepEqual(JSON.parse(match[2]), [{ xcode: '27.0' }])
  assert.match(workflow, /runs-on: xcode-27/)
  assert.match(workflow, /-project RNNitroSQLiteExample\.xcodeproj/)
  assert.match(
    workflow,
    /name: Generate Swift packages\b[\s\S]*name: Build App\b[\s\S]*name: Start iOS simulator\b/,
  )
})

function enabled(checks: ReturnType<typeof selectChecks>): string[] {
  return Object.entries(checks)
    .filter(([, selected]) => selected)
    .map(([name]) => name)
}
