import { existsSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const packageDirectory = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const sharedHelper = resolve(
  packageDirectory,
  '../../../../shared/orm/materialize-sources.mjs',
)
if (existsSync(sharedHelper)) {
  const { materializeOrmSources } = await import(
    pathToFileURL(sharedHelper).href
  )
  materializeOrmSources(packageDirectory)
} else if (!existsSync(join(packageDirectory, 'src/index.ts'))) {
  throw new Error(
    'ORM source is missing. Prepare the package from the workspace before packing it.',
  )
}
