const fs = require('node:fs')
const path = require('node:path')

const output = path.resolve(process.argv[2])
const source = path.resolve('node_modules/react-native-nitro-modules/cpp/core')
fs.mkdirSync(path.join(output, 'NitroModules'), { recursive: true })
for (const header of fs.readdirSync(source, {
  recursive: true,
  withFileTypes: true,
})) {
  if (!header.isFile() || !header.name.endsWith('.hpp')) continue
  const file = path.join(header.parentPath, header.name).replaceAll('\\', '/')
  fs.writeFileSync(
    path.join(output, 'NitroModules', header.name),
    `#pragma once\n#include "${file}"\n`,
  )
}
