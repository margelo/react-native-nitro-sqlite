import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const manifestPath = join(root, 'package.json')
const { dependencies } = JSON.parse(readFileSync(manifestPath, 'utf8'))
const app = createRequire(manifestPath)
const renderer = createRequire(app.resolve('nitro-ui-renderer/package.json'))
const navigation = createRequire(
  app.resolve('nitro-ui-navigation/package.json'),
)
const navigationCore = createRequire(
  navigation.resolve('@react-navigation/core'),
)
const reconciler = createRequire(renderer.resolve('react-reconciler'))
const adapterManifest = app.resolve('nitro-sqlite/package.json')
const adapter = createRequire(adapterManifest)
const companionPackages = Object.keys(dependencies).filter((name) =>
  name.startsWith('nitro-sqlite-'),
)
const companions = companionPackages.map((name) =>
  createRequire(app.resolve(`${name}/package.json`)),
)
const modules = [
  app,
  renderer,
  navigation,
  navigationCore,
  reconciler,
  adapter,
  ...companions,
]

assert.equal(
  new Set(
    [app, ...companions].map((require) => require.resolve('nitro-sqlite')),
  ).size,
  1,
  'The SQLite companions must use the same adapter as the app',
)
if (Object.hasOwn(dependencies, 'nitro-sqlite-drizzle')) {
  const drizzle = createRequire(app.resolve('nitro-sqlite-drizzle/package.json'))
  assert.equal(
    drizzle.resolve('drizzle-orm'),
    app.resolve('drizzle-orm'),
    'The SQLite driver must use the same Drizzle ORM as the app',
  )
}
assert.equal(
  new Set(modules.map((require) => require.resolve('react'))).size,
  1,
  'NitroUI must use one React instance',
)
assert.equal(
  new Set(modules.map((require) => require.resolve('nitro-core'))).size,
  1,
  'NitroUI modules must use one Nitro Core instance',
)
assert.equal(
  JSON.parse(readFileSync(app.resolve('react/package.json'), 'utf8')).version,
  '19.3.0',
)
assert.equal(
  JSON.parse(readFileSync(app.resolve('nitro-core/package.json'), 'utf8'))
    .version,
  '1.0.0-alpha.nightly.137.gd4793c40b8b8',
)
const directory = dirname(adapterManifest)
for (const file of [
  'src/index.ts',
  'cpp/sqlite/sqlite3.c',
  'nitrogen/generated/shared/javascript/NitroSQLite.cjs',
  'nitrogen/generated/shared/c++/include/NitroSQLite/HybridNitroSQLiteSpec.hpp',
]) {
  assert.ok(
    existsSync(join(directory, file)),
    `Installed local adapter is missing ${file}`,
  )
}
console.log(
  'Verified isolated React, Nitro Core, and installed local SQLite sources and bindings.',
)
