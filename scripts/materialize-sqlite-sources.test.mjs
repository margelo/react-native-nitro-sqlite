import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import {
  chmodSync,
  copyFileSync,
  mkdtempSync,
  mkdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import test from 'node:test'
import { materializeSources } from '../packages/nitro-sqlite-core/scripts/materialize-sources.mjs'

test('materializes one implementation with platform overrides and stable file times', (t) => {
  const options = fixture(t)
  materializeSources(options)
  const native = join(
    options.packageDirectory,
    'cpp/hybridObjects/HybridNitroSQLite.cpp',
  )
  const before = statSync(native).mtimeMs
  assert.equal(
    readFileSync(join(options.packageDirectory, 'src/nitro.ts'), 'utf8'),
    'platform installer',
  )
  materializeSources(options)
  assert.equal(statSync(native).mtimeMs, before)
  writeFileSync(
    join(options.sharedDirectory, 'src/index.ts'),
    'updated shared API',
  )
  materializeSources(options)
  assert.equal(
    readFileSync(join(options.packageDirectory, 'src/index.ts'), 'utf8'),
    'updated shared API',
  )
})

test(
  'normalizes generated modes on reruns and preserves stricter permissions',
  {
    skip: process.platform === 'win32',
  },
  (t) => {
    const options = fixture(t)
    const source = join(options.sharedDirectory, 'src/index.ts')
    const output = join(options.packageDirectory, 'src/index.ts')
    const mode = () => statSync(output).mode & 0o777

    materializeWithUmask(options, 0o000)
    assert.equal(mode(), 0o644)

    chmodSync(output, 0o666)
    const before = statSync(output, { bigint: true })
    materializeWithUmask(options, 0o022)
    const after = statSync(output, { bigint: true })
    assert.equal(mode(), 0o644)
    assert.equal(after.ino, before.ino)
    assert.equal(after.mtimeNs, before.mtimeNs)

    rmSync(output)
    materializeWithUmask(options, 0o022)
    assert.equal(mode(), 0o644)

    rmSync(output)
    materializeWithUmask(options, 0o077)
    assert.equal(mode(), 0o600)
    materializeWithUmask(options, 0o000)
    assert.equal(mode(), 0o600)

    chmodSync(output, 0o400)
    writeFileSync(source, 'updated shared API')
    materializeWithUmask(options, 0o022)
    assert.equal(readFileSync(output, 'utf8'), 'updated shared API')
    assert.equal(mode(), 0o400)
  },
)

test('transforms shared files before applying platform overrides', (t) => {
  const options = fixture(t)
  materializeSources({
    ...options,
    transformSource: (_file, content) =>
      Buffer.from(content.toString().toUpperCase()),
  })
  assert.equal(
    readFileSync(join(options.packageDirectory, 'src/index.ts'), 'utf8'),
    'SHARED API',
  )
  assert.equal(
    readFileSync(join(options.packageDirectory, 'src/nitro.ts'), 'utf8'),
    'platform installer',
  )
})

test('the RN adapter preserves legacy C++ and vec ABI while canonical names stay neutral', (t) => {
  const options = fixture(t)
  const native =
    'namespace margelo::nitro::nitrosqlite { }\n#include <NitroSQLite/NativeQueryResult.hpp>\nnamespace margelo::nitrosqlitevec { }'
  const customType = "'margelo::nitro::nitrosqlite::SQLiteQueryResults'"
  writeFileSync(
    join(options.sharedDirectory, 'cpp/hybridObjects/HybridNitroSQLite.cpp'),
    native,
  )
  mkdirSync(join(options.sharedDirectory, 'src/specs'))
  writeFileSync(
    join(options.sharedDirectory, 'src/specs/NativeQueryResult.ts'),
    customType,
  )
  writeFileSync(
    join(options.sharedDirectory, 'src/label.ts'),
    "const label = 'nitrosqlite'",
  )
  mkdirSync(join(options.sharedDirectory, 'scripts'))
  copyFileSync(
    new URL(
      '../packages/nitro-sqlite-core/scripts/materialize-sources.mjs',
      import.meta.url,
    ),
    join(options.sharedDirectory, 'scripts/materialize-sources.mjs'),
  )
  mkdirSync(join(options.packageDirectory, 'scripts'))
  const script = join(options.packageDirectory, 'scripts/prepare-sources.mjs')
  copyFileSync(
    new URL(
      '../packages/react-native-nitro-sqlite/scripts/prepare-sources.mjs',
      import.meta.url,
    ),
    script,
  )
  execFileSync(process.execPath, [script])
  const materializedNative = readFileSync(
    join(options.packageDirectory, 'cpp/hybridObjects/HybridNitroSQLite.cpp'),
    'utf8',
  )
  assert.match(materializedNative, /margelo::nitro::rnnitrosqlite/)
  assert.match(materializedNative, /<RNNitroSQLite\/NativeQueryResult.hpp>/)
  assert.match(materializedNative, /margelo::rnnitrosqlitevec/)
  assert.equal(
    readFileSync(
      join(options.packageDirectory, 'src/specs/NativeQueryResult.ts'),
      'utf8',
    ),
    customType.replace('nitrosqlite', 'rnnitrosqlite'),
  )
  assert.equal(
    readFileSync(join(options.packageDirectory, 'src/label.ts'), 'utf8'),
    "const label = 'nitrosqlite'",
  )
  assert.equal(
    readFileSync(
      join(options.sharedDirectory, 'cpp/hybridObjects/HybridNitroSQLite.cpp'),
      'utf8',
    ),
    native,
  )
})

test('an incomplete source checkout leaves the previous output intact', (t) => {
  const options = fixture(t)
  materializeSources(options)
  rmSync(join(options.sharedDirectory, 'cpp'), { recursive: true })
  assert.throws(() => materializeSources(options), /ENOENT/)
  assert.equal(
    readFileSync(join(options.packageDirectory, 'src/index.ts'), 'utf8'),
    'shared API',
  )
})

test('a complete archive works without the canonical workspace and stale outputs are removed', (t) => {
  const options = fixture(t)
  materializeSources(options)
  const staleFile = join(options.packageDirectory, 'src/stale.ts')
  writeFileSync(staleFile, 'obsolete')
  materializeSources(options)
  assert.throws(() => readFileSync(staleFile), /ENOENT/)
  rmSync(options.sharedDirectory, { recursive: true })
  materializeSources(options)
  assert.equal(
    readFileSync(join(options.packageDirectory, 'src/index.ts'), 'utf8'),
    'shared API',
  )
  rmSync(join(options.packageDirectory, 'cpp/sqlite/sqlite3.c'))
  assert.throws(
    () => materializeSources(options),
    /Missing shared SQLite sources/,
  )
})

function materializeWithUmask(options, mask) {
  const materializer = new URL(
    '../packages/nitro-sqlite-core/scripts/materialize-sources.mjs',
    import.meta.url,
  )
  execFileSync(process.execPath, [
    '--input-type=module',
    '--eval',
    `import { materializeSources } from ${JSON.stringify(materializer.href)};
     process.umask(Number(process.argv[1]));
     materializeSources(JSON.parse(process.argv[2]));`,
    mask.toString(),
    JSON.stringify(options),
  ])
}

function fixture(t) {
  const root = mkdtempSync(join(tmpdir(), 'nitro-sqlite-materialize-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const sharedDirectory = join(root, 'nitro-sqlite-core')
  const packageDirectory = join(root, 'wrapper')
  for (const [file, content] of [
    ['src/index.ts', 'shared API'],
    ['cpp/sqlite/sqlite3.c', 'vendored SQLite'],
    ['cpp/hybridObjects/HybridNitroSQLite.cpp', 'shared native implementation'],
    ['THIRD_PARTY_NOTICES.md', 'license notices'],
  ]) {
    const path = join(sharedDirectory, file)
    mkdirSync(dirname(path), { recursive: true })
    writeFileSync(path, content)
  }
  mkdirSync(join(packageDirectory, 'platform/src'), { recursive: true })
  mkdirSync(join(packageDirectory, 'platform/cpp'), { recursive: true })
  writeFileSync(
    join(packageDirectory, 'platform/src/nitro.ts'),
    'platform installer',
  )
  return { sharedDirectory, packageDirectory }
}
