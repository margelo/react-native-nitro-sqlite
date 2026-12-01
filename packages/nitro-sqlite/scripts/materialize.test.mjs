import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { test } from 'node:test'

test('materializes canonical files, keeps unchanged outputs, and prunes removed sources', (context) => {
  const fixture = createFixture(context)
  runMaterializer(fixture)
  const header = join(fixture.host, 'cpp/SQLiteTypes.hpp')
  assert.equal(
    readFileSync(header, 'utf8'),
    '#include <NitroSQLite/ColumnType.hpp>',
  )
  assert.equal(
    readFileSync(join(fixture.host, 'src/index.ts'), 'utf8'),
    "import type { HybridObject } from 'nitro-core'",
  )
  assert.equal(
    readFileSync(join(fixture.host, 'src/nitro.ts'), 'utf8'),
    'host installation',
  )
  const initial = statSync(header, { bigint: true })
  runMaterializer(fixture)
  const repeated = statSync(header, { bigint: true })
  assert.equal(repeated.ino, initial.ino)
  assert.equal(repeated.mtimeNs, initial.mtimeNs)
  rmSync(join(fixture.canonical, 'cpp/SQLiteTypes.hpp'))
  runMaterializer(fixture)
  assert.equal(existsSync(header), false)
  assert.equal(
    readFileSync(join(fixture.host, 'src/nitro.ts'), 'utf8'),
    'host installation',
  )
})

test('rejects incomplete canonical input before replacing existing output', (context) => {
  const fixture = createFixture(context)
  runMaterializer(fixture)
  writeFileSync(join(fixture.canonical, 'src/index.ts'), 'changed source')
  rmSync(join(fixture.canonical, 'THIRD_PARTY_NOTICES.md'))
  const result = runMaterializer(fixture, false)
  assert.notEqual(result.status, 0)
  assert.equal(
    readFileSync(join(fixture.host, 'src/index.ts'), 'utf8'),
    "import type { HybridObject } from 'nitro-core'",
  )
})

test('runs from a complete package archive without the canonical workspace', (context) => {
  const fixture = createFixture(context)
  runMaterializer(fixture)
  rmSync(fixture.canonical, { recursive: true })
  runMaterializer(fixture)
  rmSync(join(fixture.host, 'cpp/sqlite/sqlite3.c'))
  assert.notEqual(runMaterializer(fixture, false).status, 0)
})

function createFixture(context) {
  const root = mkdtempSync(join(tmpdir(), 'sqlite-materialize-'))
  context.after(() => rmSync(root, { recursive: true, force: true }))
  const canonical = join(root, 'nitro-sqlite-core')
  const host = join(root, 'nitro-sqlite')
  for (const directory of ['src', 'cpp/sqlite', 'cpp/hybridObjects', 'scripts'])
    mkdirSync(join(canonical, directory), { recursive: true })
  for (const directory of ['scripts', 'platform/src', 'platform/cpp'])
    mkdirSync(join(host, directory), { recursive: true })
  cpSync(
    join(dirname(fileURLToPath(import.meta.url)), 'materialize.mjs'),
    join(host, 'scripts/materialize.mjs'),
  )
  writeFileSync(
    join(canonical, 'src/index.ts'),
    "import type { HybridObject } from 'nitro-core'",
  )
  cpSync(
    join(dirname(fileURLToPath(import.meta.url)), 'materialize-sources.mjs'),
    join(canonical, 'scripts/materialize-sources.mjs'),
  )
  writeFileSync(
    join(canonical, 'cpp/hybridObjects/HybridNitroSQLite.cpp'),
    'native SQLite implementation',
  )
  writeFileSync(
    join(canonical, 'cpp/SQLiteTypes.hpp'),
    '#include <NitroSQLite/ColumnType.hpp>',
  )
  writeFileSync(join(canonical, 'cpp/sqlite/sqlite3.c'), 'sqlite C source')
  writeFileSync(join(canonical, 'THIRD_PARTY_NOTICES.md'), 'notices')
  writeFileSync(join(host, 'platform/src/nitro.ts'), 'host installation')
  return { canonical, host }
}

function runMaterializer(fixture, shouldSucceed = true) {
  const result = spawnSync(
    process.execPath,
    [join(fixture.host, 'scripts/materialize.mjs')],
    {
      encoding: 'utf8',
      env: { ...process.env, NITRO_SQLITE_SOURCE_ROOT: fixture.canonical },
    },
  )
  if (shouldSucceed) assert.equal(result.status, 0, result.stderr)
  return result
}
