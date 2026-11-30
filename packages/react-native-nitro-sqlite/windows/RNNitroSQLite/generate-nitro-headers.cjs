const fs = require('node:fs')
const path = require('node:path')

const [nitroDirectory, outputDirectory] = process.argv.slice(2)
const { version } = require(path.join(nitroDirectory, 'package.json'))
if (version !== '0.37.2') {
  throw new Error(
    `Nitro SQLite on Windows requires react-native-nitro-modules 0.37.2. Found ${version}.`,
  )
}

const sourceDirectory = path.join(nitroDirectory, 'cpp', 'core')
const includeDirectory = path.join(outputDirectory, 'NitroModules')
fs.mkdirSync(includeDirectory, { recursive: true })
for (const header of fs.readdirSync(sourceDirectory, {
  recursive: true,
  withFileTypes: true,
})) {
  if (!header.isFile() || !header.name.endsWith('.hpp')) continue
  const source = path.join(header.parentPath, header.name).replaceAll('\\', '/')
  const wrapper = path.join(includeDirectory, header.name)
  const contents = `#pragma once\n#include "${source}"\n`
  if (
    !fs.existsSync(wrapper) ||
    fs.readFileSync(wrapper, 'utf8') !== contents
  ) {
    fs.writeFileSync(wrapper, contents)
  }
}
