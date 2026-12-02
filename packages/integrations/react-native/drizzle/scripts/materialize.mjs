import { existsSync, mkdirSync, readFileSync, readdirSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const packageDirectory = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const sharedDirectory = resolve(
  packageDirectory,
  '../../../nitro-sqlite-drizzle-core/src',
)
const sourceDirectory = join(packageDirectory, 'src')
const packageName = JSON.parse(
  readFileSync(join(packageDirectory, 'package.json'), 'utf8'),
).name
const sqlitePackage = packageName.replace(/-drizzle$/, '')

// Packed packages retain their materialized source and do not need the workspace.
if (existsSync(sharedDirectory)) {
  const { writeGeneratedFile } = await import(
    '../../../../nitro-sqlite-core/scripts/materialize-sources.mjs'
  )
  mkdirSync(sourceDirectory, { recursive: true })
  for (const file of readdirSync(sharedDirectory)) {
    if (!file.endsWith('.ts')) continue
    const content = readFileSync(
      join(sharedDirectory, file),
      'utf8',
    ).replaceAll('react-native-nitro-sqlite', sqlitePackage)
    const destination = join(sourceDirectory, file)
    writeGeneratedFile(destination, Buffer.from(content))
  }
} else if (!existsSync(join(sourceDirectory, 'index.ts'))) {
  throw new Error(
    'Drizzle source is missing. Build the package from the workspace before packing it.',
  )
}
