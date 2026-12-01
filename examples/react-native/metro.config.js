const path = require('path')
const { getDefaultConfig, mergeConfig } = require('@react-native/metro-config')
const pak = require('../../package.json')
const {
  resolveRequest: resolveMikroORMRequest,
} = require('react-native-nitro-sqlite-mikro-orm/metro')

const root = path.resolve(__dirname, '../..')
const sharedRoot = path.resolve(__dirname, '../shared')
const appEntry = path.join(__dirname, 'index.js')
const modules = Object.keys({ ...pak.peerDependencies })
const defaultConfig = getDefaultConfig(__dirname)

const config = {
  projectRoot: __dirname,
  watchFolders: [root],

  resolver: {
    blockList: [
      ...[].concat(defaultConfig.resolver.blockList),
      /[/\\]__tests__[/\\](?!fixtures(?:[/\\]|$)).*/,
      /[/\\]examples[/\\]nitro-ui[/\\]/,
    ],
    sourceExts: [...defaultConfig.resolver.sourceExts, 'sql'],
    resolveRequest(context, moduleName, platform) {
      // Shared example code uses the same dependencies as the RN app.
      if (
        context.originModulePath.startsWith(sharedRoot + path.sep) &&
        !moduleName.startsWith('.') &&
        !path.isAbsolute(moduleName)
      ) {
        context = { ...context, originModulePath: appEntry }
      }
      if (platform === 'ios' && moduleName === 'react-native-quick-base64') {
        return resolveMikroORMRequest(context, 'base64-js', platform)
      }
      return resolveMikroORMRequest(context, moduleName, platform)
    },
    extraNodeModules: modules.reduce((acc, name) => {
      acc[name] = path.join(__dirname, 'node_modules', name)
      return acc
    }, {}),
  },

  transformer: {
    getTransformOptions: async () => ({
      transform: {
        experimentalImportSupport: false,
        inlineRequires: true,
      },
    }),
  },
}

module.exports = mergeConfig(defaultConfig, config)
