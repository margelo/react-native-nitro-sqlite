import { copyFileSync, existsSync, readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const packageDirectory = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const sourceOverride = process.argv[2] ?? process.env.NITRO_SQLITE_SOURCE_ROOT
const sharedDirectory = sourceOverride
  ? resolve(sourceOverride)
  : resolve(packageDirectory, '../nitro-sqlite-core')
const sharedHelper = join(sharedDirectory, 'scripts/materialize-sources.mjs')
const packagedHelper = join(packageDirectory, 'scripts/materialize-sources.mjs')
if (
  existsSync(sharedHelper) &&
  (!existsSync(packagedHelper) ||
    !readFileSync(sharedHelper).equals(readFileSync(packagedHelper)))
) {
  copyFileSync(sharedHelper, packagedHelper)
}

const { materializeSources } = await import('./materialize-sources.mjs')
materializeSources({ packageDirectory, sharedDirectory })
