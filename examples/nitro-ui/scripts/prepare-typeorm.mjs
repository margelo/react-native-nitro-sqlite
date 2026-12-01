import { build } from 'esbuild'
import { mkdirSync, readFileSync, existsSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const require = createRequire(join(root, 'package.json'))
const entry = require.resolve('typeorm/browser')
const output = join(root, '.nitro/vendor/typeorm.js')
mkdirSync(dirname(output), { recursive: true })

// Honor the maintained browser mappings before the SDK's neutral bundler consumes the example.
const exports = Object.keys(require(entry)).filter(
  (name) => /^[A-Za-z_$][A-Za-z0-9_$]*$/.test(name) && name !== 'default',
)
const result = await build({
  stdin: {
    contents: `export { ${exports.join(', ')} } from ${JSON.stringify(entry)}`,
    resolveDir: root,
    sourcefile: 'typeorm-browser-entry.js',
    loader: 'js',
  },
  bundle: true,
  platform: 'browser',
  format: 'esm',
  target: 'es2022',
  outfile: output,
  write: false,
  legalComments: 'inline',
})
for (const file of result.outputFiles) writeIfChanged(file.path, file.contents)
const declarations = relative(dirname(output), entry.replace(/\.js$/, ''))
  .split('\\')
  .join('/')
writeIfChanged(
  output.replace(/\.js$/, '.d.ts'),
  Buffer.from(
    `export * from '${declarations.startsWith('.') ? declarations : `./${declarations}`}'\n`,
  ),
)

function writeIfChanged(file, content) {
  const bytes = Buffer.from(content)
  if (!existsSync(file) || !readFileSync(file).equals(bytes))
    writeFileSync(file, bytes)
}
