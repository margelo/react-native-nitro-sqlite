import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { initializeAndroid } from 'nitro-ui-cli/init-android'
import { initializeIOS } from 'nitro-ui-cli/init-ios'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const require = createRequire(import.meta.url)
const { name } = JSON.parse(readFileSync(join(root, 'app.json'), 'utf8'))
const settings = JSON.parse(
  readFileSync(join(root, 'native-settings.json'), 'utf8'),
)
const { applicationId } = settings
const location = settings.ios?.databaseLocation
if (!['Documents', 'ApplicationSupport'].includes(location))
  throw new Error(
    'native-settings.json ios.databaseLocation must be Documents or ApplicationSupport',
  )
if (
  settings.ios.appGroup !== undefined &&
  typeof settings.ios.appGroup !== 'string'
)
  throw new Error('native-settings.json ios.appGroup must be a string')

const isIOSMissing = !existsSync(join(root, 'ios'))
const isAndroidMissing = !existsSync(join(root, 'android'))
if (isIOSMissing || isAndroidMissing) {
  // Stage the starter projects so a failed initializer leaves no partial project.
  const stagingDirectory = join(root, '.nitro')
  mkdirSync(stagingDirectory, { recursive: true })
  const temporary = mkdtempSync(join(stagingDirectory, 'native-starter-'))
  try {
    if (isIOSMissing) {
      await initializeIOS({
        root: temporary,
        bundleIdentifier: applicationId,
        displayName: name,
      })
      renameSync(join(temporary, 'ios'), join(root, 'ios'))
    }
    if (isAndroidMissing) {
      await initializeAndroid({ root: temporary, applicationId, name })
      renameSync(join(temporary, 'android'), join(root, 'android'))
    }
  } finally {
    rmSync(temporary, { recursive: true, force: true })
  }
}

update('ios/NitroUI/Info.plist', (content) => {
  const plist = setPlistString(content, 'NitroSQLite_DatabaseLocation', location)
  return setPlistString(plist, 'NitroSQLite_AppGroup', settings.ios.appGroup)
})
const fixture = readFileSync(
  join(root, '../shared/fixtures/load-file-with-error.sql'),
)
for (const destination of [
  'ios/NitroUI/load-file-with-error.sql',
  'android/app/src/main/assets/load-file-with-error.sql',
]) {
  mkdirSync(dirname(join(root, destination)), { recursive: true })
  writeIfChanged(join(root, destination), fixture)
}

const template = readFileSync(
  join(
    dirname(require.resolve('nitro-ui-cli/package.json')),
    'templates/module/Package.swift',
  ),
  'utf8',
)
writeIfChanged(
  join(root, 'Modules/ExampleTools/Package.swift'),
  template
    .replaceAll('__NAME__', 'ExampleTools')
    .replace('.iOS(.v16), .macOS(.v13)', '.iOS(.v16)'),
)

function update(file, transform) {
  const path = join(root, file)
  writeIfChanged(path, transform(readFileSync(path, 'utf8')))
}
function writeIfChanged(file, content) {
  const bytes = Buffer.isBuffer(content) ? content : Buffer.from(content)
  if (!existsSync(file) || !readFileSync(file).equals(bytes))
    writeFileSync(file, bytes)
}
function setPlistString(plist, key, value) {
  const pattern = new RegExp(`\\s*<key>${key}</key>\\s*<string>[^<]*</string>`)
  const withoutValue = plist.replace(pattern, '')
  if (value === undefined) return withoutValue
  const escaped = value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
  const end = withoutValue.lastIndexOf('</dict>')
  return `${withoutValue.slice(0, end).trimEnd()}\n\t<key>${key}</key>\n\t<string>${escaped}</string>\n${withoutValue.slice(end)}`
}
