import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { test } from 'node:test'

const root = resolve(import.meta.dirname, '..')
const generator = join(
  root,
  'packages/react-native-nitro-sqlite/windows/RNNitroSQLite/generate-nitro-headers.cjs',
)
const app = process.env.SMOKE_APP ?? root
const nitro = join(app, 'node_modules/react-native-nitro-modules')

test('Windows rejects a Nitro runtime other than the pinned version', () => {
  const directory = mkdtempSync(join(tmpdir(), 'sqlite-windows-version-'))
  try {
    writeFileSync(
      join(directory, 'package.json'),
      JSON.stringify({ version: '0.37.2' }),
    )
    const result = spawnSync(
      process.execPath,
      [generator, directory, join(directory, 'output')],
      { encoding: 'utf8' },
    )
    assert.notEqual(result.status, 0)
    assert.match(
      result.stderr,
      /requires react-native-nitro-modules 1\.0\.0-alpha/,
    )
  } finally {
    rmSync(directory, { recursive: true, force: true })
  }
})

test('Windows converter copies compile against the selected React Native JSI', () => {
  const directory = mkdtempSync(join(tmpdir(), 'sqlite-windows-compile-'))
  try {
    run(process.execPath, [generator, nitro, directory])
    const jsi =
      process.env.NITRO_SQLITE_WINDOWS_JSI_DIR ??
      join(app, 'node_modules/react-native/ReactCommon/jsi')
    const source = join(
      root,
      'packages/react-native-nitro-sqlite/tests/cpp/windowsNitroCompat.test.cpp',
    )
    const arrayBuffer = join(directory, 'ArrayBuffer.cpp')
    const standardHeaders = join(
      root,
      'packages/react-native-nitro-sqlite/windows/RNNitroSQLite/NitroStandardHeaders.h',
    )
    const includes = [directory, jsi, join(nitro, 'include')]
    if (process.platform === 'win32') {
      run('cl.exe', [
        '/nologo',
        '/std:c++20',
        '/EHsc',
        '/Zs',
        `/FI${standardHeaders}`,
        ...includes.map((path) => `/I${path}`),
        source,
        arrayBuffer,
      ])
    } else {
      run('clang++', [
        '-std=c++20',
        '-fsyntax-only',
        '-include',
        standardHeaders,
        ...includes.map((path) => `-I${path}`),
        source,
        arrayBuffer,
      ])
    }
  } finally {
    rmSync(directory, { recursive: true, force: true })
  }
})

function run(command, args) {
  const result = spawnSync(command, args, { encoding: 'utf8' })
  assert.ifError(result.error)
  assert.equal(result.status, 0, result.stdout + result.stderr)
}
