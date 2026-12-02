import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { gzipSync } from 'node:zlib'

const repositoryDirectory = fileURLToPath(new URL('../..', import.meta.url))
const archiveDirectory = join(repositoryDirectory, 'docs/api-archives')
const manifestPath = join(archiveDirectory, 'manifest.json')
const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'))
const requestedVersions = process.argv.slice(2)
assert.equal(manifest.format, 1)
for (const version of requestedVersions) {
  assert.ok(
    manifest.releases.some((release) => release.version === version),
    `Unknown version: ${version}`,
  )
}

for (const release of manifest.releases) {
  if (requestedVersions.length && !requestedVersions.includes(release.version))
    continue
  const commit = execFileSync('git', ['rev-parse', `${release.tag}^{commit}`], {
    cwd: repositoryDirectory,
    encoding: 'utf8',
  }).trim()
  assert.equal(commit, release.commit, `Release tag moved: ${release.tag}`)
  const temporaryDirectory = realpathSync(
    mkdtempSync(join(tmpdir(), 'nitro-api-release-')),
  )
  try {
    const source = execFileSync('git', ['archive', release.commit], {
      cwd: repositoryDirectory,
      maxBuffer: 128 * 1024 * 1024,
    })
    execFileSync('tar', ['-x', '-C', temporaryDirectory], { input: source })
    execFileSync('bun', ['install', '--frozen-lockfile', '--ignore-scripts'], {
      cwd: temporaryDirectory,
      stdio: 'inherit',
    })
    copyFileSync(
      new URL('./api-archive-sources.mjs', import.meta.url),
      join(temporaryDirectory, 'docs/scripts/api-archive-sources.mjs'),
    )
    const optionsPath = join(temporaryDirectory, 'docs/typedoc.json')
    const options = JSON.parse(readFileSync(optionsPath, 'utf8'))
    options.plugin.push('./scripts/api-archive-sources.mjs')
    writeFileSync(optionsPath, JSON.stringify(options))
    execFileSync('bun', ['run', '--cwd', 'docs', 'generate:api'], {
      cwd: temporaryDirectory,
      env: { ...process.env, VERCEL_GIT_REPO_OWNER: 'margelo', VERCEL_GIT_REPO_SLUG: 'nitro-sqlite', VERCEL_GIT_COMMIT_SHA: release.commit },
      stdio: 'inherit',
    })
    const files = readGeneratedFiles(
      join(temporaryDirectory, 'docs/content/api'),
    )
    verifySourceLinks({ files, release, temporaryDirectory })
    const generator = Object.fromEntries(
      [
        'typedoc',
        'typedoc-plugin-markdown',
        'typedoc-plugin-frontmatter',
        'typescript',
      ].map((name) => {
        const path = join(
          temporaryDirectory,
          'node_modules',
          name,
          'package.json',
        )
        return [name, JSON.parse(readFileSync(path, 'utf8')).version]
      }),
    )
    const compressed = gzipSync(
      JSON.stringify({
        format: 1,
        version: release.version,
        tag: release.tag,
        commit: release.commit,
        generator,
        files,
      }),
      { level: 9 },
    )
    mkdirSync(archiveDirectory, { recursive: true })
    writeFileSync(
      join(archiveDirectory, `${release.version}.json.gz`),
      compressed,
    )
    release.sha256 = createHash('sha256').update(compressed).digest('hex')
    release.bytes = compressed.length
    release.files = Object.keys(files).length
    release.pages = Object.keys(files).filter((path) =>
      path.endsWith('.mdx'),
    ).length
    console.log(
      `Archived ${release.tag}: ${release.pages} pages, ${release.bytes} bytes`,
    )
  } finally {
    rmSync(temporaryDirectory, { recursive: true, force: true })
  }
}
writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`)

function readGeneratedFiles(directory, prefix = '') {
  return Object.fromEntries(
    readdirSync(join(directory, prefix), { withFileTypes: true })
      .sort((left, right) =>
        left.name < right.name ? -1 : left.name > right.name ? 1 : 0,
      )
      .flatMap((entry) => {
        const path = prefix ? `${prefix}/${entry.name}` : entry.name
        if (entry.isDirectory())
          return Object.entries(readGeneratedFiles(directory, path))
        assert.ok(
          entry.isFile() && /(?:\.mdx|(?:^|\/)meta\.json)$/.test(path),
          `Unexpected generated file: ${path}`,
        )
        return [[path, readFileSync(join(directory, path), 'utf8')]]
      }),
  )
}

function verifySourceLinks({ files, release, temporaryDirectory }) {
  let sourceLinks = 0
  for (const [path, contents] of Object.entries(files)) {
    assert.ok(!contents.includes(temporaryDirectory), `Local path in ${path}`)
    assert.ok(
      !/https?:\/\/(?:localhost|127\.0\.0\.1)(?=[:/\s])/.test(contents),
      `Local URL in ${path}`,
    )
    for (const [, revision, sourcePath] of contents.matchAll(
      /https:\/\/github\.com\/margelo\/[^/]+\/blob\/([^/]+)\/([^\s)#]+)/g,
    )) {
      assert.equal(revision, release.commit, `Unpinned source URL in ${path}`)
      assert.ok(
        existsSync(join(temporaryDirectory, sourcePath)),
        `Missing release source ${sourcePath} in ${path}`,
      )
      sourceLinks++
    }
  }
  assert.ok(sourceLinks > 0, `Missing source URLs for ${release.tag}`)
}
