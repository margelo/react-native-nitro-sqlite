const path = require('path')
const { getDefaultConfig, mergeConfig } = require('@react-native/metro-config')
const pak = require('../package.json')
const { resolveRequest } = require('react-native-nitro-sqlite-mikro-orm/metro')

const root = path.resolve(__dirname, '..')
const modules = Object.keys({ ...pak.peerDependencies })
const defaultConfig = getDefaultConfig(__dirname)

const config = {
  projectRoot: __dirname,
  watchFolders: [root],

  // We need to make sure that only one version is loaded for peerDependencies
  // So we blacklist them at the root, and alias them to the versions in example's node_modules
  resolver: {
    // The example shares migration fixtures with the Drizzle package tests.
    // Without watchman, Metro checks directory paths with no trailing slash, so `fixtures` must match at the end too.
    blockList: /\/__tests__\/(?!fixtures(?:\/|$)).*/,
    extraNodeModules: modules.reduce((acc, name) => {
      acc[name] = path.join(__dirname, 'node_modules', name)
      return acc
    }, {}),
    resolveRequest(context, moduleName, platform) {
      // Quick Base64 only provides CocoaPods on iOS. The Buffer API works with either codec.
      if (platform === 'ios' && moduleName === 'react-native-quick-base64') {
        return resolveRequest(context, 'base64-js', platform)
      }
      return resolveRequest(context, moduleName, platform)
    },
    sourceExts: [...defaultConfig.resolver.sourceExts, 'sql'],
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
