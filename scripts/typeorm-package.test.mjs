import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import {
  existsSync,
  realpathSync,
  statSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { dirname, join, relative } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../', import.meta.url))
const require = createRequire(import.meta.url)
const coreName = 'react-native-nitro-sqlite'
const adapterName = 'react-native-nitro-sqlite-typeorm'

// Install outside the workspace so root dependencies cannot satisfy missing peers.
test('packed core isolates TypeORM and the dedicated package preserves legacy imports', () => {
  const directory = realpathSync(
    mkdtempSync(join(tmpdir(), 'nitro-typeorm-consumer-')),
  )
  try {
    const core = pack(coreName, directory)
    const adapter = pack(adapterName, directory)
    writeJson(join(directory, 'package.json'), {
      name: 'typeorm-consumer',
      private: true,
      dependencies: { [coreName]: `file:${core}` },
    })
    run('bun', ['install', '--ignore-scripts'], directory)
    assert.equal(existsSync(join(directory, 'node_modules/typeorm')), false)
    assert.equal(
      existsSync(join(directory, 'node_modules', adapterName)),
      false,
    )
    const installedCore = readJson(
      join(directory, 'node_modules', coreName, 'package.json'),
    )
    for (const field of [
      'dependencies',
      'optionalDependencies',
      'peerDependencies',
    ]) {
      assert.equal(installedCore[field]?.typeorm, undefined)
      assert.equal(installedCore[field]?.[adapterName], undefined)
    }

    writeJson(join(directory, 'package.json'), {
      name: 'typeorm-consumer',
      private: true,
      dependencies: {
        [coreName]: `file:${core}`,
        [adapterName]: `file:${adapter}`,
        typeorm: '^1.1.2',
      },
      // Resolve the unpublished core candidate if peer resolution consults the registry.
      overrides: { [coreName]: `file:${core}` },
    })
    run('bun', ['install', '--ignore-scripts'], directory)
    const installedAdapter = readJson(
      join(directory, 'node_modules', adapterName, 'package.json'),
    )
    assert.equal(installedAdapter.dependencies?.[coreName], undefined)
    assert.ok(installedAdapter.peerDependencies[coreName])
    assert.ok(installedAdapter.peerDependencies.typeorm)
    for (const packageName of [coreName, adapterName]) {
      const packageRoot = join(directory, 'node_modules', packageName)
      assert.ok(existsSync(join(packageRoot, 'src/index.ts')))
      assert.ok(existsSync(join(packageRoot, 'lib/module/index.js')))
      assert.ok(
        existsSync(
          join(
            packageRoot,
            packageName === coreName
              ? 'lib/typescript/module/index.d.ts'
              : 'lib/typescript/index.d.ts',
          ),
        ),
      )
      assert.equal(existsSync(join(packageRoot, 'src/__tests__')), false)
    }

    const { resolve } = require('metro-resolver')
    const context = createMetroContext(directory)
    for (const platform of ['android', 'ios']) {
      const entry = resolve(context, adapterName, platform)
      assert.equal(entry.type, 'sourceFile')
      assert.equal(
        entry.filePath,
        join(directory, 'node_modules', adapterName, 'src/index.ts'),
      )
      const coreFromAdapter = resolve(
        { ...context, originModulePath: entry.filePath },
        coreName,
        platform,
      )
      assert.deepEqual(coreFromAdapter, resolve(context, coreName, platform))
      assert.equal(
        coreFromAdapter.filePath,
        join(directory, 'node_modules', coreName, 'lib/module/index.js'),
      )
    }

    writeFileSync(
      join(directory, 'index.ts'),
      `
      import { DataSource } from 'typeorm'
      import { typeORMDriver, type TypeOrmNitroSQLiteConnection } from '${adapterName}'
      import { typeORMDriver as legacyDriver, type TypeOrmNitroSQLiteConnection as LegacyConnection } from '${coreName}'
      const source = new DataSource({ type: 'react-native', database: 'test.sqlite', location: '.', driver: typeORMDriver })
      const legacy = new DataSource({ type: 'react-native', database: 'legacy.sqlite', location: '.', driver: legacyDriver })
      function checkTypes(connection: TypeOrmNitroSQLiteConnection, old: LegacyConnection) {
        const toLegacy: LegacyConnection = connection
        const toDedicated: TypeOrmNitroSQLiteConnection = old
        return [toLegacy, toDedicated, source, legacy]
      }
      export { checkTypes }
    `,
    )
    writeJson(join(directory, 'tsconfig.json'), {
      compilerOptions: {
        target: 'ES2022',
        module: 'preserve',
        moduleResolution: 'bundler',
        strict: true,
        noEmit: true,
        skipLibCheck: true,
        types: [],
      },
      files: ['index.ts'],
    })
    run(
      process.execPath,
      [require.resolve('typescript/bin/tsc'), '-p', directory],
      directory,
    )

    writeFileSync(
      join(directory, 'adapter.test.js'),
      `
      jest.mock('react-native-nitro-modules', () => ({ NitroModules: {
        getHybridClass: jest.fn((name) =>
          name === 'rnnitrosqlite.PlatformContext'
            ? { databaseDirectory: '/data/databases', temporaryDirectory: '/data/cache' }
            : class {
                open = jest.fn()
                close = jest.fn()
                execute = jest.fn(() => ({ rowsAffected: 0, results: [] }))
                executeAsync = jest.fn(async () => ({ rowsAffected: 0, results: [] }))
              },
        ),
      } }), { virtual: true })
      const { typeORMDriver: driver } = require('${adapterName}')
      const { typeORMDriver: legacyDriver, NitroSQLite } = require('${coreName}')
      const { DataSource } = require('typeorm')
      test('initializes and destroys a DataSource through the shared packed driver', async () => {
        expect(driver).toBe(legacyDriver)
        for (const selectedDriver of [legacyDriver, driver]) {
          const source = new DataSource({ type: 'react-native', database: 'consumer.sqlite',
            location: '.', encryptionKey: 'secret', driver: selectedDriver, entities: [] })
          await source.initialize()
          expect(NitroSQLite.native.open).toHaveBeenLastCalledWith('consumer.sqlite', '.', undefined, 'secret')
          await source.destroy()
          expect(NitroSQLite.native.close).toHaveBeenLastCalledWith('consumer.sqlite')
        }
      })
    `,
    )
    const jestConfig = {
      rootDir: directory,
      testEnvironment: 'node',
      watchman: false,
      testMatch: ['<rootDir>/adapter.test.js'],
      transformIgnorePatterns: [
        `node_modules/(?!(${coreName}|${adapterName})/)`,
      ],
      transform: {
        '^.+\\.js$': [
          require.resolve('babel-jest'),
          {
            babelrc: false,
            configFile: false,
            presets: [
              [
                require.resolve('@babel/preset-env'),
                { targets: { node: 'current' } },
              ],
            ],
          },
        ],
      },
    }
    run(
      process.execPath,
      [
        require.resolve('jest/bin/jest'),
        '--runInBand',
        '--config',
        JSON.stringify(jestConfig),
      ],
      directory,
    )
  } finally {
    rmSync(directory, { recursive: true, force: true })
  }
})

function pack(name, destination) {
  const packageDirectory = name === coreName
    ? join(root, 'packages', name)
    : join(root, 'packages/integrations/react-native/typeorm')
  const manifest = readJson(join(packageDirectory, 'package.json'))
  const filename = `${name}-${manifest.version}.tgz`
  run(
    'bun',
    [
      'pm',
      'pack',
      '--ignore-scripts',
      '--filename',
      join(destination, filename),
    ],
    packageDirectory,
  )
  return join(destination, filename)
}

function run(command, args, cwd) {
  try {
    return execFileSync(command, args, {
      cwd,
      encoding: 'utf8',
      env: { ...process.env, NODE_PATH: '' },
    })
  } catch (error) {
    throw new Error(
      `${command} ${args.join(' ')} failed\n${error.stdout ?? ''}\n${error.stderr ?? ''}`,
      { cause: error },
    )
  }
}

function writeJson(path, value) {
  writeFileSync(path, `${JSON.stringify(value, null, 2)}\n`)
}

function readJson(path) {
  return JSON.parse(readFileSync(path, 'utf8'))
}

function createMetroContext(directory) {
  return {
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
    getPackage: (path) => (existsSync(path) ? readJson(path) : null),
    getPackageForModule(path) {
      let location = dirname(path)
      while (location !== dirname(location)) {
        const manifest = join(location, 'package.json')
        if (existsSync(manifest)) {
          return {
            rootPath: location,
            packageJson: readJson(manifest),
            packageRelativePath: relative(location, path),
          }
        }
        location = dirname(location)
      }
      return null
    },
    isESMImport: true,
    mainFields: ['react-native', 'browser', 'main'],
    originModulePath: join(directory, 'index.js'),
    nodeModulesPaths: [],
    preferNativePlatform: true,
    redirectModulePath: (path) => path,
    resolveAsset: () => null,
    resolveHasteModule: () => null,
    resolveHastePackage: () => null,
    sourceExts: ['js', 'ts', 'tsx', 'json'],
    unstable_enablePackageExports: true,
    unstable_conditionNames: ['react-native'],
    unstable_conditionsByPlatform: {},
    unstable_logWarning: (message) => assert.fail(message),
  }
}
