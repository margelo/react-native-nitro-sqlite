import assert from 'node:assert/strict'
import { existsSync, readFileSync, realpathSync, statSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join, relative } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { runInNewContext } from 'node:vm'

const root = fileURLToPath(new URL('../', import.meta.url))
const require = createRequire(import.meta.url)
const { resolve } = require('metro-resolver')
const guide = readFileSync(
  join(root, 'docs/content/docs/integrations/orms/mikro-orm.mdx'),
  'utf8',
)
const snippets = [...guide.matchAll(/```js\n([\s\S]*?)```/g)].map(
  (match) => match[1],
)

for (const provider of ['@react-native/metro-config', 'expo/metro-config']) {
  for (const hasExistingResolver of [false, true]) {
    test(`${provider} guide resolves package exports with existing resolver ${hasExistingResolver}`, () => {
      const snippet = snippets.find((code) => code.includes(`'${provider}'`))
      assert.ok(snippet, `Missing ${provider} setup`)
      const visited = []
      const appConfig = {
        resolver: {
          extraNodeModules: { 'app-alias': root },
          sourceExts: ['js', 'ts', 'sql'],
          unstable_conditionNames: ['react-native'],
          unstable_enablePackageExports: false,
          resolveRequest(context, name, platform) {
            visited.push({ name, conditions: context.unstable_conditionNames })
            if (name === 'app-alias') {
              return {
                type: 'sourceFile',
                filePath: join(root, 'package.json'),
              }
            }
            return context.resolveRequest(context, name, platform)
          },
        },
        transformer: { customOption: true },
      }
      if (!hasExistingResolver) delete appConfig.resolver.resolveRequest
      const originalResolver = appConfig.resolver
      const module = { exports: {} }
      runInNewContext(snippet, {
        __dirname: join(root, 'examples/react-native'),
        module,
        require(name) {
          if (name === provider) {
            return { ...require(name), getDefaultConfig: () => appConfig }
          }
          return require(name)
        },
      })
      const config = module.exports
      assert.deepEqual(config.transformer, appConfig.transformer)
      assert.deepEqual(config.resolver.sourceExts, originalResolver.sourceExts)
      assert.deepEqual(
        config.resolver.extraNodeModules,
        originalResolver.extraNodeModules,
      )
      assert.equal(config.resolver.unstable_enablePackageExports, true)
      const context = createContext(config.resolver)
      for (const platform of ['android', 'ios']) {
        for (const subpath of ['file-discovery', 'fs-utils']) {
          assert.deepEqual(
            resolve(context, `@mikro-orm/core/${subpath}`, platform),
            {
              type: 'sourceFile',
              filePath: join(
                dirname(require.resolve('@mikro-orm/core/package.json')),
                'not-supported.js',
              ),
            },
          )
        }
        if (hasExistingResolver) {
          assert.deepEqual(resolve(context, 'app-alias', platform), {
            type: 'sourceFile',
            filePath: join(root, 'package.json'),
          })
        }
        for (const name of ['buffer', 'node:buffer']) {
          assert.deepEqual(resolve(context, name, platform), {
            type: 'sourceFile',
            filePath: require.resolve('@craftzdog/react-native-buffer'),
          })
        }
      }
      if (hasExistingResolver) {
        assert.ok(
          visited.some(({ conditions }) => conditions.includes('browser')),
        )
        assert.ok(
          visited.some(
            ({ name, conditions }) =>
              name === 'app-alias' && !conditions.includes('browser'),
          ),
        )
      }
      const fallback = { ...context, unstable_enablePackageExports: false }
      assert.throws(() =>
        resolve(fallback, '@mikro-orm/core/file-discovery', 'android'),
      )
    })
  }
}

test('the documented Buffer supports MikroORM cursor encoding and decoding', async () => {
  const { Cursor } = await import('@mikro-orm/core')
  const initialization = snippets.find((code) =>
    code.includes('globalThis.Buffer'),
  )
  assert.ok(initialization)
  const { Buffer } = require('@craftzdog/react-native-buffer')
  const previous = globalThis.Buffer
  try {
    globalThis.Buffer = require('buffer/').Buffer
    runInNewContext(
      initialization.replace(
        /import \{ Buffer \} from '([^']+)'/,
        (_, name) => {
          return `const { Buffer } = require('${name === 'buffer' ? 'buffer/' : name}')`
        },
      ),
      { require, globalThis },
    )
    assert.equal(globalThis.Buffer, Buffer)
    const values = ['é/📝', 42]
    const cursor = Cursor.encode(values)
    assert.match(cursor, /^[A-Za-z0-9_-]+$/)
    assert.deepEqual(Cursor.decode(cursor), values)
  } finally {
    globalThis.Buffer = previous
  }
})

function createContext(resolver) {
  return {
    ...resolver,
    allowHaste: false,
    assetExts: new Set(),
    customResolverOptions: {},
    disableHierarchicalLookup: false,
    doesFileExist: (path) => existsSync(path) && statSync(path).isFile(),
    fileSystemLookup(path) {
      if (!existsSync(path)) return { exists: false }
      return {
        exists: true,
        type: statSync(path).isFile() ? 'f' : 'd',
        realPath: realpathSync(path),
      }
    },
    getPackage: (path) =>
      existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')) : null,
    getPackageForModule(path) {
      let directory = dirname(path)
      while (directory !== dirname(directory)) {
        const manifest = join(directory, 'package.json')
        if (existsSync(manifest)) {
          return {
            rootPath: directory,
            packageJson: JSON.parse(readFileSync(manifest, 'utf8')),
            packageRelativePath: relative(directory, path),
          }
        }
        directory = dirname(directory)
      }
      return null
    },
    mainFields: ['react-native', 'browser', 'main'],
    originModulePath: join(root, 'examples/react-native/index.js'),
    nodeModulesPaths: [join(root, 'node_modules')],
    preferNativePlatform: true,
    redirectModulePath: (path) => path,
    resolveAsset: () => null,
    resolveHasteModule: () => null,
    resolveHastePackage: () => null,
    unstable_conditionsByPlatform: {},
    unstable_logWarning: (message) => assert.fail(message),
  }
}
