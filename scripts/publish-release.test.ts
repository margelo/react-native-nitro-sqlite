import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import {
  existsSync,
  mkdtempSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { validateRepositoryMetadata } from './publish-release.ts'

const script = fileURLToPath(new URL('./publish-release.ts', import.meta.url))
const reactNativePackages = [
  'react-native-nitro-sqlite',
  'react-native-nitro-sqlite-vec',
  'react-native-nitro-sqlite-drizzle',
  'react-native-nitro-sqlite-kysely',
  'react-native-nitro-sqlite-mikro-orm',
  'react-native-nitro-sqlite-typeorm',
]
const nitroUIPackages = [
  'nitro-sqlite',
  'nitro-sqlite-vec',
  'nitro-sqlite-drizzle',
  'nitro-sqlite-kysely',
  'nitro-sqlite-mikro-orm',
  'nitro-sqlite-typeorm',
]
const releasePackages = [...reactNativePackages, ...nitroUIPackages]

test('publishing validates all packages and publishers before publishing in dependency order', () => {
  const result = runPublication()
  assert.equal(result.status, 0, result.stderr)
  const publish = result.calls.findIndex((line) => line.startsWith('npm:'))
  assert.ok(publish > 0)
  const preflight = result.calls.slice(0, publish)
  for (const name of releasePackages) {
    assert.ok(preflight.includes(`bun:${name}:run typecheck`), name)
    assert.ok(preflight.includes(`bun:${name}:run prepublishOnly`), name)
    assert.ok(preflight.includes(`trusted:${name}`), name)
  }
  for (const name of reactNativePackages)
    assert.ok(preflight.includes(`bun:${name}:run lint`), name)
  for (const name of nitroUIPackages)
    assert.ok(!preflight.includes(`bun:${name}:run lint`), name)
  assert.deepEqual(
    result.calls.filter((line) => line.startsWith('npm:')),
    releasePackages.map(
      (name) =>
        `npm:${name}:publish --access public --provenance --tag latest --workspaces=false --ignore-scripts`,
    ),
  )
})

test('a prerelease publishes every package to its channel tag', () => {
  const result = runPublication({}, '11.0.0-alpha.0')
  assert.equal(result.status, 0, result.stderr)
  assert.deepEqual(
    result.calls
      .filter((line) => line.startsWith('npm:'))
      .map((line) => line.split(':')[1]),
    releasePackages,
  )
  assert.ok(
    result.calls
      .filter((line) => line.startsWith('npm:'))
      .every((line) => line.includes(' --tag alpha ')),
  )
})

test('a prerelease of packages without a stable release publishes to latest and then tags its channel', () => {
  const result = runPublication(
    { PUBLISH_TEST_PRERELEASE_LATEST: '11.0.0-alpha.0' },
    '11.0.0-alpha.1',
  )
  assert.equal(result.status, 0, result.stderr)
  const npm = result.calls.filter((line) => line.startsWith('npm:'))
  for (const name of reactNativePackages)
    assert.ok(
      npm.includes(
        `npm:${name}:publish --access public --provenance --tag alpha --workspaces=false --ignore-scripts`,
      ),
      name,
    )
  for (const name of nitroUIPackages)
    assert.ok(
      npm.includes(
        `npm:${name}:publish --access public --provenance --tag latest --workspaces=false --ignore-scripts`,
      ),
      name,
    )
  assert.deepEqual(
    npm.filter((line) => line.includes(':dist-tag ')),
    nitroUIPackages.map(
      (name) =>
        `npm:${name}:dist-tag add ${name}@11.0.0-alpha.1 alpha --workspaces=false`,
    ),
  )
  assert.ok(
    npm
      .slice(-nitroUIPackages.length)
      .every((line) => line.includes(':dist-tag ')),
  )
})

test('an npm without trusted dist-tag support prevents publishing a prerelease to latest', () => {
  const result = runPublication(
    {
      PUBLISH_TEST_PRERELEASE_LATEST: '11.0.0-alpha.0',
      PUBLISH_TEST_NPM_VERSION: '11.19.1',
    },
    '11.0.0-alpha.1',
  )
  assert.notEqual(result.status, 0)
  assert.match(result.stderr, /npm 11\.19\.1 cannot move dist-tags/)
  assert.equal(
    result.calls.some((line) => line.startsWith('npm:')),
    false,
  )
})

test('a failed TypeORM prepublish build prevents every npm upload', () => {
  const name = 'react-native-nitro-sqlite-typeorm'
  const result = runPublication({ PUBLISH_TEST_FAIL_BUILD: name })
  assert.notEqual(result.status, 0)
  assert.ok(result.calls.includes(`bun:${name}:run prepublishOnly`))
  assert.equal(
    result.calls.some((line) => line.startsWith('npm:')),
    false,
  )
})

for (const name of [
  'react-native-nitro-sqlite-vec',
  'react-native-nitro-sqlite-typeorm',
  'nitro-sqlite',
]) {
  test(`${name} validation failure prevents publishing any package`, () => {
    const result = runPublication({ PUBLISH_TEST_FAIL_VALIDATION: name })
    assert.notEqual(result.status, 0)
    assert.ok(result.calls.includes(`bun:${name}:run typecheck`))
    assert.equal(
      result.calls.some((line) => line.startsWith('npm:')),
      false,
    )
  })
}

for (const name of [
  'react-native-nitro-sqlite-mikro-orm',
  'react-native-nitro-sqlite-typeorm',
  'nitro-sqlite-typeorm',
]) {
  test(`${name} trusted publisher failure prevents publishing any package`, () => {
    const result = runPublication({ PUBLISH_TEST_FAIL_OIDC: name })
    assert.notEqual(result.status, 0)
    assert.match(result.stderr, /OIDC exchange failed/)
    assert.ok(result.calls.includes(`trusted:${name}`))
    assert.equal(
      result.calls.some((line) => line.startsWith('npm:')),
      false,
    )
  })
}

test('retry skips a package already published from the selected commit', () => {
  const result = runPublication({
    PUBLISH_TEST_EXISTING_PACKAGE: 'react-native-nitro-sqlite',
  })
  assert.equal(result.status, 0, result.stderr)
  assert.deepEqual(
    result.calls
      .filter((line) => line.startsWith('npm:'))
      .map((line) => line.split(':')[1]),
    releasePackages.slice(1),
  )
})

test('retry skips TypeORM publication and its publisher check when already published from the selected commit', () => {
  const result = runPublication({
    PUBLISH_TEST_EXISTING_PACKAGE: 'react-native-nitro-sqlite-typeorm',
    PUBLISH_TEST_FAIL_OIDC: 'react-native-nitro-sqlite-typeorm',
  })
  assert.equal(result.status, 0, result.stderr)
  assert.equal(
    result.calls.filter((line) => line.startsWith('npm:')).length,
    releasePackages.length - 1,
  )
  assert.equal(
    result.calls.some((line) =>
      line.startsWith('npm:react-native-nitro-sqlite-typeorm:'),
    ),
    false,
  )
  assert.equal(
    result.calls.includes('trusted:react-native-nitro-sqlite-typeorm'),
    false,
  )
})

test('a TypeORM version from a different commit prevents publishing any package', () => {
  const result = runPublication({
    PUBLISH_TEST_EXISTING_PACKAGE: 'react-native-nitro-sqlite-typeorm',
    PUBLISH_TEST_EXISTING_COMMIT: 'different-commit',
  })
  assert.notEqual(result.status, 0)
  assert.match(
    result.stderr,
    /react-native-nitro-sqlite-typeorm@1.0.0 belongs to a different commit/,
  )
  assert.equal(
    result.calls.some((line) => line.startsWith('npm:')),
    false,
  )
})

test('a retry continues when npm still processes a version from the same commit', () => {
  const result = runPublication({ PUBLISH_TEST_CORE_STAGED: '1' })
  assert.equal(result.status, 0, result.stderr)
  assert.match(result.stderr, /previously staged version/)
  assert.deepEqual(
    result.calls
      .filter((line) => line.startsWith('npm:'))
      .map((line) => line.split(':')[1]),
    releasePackages,
  )
})

test('every published package names this repository and its directory', () => {
  const original = process.cwd()
  try {
    process.chdir(fileURLToPath(new URL('..', import.meta.url)))
    validateRepositoryMetadata('margelo/nitro-sqlite')
  } finally {
    process.chdir(original)
  }
})

test('a package without repository metadata prevents publishing any package', () => {
  const result = runPublication({}, '1.0.0', 'nitro-sqlite')
  assert.notEqual(result.status, 0)
  assert.match(
    result.stderr,
    /Error: nitro-sqlite: repository must have url git\+https:\/\/github\.com\/margelo\/nitro-sqlite\.git/,
  )
  assert.deepEqual(result.calls, [])
})

test('other npm publish failures stop before the next package', () => {
  const result = runPublication({ PUBLISH_TEST_CORE_FAILS: '1' })
  assert.notEqual(result.status, 0)
  assert.match(result.stderr, /react-native-nitro-sqlite: npm publish failed/)
  assert.equal(result.calls.filter((line) => line.startsWith('npm:')).length, 1)
})

function runPublication(
  extraEnv: Record<string, string> = {},
  version = '1.0.0',
  packageWithoutRepository?: string,
) {
  const directory = mkdtempSync(join(tmpdir(), 'nitro-publish-test-'))
  const project = join(directory, 'project')
  const bin = join(directory, 'bin')
  const log = join(directory, 'calls.log')
  const preload = join(directory, 'network.mjs')
  try {
    mkdirSync(project)
    mkdirSync(bin)
    const integrations = ['vec', 'drizzle', 'kysely', 'mikro-orm', 'typeorm']
    for (const [path, name] of [
      ['.', 'workspace'],
      ['examples/react-native', 'react-native-nitro-sqlite-example'],
      [
        'examples/react-native/macos',
        'react-native-nitro-sqlite-example-macos',
      ],
      ['packages/react-native-nitro-sqlite', 'react-native-nitro-sqlite'],
      ...integrations.map((name) => [
        `packages/integrations/react-native/${name}`,
        `react-native-nitro-sqlite-${name}`,
      ]),
      ['packages/nitro-sqlite', 'nitro-sqlite'],
      ...integrations.map((name) => [
        `packages/integrations/nitro-ui/${name}`,
        `nitro-sqlite-${name}`,
      ]),
    ]) {
      mkdirSync(join(project, path), { recursive: true })
      writeFileSync(
        join(project, path, 'package.json'),
        JSON.stringify({
          name,
          version,
          scripts: name.startsWith('react-native-nitro-sqlite')
            ? { lint: 'eslint' }
            : {},
          devDependencies: {
            'react-native-nitro-sqlite': version,
            'nitro-sqlite': version,
          },
          dependencies: Object.fromEntries(
            releasePackages.map((dependency) => [dependency, version]),
          ),
          repository:
            name === packageWithoutRepository
              ? undefined
              : {
                  type: 'git',
                  url: 'git+https://github.com/margelo/nitro-sqlite.git',
                  directory: path,
                },
        }),
      )
    }
    const git = (...args: string[]) =>
      execFileSync('git', args, { cwd: project, encoding: 'utf8' }).trim()
    git('init', '-b', 'main')
    git('config', 'user.name', 'Christoph Pader')
    git('config', 'user.email', 'release-test@example.invalid')
    git('config', 'commit.gpgsign', 'false')
    git('add', '.')
    git('commit', '-m', 'chore: create disposable publication fixture')
    git('tag', `v${version}`)
    for (const command of ['bun', 'npm']) {
      writeFileSync(
        join(bin, command),
        [
          '#!/bin/bash',
          'if [ "$*" = "--version" ]; then echo "${PUBLISH_TEST_NPM_VERSION:-11.21.3}"; exit 0; fi',
          'package_name=$(node -p "require(process.cwd() + \'/package.json\').name")',
          'printf "%s:%s:%s\\n" "' +
            command +
            '" "$package_name" "$*" >> "$PUBLISH_TEST_LOG"',
          'if [ "' +
            command +
            '" = "bun" ] && [ "$package_name" = "$PUBLISH_TEST_FAIL_VALIDATION" ] && [ "$*" = "run typecheck" ]; then exit 1; fi',
          'if [ "' +
            command +
            '" = "bun" ] && [ "$package_name" = "$PUBLISH_TEST_FAIL_BUILD" ] && [ "$*" = "run prepublishOnly" ]; then exit 1; fi',
          'if [ "' +
            command +
            '" = "npm" ] && [ "$package_name" = "react-native-nitro-sqlite" ] && [ -n "$PUBLISH_TEST_CORE_STAGED" ]; then echo "npm error 409 Conflict - Cannot publish over previously staged version \\"' +
            version +
            '\\"." >&2; exit 1; fi',
          'if [ "' +
            command +
            '" = "npm" ] && [ "$package_name" = "react-native-nitro-sqlite" ] && [ -n "$PUBLISH_TEST_CORE_FAILS" ]; then echo "npm error 403 Forbidden" >&2; exit 1; fi',
        ].join('\n'),
        { mode: 0o755 },
      )
    }
    writeFileSync(
      preload,
      [
        "import { appendFileSync, existsSync, readFileSync } from 'node:fs'",
        'globalThis.fetch = async (input) => {',
        '  const url = String(input)',
        "  if (url.startsWith('https://oidc.example.invalid')) return Response.json({ value: 'fixture-identity' })",
        "  const name = decodeURIComponent(url.split('/').at(url.includes('/token/exchange/') ? -1 : -2))",
        "  if (url.includes('/token/exchange/')) {",
        "    appendFileSync(process.env.PUBLISH_TEST_LOG, 'trusted:' + name + '\\n')",
        "    if (name === process.env.PUBLISH_TEST_FAIL_OIDC) return new Response('', { status: 403 })",
        "    return Response.json({ token: 'fixture-exchange' })",
        '  }',
        "  if (url.endsWith('/latest')) return Response.json({ version: process.env.PUBLISH_TEST_PRERELEASE_LATEST && name.startsWith('nitro-sqlite') ? process.env.PUBLISH_TEST_PRERELEASE_LATEST : '0.9.0' })",
        "  if (url.endsWith('/' + process.env.PUBLISH_TEST_VERSION)) {",
        "    const calls = existsSync(process.env.PUBLISH_TEST_LOG) ? readFileSync(process.env.PUBLISH_TEST_LOG, 'utf8') : ''",
        '    if (name === process.env.PUBLISH_TEST_EXISTING_PACKAGE) return Response.json({ gitHead: process.env.PUBLISH_TEST_EXISTING_COMMIT ?? process.env.PUBLISH_TEST_COMMIT })',
        "    if (calls.includes('npm:' + name + ':')) return Response.json({ gitHead: process.env.PUBLISH_TEST_COMMIT })",
        "    return new Response('', { status: 404 })",
        '  }',
        "  throw new Error('Unexpected network request: ' + url)",
        '}',
      ].join('\n'),
    )
    const result = spawnSync(
      process.execPath,
      ['--import', preload, script, version],
      {
        cwd: project,
        encoding: 'utf8',
        env: {
          ...process.env,
          ...extraEnv,
          PATH: bin + ':' + process.env.PATH,
          GITHUB_REPOSITORY: 'margelo/nitro-sqlite',
          PUBLISH_TEST_LOG: log,
          PUBLISH_TEST_VERSION: version,
          PUBLISH_TEST_COMMIT: git('rev-parse', 'HEAD'),
          ACTIONS_ID_TOKEN_REQUEST_URL: 'https://oidc.example.invalid/token',
          ACTIONS_ID_TOKEN_REQUEST_TOKEN: 'fixture-request',
        },
      },
    )
    return {
      status: result.status,
      stderr: result.stderr,
      calls: existsSync(log)
        ? readFileSync(log, 'utf8').trim().split('\n')
        : [],
    }
  } finally {
    rmSync(directory, { recursive: true, force: true })
  }
}
