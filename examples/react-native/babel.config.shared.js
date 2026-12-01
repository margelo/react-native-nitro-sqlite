const path = require('path')
const libraryPackage = require('../../packages/react-native-nitro-sqlite/package.json')

function createExampleBabelConfig(projectRoot, { buffer } = {}) {
  const sourceDirectory = path.join(projectRoot, 'src')
  const testsDirectory = path.join(projectRoot, 'tests')
  const sqliteSource = path.resolve(
    __dirname,
    '../../packages/react-native-nitro-sqlite/src',
  )
  const aliases = {
    [libraryPackage.name]: path.join(sqliteSource, 'index'),
    '@example-sqlite/core': path.join(sqliteSource, 'index'),
    '^@example-sqlite/(.+)': `${libraryPackage.name}-\\1`,
    'stream': 'readable-stream',
    'react-native-sqlite-storage': 'react-native-nitro-sqlite-typeorm',
    '^@nitro-sqlite/(.+)': path.join(sqliteSource, '\\1'),
    '^@/(.+)': `${sourceDirectory}/\\1`,
    '^@tests/(.+)': `${testsDirectory}/\\1`,
  }

  if (buffer) aliases.buffer = buffer

  return {
    presets: ['module:@react-native/babel-preset'],
    plugins: [
      '@babel/plugin-transform-class-static-block',
      [
        'module-resolver',
        {
          extensions: ['.tsx', '.ts', '.js', '.json'],
          alias: aliases,
        },
      ],
      'babel-plugin-transform-typescript-metadata',
      ['@babel/plugin-proposal-decorators', { legacy: true }],
      ['inline-import', { extensions: ['.sql'] }],
    ],
  }
}

module.exports = createExampleBabelConfig
