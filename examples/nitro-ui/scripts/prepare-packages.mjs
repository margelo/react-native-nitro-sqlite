import { spawnSync } from 'node:child_process'
import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const manifest = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'))
for (const [name, dependency] of Object.entries(manifest.dependencies)) {
  if (!dependency.startsWith('file:')) continue
  const source = resolve(root, dependency.slice('file:'.length))
  const materializer = join(source, 'scripts/materialize.mjs')
  if (existsSync(materializer)) {
    const materialization = spawnSync(process.execPath, [materializer], {
      stdio: 'inherit',
    })
    if (materialization.status !== 0) throw new Error(`Cannot prepare ${name}`)
  }
  const require = createRequire(join(root, 'package.json'))
  const installed = dirname(require.resolve(`${name}/package.json`))
  if (!installed.startsWith(join(root, 'node_modules') + '/'))
    throw new Error(
      'Install standalone dependencies from examples/nitro-ui before preparing the app',
    )

  // File dependencies can be cached before the workspace creates its source files.
  // Refresh only this app's installed adapter; preserve its own dependency resolution and generated bindings.
  for (const directory of [
    'src',
    'cpp',
    'platform',
    'ios',
    'android',
    'scripts',
  ])
    if (existsSync(join(source, directory)))
      mirror(join(source, directory), join(installed, directory))
  for (const file of [
    'package.json',
    'nitro.json',
    'Package.swift',
    'tsconfig.json',
    'THIRD_PARTY_NOTICES.md',
    'LICENSE',
    'README.md',
  ])
    if (existsSync(join(source, file)))
      copy(join(source, file), join(installed, file))
}

function mirror(from, to) {
  mkdirSync(to, { recursive: true })
  const entries = readdirSync(from, { withFileTypes: true })
  const names = new Set(entries.map((entry) => entry.name))
  for (const entry of entries) {
    if (entry.isDirectory())
      mirror(join(from, entry.name), join(to, entry.name))
    else copy(join(from, entry.name), join(to, entry.name))
  }
  for (const entry of readdirSync(to)) {
    if (!names.has(entry))
      rmSync(join(to, entry), { recursive: true, force: true })
  }
}
function copy(from, to) {
  const content = readFileSync(from)
  if (!existsSync(to) || !readFileSync(to).equals(content))
    writeFileSync(to, content)
}
