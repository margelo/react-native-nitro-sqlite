import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import {
  cpSync,
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { test } from 'node:test'

const source = resolve(dirname(fileURLToPath(import.meta.url)), '..')

test('materializes shared helpers and prefixed headers without another SQLite engine', () => {
  const result = run(source)
  assert.equal(result.status, 0, result.stderr)
  const helpers = readFileSync(join(source, 'src/helpers.ts'), 'utf8')
  assert.ok(helpers.includes("from 'nitro-sqlite'"))
  assert.ok(!helpers.includes("from 'react-native-nitro-sqlite'"))
  assert.ok(
    readFileSync(join(source, 'cpp/vendor/sqlite/sqlite3.h'), 'utf8').includes(
      'sqlite3-symbol-prefix.h',
    ),
  )
  assert.equal(existsSync(join(source, 'cpp/vendor/sqlite/sqlite3.c')), false)
  const before = statSync(join(source, 'src/helpers.ts'), { bigint: true })
  assert.equal(run(source).status, 0)
  assert.equal(
    statSync(join(source, 'src/helpers.ts'), { bigint: true }).mtimeNs,
    before.mtimeNs,
  )
})

test('complete archives work without sibling sources and incomplete archives fail', (context) => {
  const directory = mkdtempSync(join(tmpdir(), 'nitro-sqlite-vec-archive-'))
  context.after(() => rmSync(directory, { recursive: true, force: true }))
  for (const entry of ['scripts', 'src', 'cpp']) {
    cpSync(join(source, entry), join(directory, entry), { recursive: true })
  }
  assert.equal(run(directory).status, 0)
  rmSync(join(directory, 'cpp/vendor/sqlite/sqlite3-symbol-prefix.h'))
  const incomplete = run(directory)
  assert.notEqual(incomplete.status, 0)
  assert.match(incomplete.stderr, /complete package archive/)
})

function run(directory) {
  return spawnSync(
    process.execPath,
    [join(directory, 'scripts/materialize.mjs')],
    {
      encoding: 'utf8',
      env: {
        ...process.env,
        NITRO_SQLITE_VEC_SOURCE_ROOT: '',
        NITRO_SQLITE_SOURCE_ROOT: '',
      },
    },
  )
}
