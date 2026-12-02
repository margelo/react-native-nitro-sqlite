import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import {
  appendFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
} from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join, resolve } from 'node:path'

if (process.platform !== 'darwin') {
  throw new Error('Host Hermes conversion tests require macOS.')
}
if (process.argv.length !== 3) {
  throw new Error(
    'Usage: node scripts/setup-hermes-host.mjs <output-directory>',
  )
}

const require = createRequire(import.meta.url)
const reactNative = require.resolve('react-native/package.json')
const reactNativeRoot = dirname(reactNative)
const reactNativeVersion = require(reactNative).version
const hermesVersion = require(
  require.resolve('hermes-compiler/package.json', { paths: [reactNativeRoot] }),
).version
if (
  process.env.HERMES_VERSION &&
  process.env.HERMES_VERSION !== hermesVersion
) {
  throw new Error('HERMES_VERSION must match the installed hermes-compiler.')
}
const { resolveHermesArtifact } = require(
  join(reactNativeRoot, 'scripts/spm/download-spm-artifacts.js'),
)
const artifact = await resolveHermesArtifact(
  reactNativeVersion,
  'debug',
  null,
  reactNativeRoot,
)
if (artifact.version !== hermesVersion) {
  throw new Error(
    'Resolved Hermes does not match the installed hermes-compiler.',
  )
}

const output = resolve(process.argv[2])
mkdirSync(output, { recursive: true })
const archive = join(output, 'hermes.tar.gz')
execFileSync(
  'curl',
  ['--fail', '--location', '--retry', '3', artifact.url, '-o', archive],
  {
    stdio: 'inherit',
  },
)
// shortcut: the digest comes from the same Maven repository, so this catches corrupt or partial downloads but not a compromised publisher; verify the .asc signature if that matters.
const publishedDigest = execFileSync(
  'curl',
  [
    '--fail',
    '--silent',
    '--show-error',
    '--location',
    '--retry',
    '3',
    `${artifact.url}.sha256`,
  ],
  { encoding: 'utf8' },
)
  .trim()
  .split(/\s+/)[0]
const archiveDigest = createHash('sha256')
  .update(readFileSync(archive))
  .digest('hex')
if (archiveDigest !== publishedDigest) {
  throw new Error(
    `Hermes archive SHA-256 ${archiveDigest} does not match the published ${publishedDigest}.`,
  )
}
execFileSync('tar', [
  '-xzf',
  archive,
  '-C',
  output,
  './destroot/include',
  './destroot/Library/Frameworks/macosx',
])
const sdk = join(output, 'destroot')
if (
  !existsSync(join(sdk, 'include/hermes/hermes.h')) ||
  !existsSync(
    join(sdk, 'Library/Frameworks/macosx/hermesvm.framework/hermesvm'),
  )
) {
  throw new Error('Downloaded Hermes host SDK is incomplete.')
}
writeFileSync(
  join(output, 'artifact.json'),
  JSON.stringify({ reactNativeVersion, ...artifact }, null, 2) + '\n',
)
if (process.env.GITHUB_ENV) {
  appendFileSync(process.env.GITHUB_ENV, `NITRO_SQLITE_HERMES_DIR=${sdk}\n`)
}
console.log(`Hermes ${hermesVersion} host SDK: ${sdk}`)
