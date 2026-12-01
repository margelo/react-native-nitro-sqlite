import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import {
  chmodSync,
  cpSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import test from 'node:test'

const repository = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const packages = ['react-native', 'nitro-ui'].flatMap((host) =>
  [
    'kysely',
    'mikro-orm',
    'drizzle',
    ...(host === 'nitro-ui' ? ['vec'] : []),
  ].map((name) => `packages/integrations/${host}/${name}`),
)

for (const packagePath of packages) {
  test(`${packagePath} bounds generated modes and remains standalone`, (context) => {
    const root = mkdtempSync(join(tmpdir(), 'sqlite-companion-modes-'))
    context.after(() => rmSync(root, { recursive: true, force: true }))
    for (const path of [
      'shared/orm',
      'packages/nitro-sqlite-core/scripts',
      'packages/nitro-sqlite-core/cpp/sqlite',
      'packages/nitro-sqlite-drizzle-core/src',
      'packages/integrations/react-native/vec/src',
      'packages/integrations/react-native/vec/cpp',
    ]) {
      cpSync(join(repository, path), join(root, path), { recursive: true })
    }
    const directory = join(root, packagePath)
    cpSync(
      join(repository, packagePath, 'scripts'),
      join(directory, 'scripts'),
      {
        recursive: true,
      },
    )
    cpSync(
      join(repository, packagePath, 'package.json'),
      join(directory, 'package.json'),
    )
    const generated = join(
      directory,
      packagePath.endsWith('/vec') ? 'src/helpers.ts' : 'src/index.ts',
    )
    run(directory, 0o077)
    assert.equal(statSync(generated).mode & 0o777, 0o600)
    const content = readFileSync(generated)
    chmodSync(generated, 0o666)
    const modified = statSync(generated).mtimeMs
    run(directory, 0o022)
    assert.equal(statSync(generated).mode & 0o777, 0o644)
    assert.equal(statSync(generated).mtimeMs, modified)
    chmodSync(generated, 0o400)
    run(directory, 0o022)
    assert.equal(statSync(generated).mode & 0o777, 0o400)
    chmodSync(generated, 0o600)
    writeFileSync(generated, 'stale generated content')
    chmodSync(generated, 0o400)
    run(directory, 0o022)
    assert.equal(statSync(generated).mode & 0o777, 0o400)
    assert.deepEqual(readFileSync(generated), content)
    rmSync(join(root, 'shared'), { recursive: true })
    rmSync(join(root, 'packages/nitro-sqlite-core'), { recursive: true })
    rmSync(join(root, 'packages/nitro-sqlite-drizzle-core'), {
      recursive: true,
    })
    if (packagePath.endsWith('/vec')) {
      rmSync(join(root, 'packages/integrations/react-native/vec'), {
        recursive: true,
      })
    }
    run(directory, 0o022)
    assert.deepEqual(readFileSync(generated), content)
  })
}

function run(directory, mask) {
  const result = spawnSync(
    process.execPath,
    [
      '--input-type=module',
      '-e',
      `process.umask(${mask}); await import(${JSON.stringify(pathToFileURL(join(directory, 'scripts/materialize.mjs')).href)})`,
    ],
    {
      encoding: 'utf8',
      env: {
        ...process.env,
        NITRO_SQLITE_VEC_SOURCE_ROOT: '',
        NITRO_SQLITE_SOURCE_ROOT: '',
      },
    },
  )
  assert.equal(result.status, 0, result.stderr)
}
