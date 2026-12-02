import { existsSync, readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const packageDirectory = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const vectorDirectory = process.env.NITRO_SQLITE_VEC_SOURCE_ROOT
  ? resolve(process.env.NITRO_SQLITE_VEC_SOURCE_ROOT)
  : resolve(packageDirectory, '../../react-native/vec')
const sqliteDirectory = process.env.NITRO_SQLITE_SOURCE_ROOT
  ? resolve(process.env.NITRO_SQLITE_SOURCE_ROOT)
  : resolve(packageDirectory, '../../../nitro-sqlite-core')
const files = [
  ['src/helpers.ts', join(vectorDirectory, 'src/index.ts')],
  ...[
    'SQLiteVecRegisterVectorExtensions.cpp',
    'SQLiteVecRegisterVectorExtensions.hpp',
    'sqlite-vec/sqlite-vec.c',
    'sqlite-vec/sqlite-vec.h',
  ].map((file) => [`cpp/vendor/${file}`, join(vectorDirectory, 'cpp', file)]),
  ...['sqlite3.h', 'sqlite3-symbol-prefix.h'].map((file) => [
    `cpp/vendor/sqlite/${file}`,
    join(sqliteDirectory, 'cpp/sqlite', file),
  ]),
]

if (existsSync(vectorDirectory) && existsSync(sqliteDirectory)) {
  const { writeGeneratedFile } = await import(
    '../../../../nitro-sqlite-core/scripts/materialize-sources.mjs'
  )
  // Read every input first, so an incomplete checkout cannot partially replace a package.
  const sources = files.map(([destination, source]) => [
    destination,
    destination === 'src/helpers.ts'
      ? Buffer.from(
          readFileSync(source, 'utf8').replaceAll(
            "'react-native-nitro-sqlite'",
            "'nitro-sqlite'",
          ),
        )
      : readFileSync(source),
  ])
  for (const [file, content] of sources) {
    const destination = join(packageDirectory, file)
    writeGeneratedFile(destination, content)
  }
} else if (!files.every(([file]) => existsSync(join(packageDirectory, file)))) {
  throw new Error(
    'Missing sqlite-vec sources. Build from the workspace or use a complete package archive.',
  )
}
