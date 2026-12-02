import { execFileSync, spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { git, validateReleaseVersions } from './release-plan.ts'
import {
  checkTrustedPublishers,
  distributionTag,
  pendingPackages,
  releasePackages,
  verifyPublication,
} from './release-registry.ts'

/** Build and validate all packages before publishing any package from the selected tag.
 * Checks internal versions, repository metadata, lockfiles, source cleanliness, existing publications and trusted publishers.
 * Retries skip packages whose registry metadata records the same release commit.
 * A version npm still processes from an earlier attempt counts as published once verification confirms its commit.
 * @param version Exact version already committed and tagged by Release Please.
 * @throws Before publication on failed validation, or after publication if registry verification fails.
 */
export async function publishRelease(version: string): Promise<void> {
  validateReleaseVersions(version)
  const repository = process.env.GITHUB_REPOSITORY
  if (!repository) throw new Error('GITHUB_REPOSITORY is required.')
  validateRepositoryMetadata(repository)
  const commit = git('rev-parse', 'HEAD')
  if (git('rev-list', '-n', '1', `v${version}`) !== commit)
    throw new Error('Release tag does not match HEAD.')
  execFileSync('bun', ['run', 'check:lockfile'], { stdio: 'inherit' })
  for (const name of releasePackages) {
    const cwd = packageDirectory(name)
    execFileSync('bun', ['run', 'typecheck'], { cwd, stdio: 'inherit' })
    // The NitroUI packages have no lint setup; their typecheck and prepublish builds still run.
    if (hasScript(cwd, 'lint'))
      execFileSync('bun', ['run', 'lint'], { cwd, stdio: 'inherit' })
    execFileSync('bun', ['run', 'prepublishOnly'], { cwd, stdio: 'inherit' })
  }
  if (git('status', '--porcelain', '--untracked-files=no'))
    throw new Error(
      'Package checks changed tracked files. Fix and commit them before publishing.',
    )
  const pending = await pendingPackages(version, commit)
  await checkTrustedPublishers(pending)
  const tag = await distributionTag(version)
  for (const name of pending) {
    // npm's CLI exchanges GitHub OIDC credentials and records provenance without a publishing token.
    const result = spawnSync(
      'npm',
      [
        'publish',
        '--access',
        'public',
        '--provenance',
        '--tag',
        tag,
        '--workspaces=false',
        // Every package's prepublishOnly hook ran before the first registry write.
        '--ignore-scripts',
      ],
      {
        cwd: packageDirectory(name),
        stdio: ['inherit', 'inherit', 'pipe'],
        encoding: 'utf8',
      },
    )
    const stderr = result.stderr ?? ''
    process.stderr.write(stderr)
    // npm hides a new version for several minutes and rejects a second publish of it until then.
    const stagedByEarlierAttempt = /previously staged version/.test(stderr)
    if (result.status !== 0 && !stagedByEarlierAttempt)
      throw new Error(`${name}: npm publish failed.`, { cause: result.error })
  }
  // Verify after publishing every package, so npm's processing delays overlap.
  for (const name of pending) await verifyPublication(name, version, commit)
}

/** Require every published manifest to name this repository and its own directory.
 * npm rejects a provenance bundle whose repository URL differs from the workflow's repository.
 * @param repository GitHub owner and name, such as margelo/nitro-sqlite.
 * @throws If a package's repository URL or directory differs.
 */
export function validateRepositoryMetadata(repository: string): void {
  const url = `git+https://github.com/${repository}.git`
  for (const name of releasePackages) {
    const directory = packageDirectory(name)
    const manifest: unknown = JSON.parse(
      readFileSync(`${directory}/package.json`, 'utf8'),
    )
    const metadata =
      manifest && typeof manifest === 'object' && 'repository' in manifest
        ? manifest.repository
        : undefined
    const isRepositoryValid =
      !!metadata &&
      typeof metadata === 'object' &&
      'url' in metadata &&
      metadata.url === url &&
      'directory' in metadata &&
      metadata.directory === directory
    if (!isRepositoryValid)
      throw new Error(
        `${name}: repository must have url ${url} and directory ${directory}.`,
      )
  }
}

function packageDirectory(name: string): string {
  const integration = name.match(/^(react-native-)?nitro-sqlite-(.+)$/)
  if (!integration) return `packages/${name}`
  const host = integration[1] ? 'react-native' : 'nitro-ui'
  return `packages/integrations/${host}/${integration[2]}`
}

function hasScript(directory: string, script: string): boolean {
  const manifest: unknown = JSON.parse(
    readFileSync(`${directory}/package.json`, 'utf8'),
  )
  if (!manifest || typeof manifest !== 'object' || !('scripts' in manifest))
    return false
  const { scripts } = manifest
  return !!scripts && typeof scripts === 'object' && script in scripts
}

if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  const version = process.argv[2]
  if (!version) throw new Error('Provide the release version.')
  await publishRelease(version)
}
