import { copyFileSync, existsSync, readFileSync, watch } from 'node:fs'
import { dirname, join, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

const packageDirectory = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const sharedDirectory = resolve(packageDirectory, '../nitro-sqlite-core')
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
const prepareSources = () =>
  materializeSources({
    packageDirectory,
    sharedDirectory,
    // Existing RN binaries and generated registry keys use this namespace and header module.
    transformSource: (file, content) => {
      const isSpec = file.startsWith(join('src', 'specs') + sep)
      if (!isSpec && !/\.(cpp|hpp)$/.test(file)) return content

      const source = content
        .toString('utf8')
        .replaceAll(/\bnitrosqlite\b/g, 'rnnitrosqlite')
        .replaceAll(/\bnitrosqlitevec\b/g, 'rnnitrosqlitevec')
        .replaceAll('<NitroSQLite/', '<RNNitroSQLite/')
      // Declarations must resolve through the React Native Nitro peer.
      return Buffer.from(
        isSpec
          ? source.replaceAll(
              "from 'nitro-core'",
              "from 'react-native-nitro-modules'",
            )
          : source,
      )
    },
  })
prepareSources()

if (process.argv.includes('--watch')) {
  if (!existsSync(sharedDirectory)) {
    throw new Error('Source watching requires the SQLite workspace checkout')
  }
  let pending
  for (const directory of [
    sharedDirectory,
    join(packageDirectory, 'platform'),
  ]) {
    watch(directory, { recursive: true }, () => {
      clearTimeout(pending)
      pending = setTimeout(prepareSources, 50)
    })
  }
}
