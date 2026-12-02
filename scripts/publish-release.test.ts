import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import {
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

const script = fileURLToPath(new URL('./publish-release.ts', import.meta.url))

test('publishing validates all packages and publishers before publishing in dependency order', () => {
  const result = runPublication()
  assert.equal(result.status, 0, result.stderr)
  const publish = result.calls.findIndex((line) => line.startsWith('npm:'))
  assert.ok(publish > 0)
  for (const name of [
    'react-native-nitro-sqlite',
    'react-native-nitro-sqlite-vec',
    'react-native-nitro-sqlite-drizzle',
    'react-native-nitro-sqlite-kysely',
    'react-native-nitro-sqlite-mikro-orm',
    'react-native-nitro-sqlite-typeorm',
  ]) {
    const preflight = result.calls.slice(0, publish)
    assert.ok(preflight.includes(`bun:${name}:run typecheck`))
    assert.ok(preflight.includes(`bun:${name}:run lint`))
    assert.ok(preflight.includes(`bun:${name}:run prepublishOnly`))
    assert.ok(preflight.includes(`trusted:${name}`))
  }
  assert.deepEqual(
    result.calls.filter((line) => line.startsWith('npm:')),
    [
      'npm:react-native-nitro-sqlite:publish --access public --provenance --tag latest --workspaces=false --ignore-scripts',
      'npm:react-native-nitro-sqlite-vec:publish --access public --provenance --tag latest --workspaces=false --ignore-scripts',
      'npm:react-native-nitro-sqlite-drizzle:publish --access public --provenance --tag latest --workspaces=false --ignore-scripts',
      'npm:react-native-nitro-sqlite-kysely:publish --access public --provenance --tag latest --workspaces=false --ignore-scripts',
      'npm:react-native-nitro-sqlite-mikro-orm:publish --access public --provenance --tag latest --workspaces=false --ignore-scripts',
      'npm:react-native-nitro-sqlite-typeorm:publish --access public --provenance --tag latest --workspaces=false --ignore-scripts',
    ],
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
  const published = result.calls.filter((line) => line.startsWith('npm:'))
  assert.equal(published.length, 5)
  assert.match(published[0]!, /^npm:react-native-nitro-sqlite-vec:/)
  assert.match(published[1]!, /^npm:react-native-nitro-sqlite-drizzle:/)
  assert.match(published[2]!, /^npm:react-native-nitro-sqlite-kysely:/)
  assert.match(published[3]!, /^npm:react-native-nitro-sqlite-mikro-orm:/)
  assert.match(published[4]!, /^npm:react-native-nitro-sqlite-typeorm:/)
})

test('retry skips TypeORM publication and its publisher check when already published from the selected commit', () => {
  const result = runPublication({
    PUBLISH_TEST_EXISTING_PACKAGE: 'react-native-nitro-sqlite-typeorm',
    PUBLISH_TEST_FAIL_OIDC: 'react-native-nitro-sqlite-typeorm',
  })
  assert.equal(result.status, 0, result.stderr)
  assert.equal(result.calls.filter((line) => line.startsWith('npm:')).length, 5)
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
    [
      'react-native-nitro-sqlite',
      'react-native-nitro-sqlite-vec',
      'react-native-nitro-sqlite-drizzle',
      'react-native-nitro-sqlite-kysely',
      'react-native-nitro-sqlite-mikro-orm',
      'react-native-nitro-sqlite-typeorm',
    ],
  )
})

test('other npm publish failures stop before the next package', () => {
  const result = runPublication({ PUBLISH_TEST_CORE_FAILS: '1' })
  assert.notEqual(result.status, 0)
  assert.match(result.stderr, /react-native-nitro-sqlite: npm publish failed/)
  assert.equal(result.calls.filter((line) => line.startsWith('npm:')).length, 1)
})

function runPublication(extraEnv: Record<string, string> = {}) {
  const directory = mkdtempSync(join(tmpdir(), 'nitro-publish-test-'))
  const project = join(directory, 'project')
  const bin = join(directory, 'bin')
  const log = join(directory, 'calls.log')
  const preload = join(directory, 'network.mjs')
  try {
    mkdirSync(project)
    mkdirSync(bin)
    for (const [path, name] of [
      ['.', 'workspace'],
      ['examples/react-native', 'react-native-nitro-sqlite-example'],
      [
        'examples/react-native/macos',
        'react-native-nitro-sqlite-example-macos',
      ],
      ['packages/react-native-nitro-sqlite', 'react-native-nitro-sqlite'],
      ...['vec', 'drizzle', 'kysely', 'mikro-orm', 'typeorm'].map((name) => [
        `packages/integrations/react-native/${name}`,
        `react-native-nitro-sqlite-${name}`,
      ]),
    ]) {
      mkdirSync(join(project, path), { recursive: true })
      writeFileSync(
        join(project, path, 'package.json'),
        JSON.stringify({
          name,
          version: '1.0.0',
          devDependencies: { 'react-native-nitro-sqlite': '1.0.0' },
          dependencies: {
            'react-native-nitro-sqlite': '1.0.0',
            'react-native-nitro-sqlite-vec': '1.0.0',
            'react-native-nitro-sqlite-drizzle': '1.0.0',
            'react-native-nitro-sqlite-kysely': '1.0.0',
            'react-native-nitro-sqlite-mikro-orm': '1.0.0',
            'react-native-nitro-sqlite-typeorm': '1.0.0',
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
    git('tag', 'v1.0.0')
    for (const command of ['bun', 'npm']) {
      writeFileSync(
        join(bin, command),
        [
          '#!/bin/bash',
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
            '" = "npm" ] && [ "$package_name" = "react-native-nitro-sqlite" ] && [ -n "$PUBLISH_TEST_CORE_STAGED" ]; then echo "npm error 409 Conflict - Cannot publish over previously staged version \\"1.0.0\\"." >&2; exit 1; fi',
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
        "  const name = ['react-native-nitro-sqlite-vec', 'react-native-nitro-sqlite-drizzle', 'react-native-nitro-sqlite-kysely', 'react-native-nitro-sqlite-mikro-orm', 'react-native-nitro-sqlite-typeorm'].find((addon) => url.includes(addon)) ?? 'react-native-nitro-sqlite'",
        "  if (url.includes('/token/exchange/')) {",
        "    appendFileSync(process.env.PUBLISH_TEST_LOG, 'trusted:' + name + '\\n')",
        "    if (name === process.env.PUBLISH_TEST_FAIL_OIDC) return new Response('', { status: 403 })",
        "    return Response.json({ token: 'fixture-exchange' })",
        '  }',
        "  if (url.endsWith('/latest')) return Response.json({ version: '0.9.0' })",
        "  if (url.endsWith('/1.0.0')) {",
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
      ['--import', preload, script, '1.0.0'],
      {
        cwd: project,
        encoding: 'utf8',
        env: {
          ...process.env,
          ...extraEnv,
          PATH: bin + ':' + process.env.PATH,
          PUBLISH_TEST_LOG: log,
          PUBLISH_TEST_COMMIT: git('rev-parse', 'HEAD'),
          ACTIONS_ID_TOKEN_REQUEST_URL: 'https://oidc.example.invalid/token',
          ACTIONS_ID_TOKEN_REQUEST_TOKEN: 'fixture-request',
        },
      },
    )
    return {
      status: result.status,
      stderr: result.stderr,
      calls: readFileSync(log, 'utf8').trim().split('\n'),
    }
  } finally {
    rmSync(directory, { recursive: true, force: true })
  }
}
