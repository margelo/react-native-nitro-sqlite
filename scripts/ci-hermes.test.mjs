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
  assert.doesNotMatch(job, /pull_request\.draft|continue-on-error/)
  const command = job.match(
    /name: Run both Hermes conversion executables\n\s+run: (.+)/,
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
