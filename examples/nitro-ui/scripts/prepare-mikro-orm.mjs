import { build } from 'esbuild'
import { mkdirSync, readFileSync, existsSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const output = join(root, '.nitro/vendor/mikro-orm.js')
mkdirSync(dirname(output), { recursive: true })

// Keep one ORM instance and honor its supported browser exports before the
// SDK's neutral bundler consumes it. SQLite and Kysely remain app dependencies.
const result = await build({
  stdin: {
    contents: `export { defineEntity, MikroORM, p } from '@mikro-orm/sql';
export { NitroSQLiteDriver } from 'nitro-sqlite-mikro-orm';`,
    resolveDir: root,
    sourcefile: 'mikro-orm-browser-entry.js',
    loader: 'js',
  },
  bundle: true,
  platform: 'browser',
  format: 'esm',
  target: 'es2022',
  supported: { 'dynamic-import': false },
  inject: [join(root, 'scripts/mikro-environment.mjs')],
  define: {
    'globalThis.process.env': 'mikroOrmEnvironment',
    'process.env': 'mikroOrmEnvironment',
  },
  external: ['nitro-sqlite', 'nitro-core', 'kysely'],
  outfile: output,
  write: false,
  legalComments: 'inline',
})
for (const file of result.outputFiles) writeIfChanged(file.path, file.contents)
writeIfChanged(
  output.replace(/\.js$/, '.d.ts'),
  Buffer.from(`export { defineEntity, MikroORM, p } from '@mikro-orm/sql';
export { NitroSQLiteDriver, type NitroSQLiteDriverOptions } from 'nitro-sqlite-mikro-orm';\n`),
)

function writeIfChanged(file, content) {
  const bytes = Buffer.from(content)
  if (!existsSync(file) || !readFileSync(file).equals(bytes))
    writeFileSync(file, bytes)
}
