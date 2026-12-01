import { afterAll, expect, test } from 'bun:test'
import { spawnSync } from 'node:child_process'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const packageDirectory = fileURLToPath(new URL('..', import.meta.url))
const hostName = 'react-native-nitro-sqlite'
const packageName = `${hostName}-typeorm`
const temporaryDirectory = mkdtempSync(
  join(tmpdir(), `${packageName}-consumer-`),
)
const manifest = JSON.parse(
  readFileSync(join(packageDirectory, 'package.json'), 'utf8'),
)

afterAll(() => rmSync(temporaryDirectory, { recursive: true, force: true }))

test('requires explicit TypeORM and host peers without pulling TypeORM into core', () => {
  expect(manifest.peerDependencies).toEqual({
    [hostName]: '>=11.0.0-0',
    typeorm: '^1.1.2',
  })
  expect(manifest.dependencies?.typeorm).toBeUndefined()
  const hostManifest = JSON.parse(
    readFileSync(
      join(packageDirectory, '../../..', hostName, 'package.json'),
      'utf8',
    ),
  )
  expect(hostManifest.dependencies?.typeorm).toBeUndefined()
  expect(hostManifest.peerDependencies?.typeorm).toBeUndefined()
  expect(hostManifest.optionalDependencies?.typeorm).toBeUndefined()
})

// Packing runs the package build, which can exceed Bun's 5 second default on busy runners.
test('packed entry point imports without TypeORM and preserves the host driver object', async () => {
  const packed = spawnSync(
    'bun',
    ['run', 'pack', '--destination', temporaryDirectory],
    {
      cwd: packageDirectory,
      encoding: 'utf8',
    },
  )
  if (packed.status !== 0) {
    throw new Error(
      `Package failed to pack:\n${packed.stdout}\n${packed.stderr}`,
    )
  }
  const archive = readdirSync(temporaryDirectory).find((file) =>
    file.endsWith('.tgz'),
  )
  if (!archive) throw new Error('Package command did not produce an archive')
  const unpacked = spawnSync(
    'tar',
    ['-xzf', join(temporaryDirectory, archive), '-C', temporaryDirectory],
    {
      encoding: 'utf8',
    },
  )
  if (unpacked.status !== 0) throw new Error(unpacked.stderr)
  const packedDirectory = join(temporaryDirectory, 'package')
  const packedManifest = JSON.parse(
    readFileSync(join(packedDirectory, 'package.json'), 'utf8'),
  )
  expect(packedManifest.name).toBe(packageName)
  expect(existsSync(join(packedDirectory, 'LICENSE'))).toBe(true)
  expect(existsSync(join(packedDirectory, 'tests'))).toBe(false)
  expect(existsSync(join(temporaryDirectory, 'node_modules', 'typeorm'))).toBe(
    false,
  )
  for (const field of ['main', 'module', 'types']) {
    expect(packedManifest[field].startsWith('./')).toBe(true)
    expect(existsSync(join(packedDirectory, packedManifest[field]))).toBe(true)
  }
  for (const target of Object.values(packedManifest.exports['.'])) {
    if (typeof target !== 'string')
      throw new Error('Export target must be a relative file')
    expect(target.startsWith('./')).toBe(true)
    expect(existsSync(join(packedDirectory, target))).toBe(true)
  }

  // Native bindings cannot run in this package-only consumer. A host fixture
  // checks standard package resolution and object identity without TypeORM.
  const hostDirectory = join(temporaryDirectory, 'node_modules', hostName)
  mkdirSync(hostDirectory, { recursive: true })
  writeFileSync(
    join(hostDirectory, 'package.json'),
    JSON.stringify({
      name: hostName,
      type: 'module',
      exports: { '.': './index.js' },
    }),
  )
  writeFileSync(
    join(hostDirectory, 'index.js'),
    'export const typeORMDriver = { openDatabase: () => null }',
  )
  const { typeORMDriver: driver } = await import(
    pathToFileURL(join(hostDirectory, 'index.js')).href
  )
  const entrypoint = pathToFileURL(
    join(packedDirectory, packedManifest.exports['.'].default),
  )
  const adapter = await import(entrypoint.href)
  expect(adapter.typeORMDriver).toBe(driver)
}, 60_000)
