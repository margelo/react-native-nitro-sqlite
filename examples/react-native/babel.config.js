const createExampleBabelConfig = require('./babel.config.shared')
const { babelPlugin } = require('react-native-nitro-sqlite-mikro-orm/metro')

const config = createExampleBabelConfig(__dirname, {
  buffer: '@craftzdog/react-native-buffer',
})
config.plugins.push(babelPlugin)

module.exports = config
