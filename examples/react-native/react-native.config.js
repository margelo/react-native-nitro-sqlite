const path = require('path')
const pak = require('../../packages/react-native-nitro-sqlite/package.json')

module.exports = {
  dependencies: {
    'react-native-quick-base64': { platforms: { ios: null } },
    [pak.name]: {
      root: path.join(__dirname, '../../packages/react-native-nitro-sqlite'),
    },
  },
}
