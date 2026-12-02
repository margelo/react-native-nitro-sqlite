import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../', import.meta.url))

test('the hosted conversion job runs with the native checks and fails without its Hermes SDK', () => {
  const workflow = readFileSync(join(root, '.github/workflows/ci.yml'), 'utf8')
  assert.match(
    workflow,
    /cpp_tests: \$\{\{ steps\.select\.outputs\.cpp_tests \}\}/,
  )
  const job = workflow.split('\n  hermes:\n')[1]?.split(/\n  [\w-]+:/)[0]
  assert.ok(job)
  assert.match(
    job,
    /if: needs\.checks\.outputs\.native == 'true' && needs\.checks\.outputs\.cpp_tests == 'true'/,
  )
  assert.match(job, /run: node scripts\/setup-hermes-host\.mjs/)
  assert.match(job, /run: bun install --frozen-lockfile/)
  assert.match(job, /bun run prepare/)
  assert.match(job, /bun --cwd packages\/react-native-nitro-sqlite specs/)
  assert.match(job, /bun --cwd packages\/nitro-sqlite specs/)
  assert.doesNotMatch(job, /actions\/cache/)
  assert.doesNotMatch(job, /pull_request\.draft|continue-on-error/)
  const command = job.match(
    /name: Run Hermes conversion executables for both hosts\n\s+run: (.+)/,
  )?.[1]
  assert.ok(command)
  const env = { ...process.env }
  delete env.NITRO_SQLITE_HERMES_DIR
  const result = spawnSync('bash', ['-e', '-c', command], {
    cwd: root,
    env,
    encoding: 'utf8',
  })
  assert.equal(result.status, 1)
  assert.match(result.stderr, /NITRO_SQLITE_HERMES_DIR is required/)
})

test('host conversion tests fail when the Hermes SDK is incomplete', () => {
  const directory = mkdtempSync(join(tmpdir(), 'sqlite-hermes-missing-'))
  try {
    const result = spawnSync('bash', ['scripts/test-cpp-hermes.sh'], {
      cwd: root,
      env: { ...process.env, NITRO_SQLITE_HERMES_DIR: directory },
      encoding: 'utf8',
    })
    assert.equal(result.status, 1)
    assert.match(result.stderr, /Hermes host SDK is incomplete/)
  } finally {
    rmSync(directory, { recursive: true, force: true })
  }
})

test('isolated conversion runner retains both hosts and temporary build outputs', () => {
  const script = readFileSync(join(root, 'scripts/test-cpp-hermes.sh'), 'utf8')
  assert.match(script, /node scripts\/prepare-workspace-sources\.mjs/)
  assert.match(script, /build_dir=\$\(mktemp -d\)/)
  assert.doesNotMatch(script, /\/tmp\//)
  assert.match(script, /-DNITRO_SQLITE_STANDALONE/)
  assert.match(script, /paths: \["\.\/packages\/nitro-sqlite"\]/)
  assert.match(script, /paths: \["\.\/packages\/react-native-nitro-sqlite"\]/)
  for (const executable of [
    'queryResultsTests',
    'nativeQueryResultStandaloneTests',
    'nativeQueryResultTests',
  ]) {
    assert.ok(script.includes(`echo 'Running ${executable}'`), executable)
    assert.ok(script.includes(`"$build_dir/${executable}"`), executable)
  }
})
