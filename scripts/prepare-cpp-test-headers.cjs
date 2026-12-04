const fs = require('node:fs')
const path = require('node:path')

const output = path.resolve(process.argv[2])
const source = path.resolve(
  'node_modules/react-native-nitro-modules/cpp/core/include',
)
fs.cpSync(source, output, { recursive: true })
