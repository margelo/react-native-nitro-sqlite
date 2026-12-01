import { execFileSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

export const repositoryDirectory = fileURLToPath(new URL('..', import.meta.url))
const { VERCEL_GIT_REPO_OWNER, VERCEL_GIT_REPO_SLUG } = process.env
const repositorySlug =
  VERCEL_GIT_REPO_OWNER && VERCEL_GIT_REPO_SLUG
    ? `${VERCEL_GIT_REPO_OWNER}/${VERCEL_GIT_REPO_SLUG}`
    : getCheckoutSlug()
export const repositoryUrl = `https://github.com/${repositorySlug}`

function getCheckoutSlug() {
  const remote = execFileSync('git', ['remote', 'get-url', 'origin'], {
    cwd: repositoryDirectory,
    encoding: 'utf8',
  }).trim()
  const slug = remote.match(
    /(?:^|[@/])github\.com[:/]([\w.-]+\/[\w.-]+?)(?:\.git)?\/?$/i,
  )?.[1]
  if (!slug)
    throw new Error(
      'Set a GitHub origin or supply the Vercel repository owner and name to build source links.',
    )
  return slug
}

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
  const ormSource = path.match(
    /^packages\/integrations\/(?:react-native|nitro-ui)\/(kysely|mikro-orm)\/src\/(.+)$/,
  )
  if (ormSource) return `shared/orm/${ormSource[1]}/${ormSource[2]}`
  const driverSource = path.match(
    /^packages\/integrations\/(?:react-native|nitro-ui)\/drizzle\/(src\/.+)$/,
  )
  if (driverSource)
    return `packages/nitro-sqlite-drizzle-core/${driverSource[1]}`
  if (path === 'packages/integrations/nitro-ui/vec/src/helpers.ts') {
    return 'packages/integrations/react-native/vec/src/index.ts'
  }
  const adapterSource = path.match(
    /^packages\/(react-native-nitro-sqlite|nitro-sqlite)\/((?:src|cpp)\/.+)$/,
  )
  if (!adapterSource) return path

  const [, packageName, sourcePath] = adapterSource
  const platformPath = `packages/${packageName}/platform/${sourcePath}`
  if (existsSync(new URL(`../${platformPath}`, import.meta.url)))
    return platformPath

  return `packages/nitro-sqlite-core/${sourcePath}`
}
