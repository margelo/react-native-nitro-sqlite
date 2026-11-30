import { copyFile, mkdir, readFile, readdir, writeFile } from 'node:fs/promises'

const generated = new URL(
  '../nitrogen/generated/shared/javascript/',
  import.meta.url,
)
const files = await readdir(generated)

// Bob gives each build its own package scope. The root imports map cannot reach it.
for (const [target, extension] of [
  ['commonjs', 'cjs'],
  ['module', 'mjs'],
  ['typescript/commonjs', 'cjs'],
  ['typescript/module', 'cjs'],
]) {
  const output = new URL(`../lib/${target}/`, import.meta.url)
  const runtime = new URL('nitrogen/', output)
  const manifest = new URL('package.json', output)
  const metadata = JSON.parse(await readFile(manifest, 'utf8'))
  await mkdir(runtime, { recursive: true })
  for (const file of files) {
    if (target.startsWith('typescript/') !== file.endsWith('.d.cts')) continue
    await copyFile(new URL(file, generated), new URL(file, runtime))
    if (extension === 'mjs') {
      const name = file.replace(/\.cjs$/, '')
      // Node's CommonJS export detection cannot see Nitrogen's getter exports.
      await writeFile(
        new URL(`${name}.mjs`, runtime),
        `import runtime from './${file}'\nexport const ${name} = runtime.${name}\n`,
      )
    }
  }
  metadata.imports = { '#nitro/*': `./nitrogen/*.${extension}` }
  await writeFile(manifest, JSON.stringify(metadata) + '\n')
}
