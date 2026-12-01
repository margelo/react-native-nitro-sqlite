import { mkdirSync, readdirSync, readFileSync, unlinkSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { writeGeneratedFile } from '../../packages/nitro-sqlite-core/scripts/materialize-sources.mjs'

export function materializeOrmSources(packageDirectory) {
  const packageName = JSON.parse(
    readFileSync(join(packageDirectory, 'package.json'), 'utf8'),
  ).name
  const packageMatch =
    /^(nitro-sqlite|react-native-nitro-sqlite)-(kysely|mikro-orm)$/.exec(
      packageName,
    )
  if (!packageMatch) throw new Error(`Unknown ORM package: ${packageName}`)
  const [, sqlitePackage, orm] = packageMatch
  const sharedDirectory = resolve(
    packageDirectory,
    '../../../../shared/orm',
    orm,
  )
  const sourceDirectory = join(packageDirectory, 'src')
  const files = readdirSync(sharedDirectory).filter((file) =>
    file.endsWith('.ts'),
  )

  mkdirSync(sourceDirectory, { recursive: true })
  // Direct src/*.ts files are reserved for generated outputs. Authored package
  // files and tests live outside that namespace and are never removed here.
  for (const entry of readdirSync(sourceDirectory, { withFileTypes: true })) {
    if (
      entry.isFile() &&
      entry.name.endsWith('.ts') &&
      !files.includes(entry.name)
    ) {
      unlinkSync(join(sourceDirectory, entry.name))
    }
  }
  for (const file of files) {
    const content = readFileSync(
      join(sharedDirectory, file),
      'utf8',
    ).replaceAll('react-native-nitro-sqlite', sqlitePackage)
    const destination = join(sourceDirectory, file)
    writeGeneratedFile(destination, Buffer.from(content))
  }
}
