import { execFileSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

export const repositoryDirectory = fileURLToPath(new URL('..', import.meta.url))
export const repositoryUrl =
  'https://github.com/margelo/react-native-nitro-sqlite'
export const gitRevision =
  process.env.VERCEL_GIT_COMMIT_SHA ??
  execFileSync('git', ['rev-parse', 'HEAD'], {
    cwd: repositoryDirectory,
    encoding: 'utf8',
  }).trim()

export function getRepositorySourceUrl(path, line) {
  return `${repositoryUrl}/blob/${gitRevision}/${resolveSourcePath(path)}${line ? `#L${line}` : ''}`
}

export function resolveSourcePath(path) {
  const adapterSource = path.match(
    /^packages\/(react-native-nitro-sqlite)\/((?:src|cpp)\/.+)$/,
  )
  if (!adapterSource) return path

  const [, packageName, sourcePath] = adapterSource
  const platformPath = `packages/${packageName}/platform/${sourcePath}`
  if (existsSync(new URL(`../${platformPath}`, import.meta.url)))
    return platformPath

  return `packages/nitro-sqlite-core/${sourcePath}`
}
