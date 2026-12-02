import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createRequire } from 'node:module'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const source = resolve(root, '../shared')
const destination = join(root, 'generated')
const require = createRequire(join(root, 'package.json'))
const sqliteSource = join(
  dirname(require.resolve('nitro-sqlite/package.json')),
  'src',
)
const typescript = require('typescript')
const files = new Map()
const vendorModules = {
  'typeorm': 'typeorm.js',
  'typeorm/browser': 'typeorm.js',
  '@mikro-orm/core': 'mikro-orm.js',
  '@mikro-orm/sql': 'mikro-orm.js',
  '@example-sqlite/mikro-orm': 'mikro-orm.js',
}

collect('')
for (const [file, content] of files) {
  const output = join(destination, file)
  if (existsSync(output) && readFileSync(output).equals(content)) continue
  mkdirSync(dirname(output), { recursive: true })
  writeFileSync(output, content)
}
prune('')

function collect(directory) {
  for (const entry of readdirSync(join(source, directory), {
    withFileTypes: true,
  })) {
    const file = join(directory, entry.name)
    if (entry.isDirectory()) {
      collect(file)
    } else if (entry.name.endsWith('.ts')) {
      const original = readFileSync(join(source, file), 'utf8')
      const transformed = rewriteImports(original, file)
      if (directory === 'models') {
        // The SDK bundler does not emit TypeORM's decorator metadata.
        const compilerOptions = {
          experimentalDecorators: true,
          emitDecoratorMetadata: true,
          module: typescript.ModuleKind.ESNext,
          target: typescript.ScriptTarget.ES2020,
        }
        const options = { compilerOptions, fileName: file }
        const javascript = typescript.transpileModule(transformed, options)
        const declarations = typescript.transpileDeclaration(
          transformed,
          options,
        )
        files.set(
          file.replace(/\.ts$/, '.js'),
          Buffer.from(javascript.outputText),
        )
        files.set(
          file.replace(/\.ts$/, '.d.ts'),
          Buffer.from(declarations.outputText),
        )
      } else {
        files.set(file, Buffer.from(transformed))
      }
    }
  }
}

function prune(directory) {
  for (const entry of readdirSync(join(destination, directory), {
    withFileTypes: true,
  })) {
    const file = join(directory, entry.name)
    if (entry.isDirectory()) prune(file)
    else if (!files.has(file)) rmSync(join(destination, file))
  }
}

function rewriteImports(code, file) {
  return code.replace(
    /(\b(?:from|import)\s+)(['"])([^'"\n]+)\2/g,
    (_match, keyword, quote, specifier) =>
      `${keyword}${quote}${resolveImport(specifier, file)}${quote}`,
  )
}

function resolveImport(specifier, file) {
  if (Object.hasOwn(vendorModules, specifier)) {
    return relativeImport(
      file,
      join(root, '.nitro/vendor', vendorModules[specifier]),
    )
  }
  if (specifier.startsWith('@nitro-sqlite/')) {
    return relativeImport(
      file,
      join(sqliteSource, specifier.slice('@nitro-sqlite/'.length)),
    )
  }
  if (specifier.startsWith('@example-sqlite/')) {
    const companion = specifier.slice('@example-sqlite/'.length)
    return companion === 'core' ? 'nitro-sqlite' : `nitro-sqlite-${companion}`
  }
  return specifier
}

function relativeImport(file, target) {
  const path = relative(dirname(join(destination, file)), target)
  return path.startsWith('.') ? path : `./${path}`
}
