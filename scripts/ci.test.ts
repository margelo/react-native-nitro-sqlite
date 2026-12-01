import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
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
  const checks = selectChecks(['example/expo/app.json'], false)
  assert.equal(checks.expo_plugin, true)
  assert.equal(checks.android, false)
  assert.equal(checks.ios, false)
})

test('release configuration changes only select release automation checks', () => {
  for (const file of [
    'release-please-config.json',
    '.release-please-manifest.json',
  ]) {
    assert.deepEqual(enabled(selectChecks([file], false)), ['release'], file)
  }
})

test('platform changes only select their platform', () => {
  assert.deepEqual(
    enabled(selectChecks(['example/android/app/build.gradle'], false)),
    ['android', 'android_configuration'],
  )
  assert.deepEqual(enabled(selectChecks(['example/ios/Podfile'], false)), [
    'ios',
    'ios_linkage',
  ])
  assert.deepEqual(enabled(selectChecks(['example/macos/Podfile'], false)), [
    'macos',
  ])
})

test('shared native sources retain lifecycle and platform coverage', () => {
  const checks = selectChecks(
    [
      'packages/react-native-nitro-sqlite/cpp/NitroSQLiteDatabaseConnections.cpp',
    ],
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
    ['packages/react-native-nitro-sqlite-mikro-orm/metro.js'],
    false,
  )
  assert.equal(checks.android, true)
  assert.equal(checks.ios, true)
})

test('TypeORM adapter changes retain type, docs, and native integration coverage', () => {
  const checks = selectChecks(
    ['packages/react-native-nitro-sqlite-typeorm/src/index.ts'],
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
    'example/src/tests/connection.test.ts',
    'packages/react-native-nitro-sqlite-vec/src/index.ts',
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

test('Ruby dependency changes retain both Apple platforms', () => {
  const checks = selectChecks(['example/Gemfile'], false)
  assert.equal(checks.ios, true)
  assert.equal(checks.macos, true)
  assert.equal(checks.android, false)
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

test('the CLI routes real Git commits', () => {
  const directory = mkdtempSync(join(tmpdir(), 'nitro-ci-routing-'))
  try {
    execFileSync('git', ['init', '-q'], { cwd: directory })
    writeFileSync(join(directory, 'package.json'), '{}\n')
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
    writeFileSync(join(directory, 'package.json'), '{"changed":true}\n')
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
    assert.match(values, /typescript=true\n/)
    assert.match(values, /android=true\n/)
    assert.match(values, /dependencies=true\n/)
  } finally {
    rmSync(directory, { recursive: true, force: true })
  }
})

test('the real iOS Podfile honors both CI matrix modes and retains the local default', () => {
  const script = `
    module Pod
      class Config
        def self.instance = new
        def installation_root = '/stub'
      end
      module Executable
        def self.execute_command(*) = '/stub/react_native_pods.rb'
      end
      module UI
        def self.puts(*) = nil
      end
    end
    class String
      def green = self
    end
    def require(*) = true
    def min_ios_version_supported = '15.1'
    def platform(*) = nil
    def prepare_react_native_project! = nil
    def use_frameworks!(linkage:) = STDOUT.puts("frameworks=#{linkage}")
    def target(*) = yield
    def use_native_modules! = { reactNativePath: '/stub' }
    def use_react_native!(**) = nil
    def post_install(*) = nil
    load ARGV.fetch(0)
  `
  for (const [mode, expected] of [
    ['static', 'frameworks=static'],
    ['', ''],
    [undefined, 'frameworks=static'],
  ]) {
    const env = { ...process.env }
    if (mode === undefined) {
      delete env.USE_FRAMEWORKS
    } else {
      env.USE_FRAMEWORKS = mode
    }
    const result = spawnSync(
      'ruby',
      ['-e', script, join(root, 'example/ios/Podfile')],
      { env, encoding: 'utf8' },
    )
    assert.equal(result.status, 0, result.stderr)
    assert.equal(result.stdout.trim(), expected)
  }
})

test('the iOS matrix adds linkage and Xcode configurations only when selected', () => {
  const workflow = readFileSync(
    join(root, '.github/workflows/test-harness-ios.yml'),
    'utf8',
  )
  const match = workflow.match(
    /fromJSON\(inputs.full && '([^']+)' \|\| inputs.linkage && '([^']+)' \|\| '([^']+)'\)/,
  )
  assert.ok(match)
  const [full, linkage, routine] = match
    .slice(1)
    .map((matrix): unknown => JSON.parse(matrix))
  const staticFrameworks = {
    name: 'static_frameworks',
    frameworks: 'static',
    xcode: '26.5',
  }
  const noFrameworks = { name: 'no_frameworks', frameworks: '', xcode: '26.5' }
  assert.deepEqual(routine, [staticFrameworks])
  assert.deepEqual(linkage, [staticFrameworks, noFrameworks])
  assert.deepEqual(full, [
    staticFrameworks,
    noFrameworks,
    { name: 'static_frameworks', frameworks: 'static', xcode: '26.2' },
  ])
})

test('linkage-sensitive iOS changes select both framework modes', () => {
  for (const file of [
    'packages/react-native-nitro-sqlite/RNNitroSQLite.podspec',
    'packages/react-native-nitro-sqlite/ios/sqlite-config.rb',
    'example/ios/Podfile',
  ]) {
    assert.equal(selectChecks([file], false).ios_linkage, true, file)
  }
  const sharedSource = selectChecks(
    ['packages/react-native-nitro-sqlite/cpp/NitroSQLiteOperations.cpp'],
    false,
  )
  assert.equal(sharedSource.ios, true)
  assert.equal(sharedSource.ios_linkage, false)
})

function enabled(checks: ReturnType<typeof selectChecks>): string[] {
  return Object.entries(checks)
    .filter(([, selected]) => selected)
    .map(([name]) => name)
}
