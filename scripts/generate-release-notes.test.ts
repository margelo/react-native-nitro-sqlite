import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import {
  mkdtempSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { versionChangelog } from './generate-release-notes.ts'

const script = fileURLToPath(
  new URL('./generate-release-notes.ts', import.meta.url),
)

test('combines the announcement, configured changelog, and new contributors from the selected release branch', () => {
  const githubNotes =
    "## What's Changed\n* unrelated generated list\n\n## New Contributors\n* @newcomer made their first contribution in https://github.com/margelo/react-native-nitro-sqlite/pull/1\n\n**Full Changelog**: contributor-section-end"
  withFixture(githubNotes, (directory) => {
    const notes = generate(directory)
    assert.match(notes, /^Custom announcement\.\n\n---\n\n/)
    assert.ok(notes.includes('🐛 Bug Fixes'))
    assert.match(notes, /repair runtime connections/)
    assert.match(notes, /v1\.0\.0\.\.\.v1\.0\.1/)
    assert.match(
      notes,
      /## New Contributors\n\* @newcomer made their first contribution in https:\/\/github\.com\/margelo\/react-native-nitro-sqlite\/pull\/1/,
    )
    assert.doesNotMatch(
      notes,
      /main only feature|initial release fixture|unrelated generated list|contributor-section-end/,
    )
  })
})

test('regenerates a published release from its previous tag and omits the section when there are no new contributors', () => {
  withFixture("## What's Changed\n* existing contributor", (directory) => {
    git(directory, 'tag', 'v1.0.1')
    const notes = generate(directory)
    assert.match(notes, /repair runtime connections/)
    assert.match(notes, /v1\.0\.0\.\.\.v1\.0\.1/)
    assert.doesNotMatch(notes, /New Contributors|No new contributors/)
  })
})

test('generates prerelease notes from the preceding release branch tag after merging tagged main', () => {
  const version = '11.0.0-nitro-v1.1'
  const previousTag = 'v11.0.0-nitro-v1.0'
  withFixture(
    '',
    (directory) => {
      git(directory, 'tag', previousTag)
      git(directory, 'commit', '--allow-empty', '-m', 'fix: update Nitro V1')
      git(directory, 'switch', 'main')
      git(directory, 'commit', '--allow-empty', '-m', 'fix: update main')
      git(directory, 'commit', '--allow-empty', '-m', 'chore: release 10.4.0')
      git(directory, 'tag', 'v10.4.0')
      git(directory, 'switch', 'release/1.0')
      git(directory, 'merge', '--no-ff', '--no-edit', 'main')
      writeFileSync(
        join(directory, 'CHANGELOG.md'),
        `# Changelog\n\n## ${version}\n\n* repair runtime connections\n`,
      )
      git(directory, 'commit', '-am', `chore: release ${version}`)
      git(directory, 'tag', `v${version}`)

      const notes = generate(directory, version)
      assert.ok(
        notes.includes(`The changes since ${previousTag} are listed below.`),
      )
      assert.ok(notes.includes('repair runtime connections'))
    },
    { version, previousTag },
  )
})

test('rejects a release increment before generating notes', () => {
  withFixture('', (directory) => {
    assert.throws(
      () => generate(directory, 'patch'),
      /An exact release version is required/,
    )
  })
})

test('supplies an announcement when no custom text exists and omits an empty contributors section', () => {
  withFixture(
    '## New Contributors\n\n**Full Changelog**: ignored',
    (directory) => {
      rmSync(join(directory, 'docs/releases/v1.0.1.md'))
      const notes = generate(directory)
      assert.match(notes, /^NitroSQLite 1.0.1 is available\./)
      assert.match(notes, /\n\n---\n\n## \[1.0.1\]/)
      assert.doesNotMatch(notes, /New Contributors|No new contributors/)
    },
  )
})

test('preserves generated sections and rejects a missing changelog version', () => {
  const changelog =
    '# Changelog\n\n## 2.0.0\n\n## ⚠ BREAKING CHANGES\n\n* changed API\n\n### ✨ Features\n\n* new feature\n\n## 1.0.0\n\n* old feature'
  assert.equal(
    versionChangelog(changelog, '2.0.0'),
    '## 2.0.0\n\n## ⚠ BREAKING CHANGES\n\n* changed API\n\n### ✨ Features\n\n* new feature',
  )
  assert.throws(() => versionChangelog(changelog, '3.0.0'), /no entry/)
})

function generate(directory: string, version = '1.0.1'): string {
  const destination = join(directory, 'notes.md')
  execFileSync(process.execPath, [script, version, destination], {
    cwd: directory,
    env: {
      ...process.env,
      PATH: `${join(directory, 'bin')}:${process.env.PATH}`,
      EXPECTED_RELEASE_COMMIT: git(directory, 'rev-parse', 'HEAD'),
    },
    stdio: 'pipe',
  })
  return readFileSync(destination, 'utf8')
}

function withFixture(
  body: string,
  run: (directory: string) => void,
  range = { version: '1.0.1', previousTag: 'v1.0.0' },
): void {
  const directory = mkdtempSync(join(tmpdir(), 'nitrosqlite-release-notes-'))
  try {
    git(directory, 'init', '-b', 'main')
    git(directory, 'config', 'user.name', 'Christoph Pader')
    git(directory, 'config', 'user.email', 'release-test@example.invalid')
    // Fixture commits stay inside this temporary repository and need no signing key in CI.
    git(directory, 'config', 'commit.gpgsign', 'false')
    writeFileSync(
      join(directory, 'package.json'),
      JSON.stringify({
        name: 'release-notes-fixture',
        version: '1.0.1',
      }),
    )
    writeFileSync(
      join(directory, 'CHANGELOG.md'),
      '# Changelog\n\n## [1.0.1](https://github.com/margelo/react-native-nitro-sqlite/compare/v1.0.0...v1.0.1)\n\n### 🐛 Bug Fixes\n\n* repair runtime connections\n\n## 1.0.0\n\n* initial release fixture\n',
    )
    mkdirSync(join(directory, 'docs/releases'), { recursive: true })
    writeFileSync(
      join(directory, 'docs/releases/v1.0.1.md'),
      'Custom announcement.\n',
    )
    git(directory, 'add', '.')
    git(directory, 'commit', '-m', 'chore: initial release fixture')
    git(directory, 'tag', 'v1.0.0')
    git(directory, 'branch', 'release/1.0')
    git(directory, 'commit', '--allow-empty', '-m', 'feat: main only feature')
    git(directory, 'tag', 'v1.2.0')
    git(directory, 'switch', 'release/1.0')
    git(
      directory,
      'commit',
      '--allow-empty',
      '-m',
      'fix: repair runtime connections',
    )
    mkdirSync(join(directory, 'bin'))
    writeFileSync(
      join(directory, 'bin/gh'),
      `#!/usr/bin/env node
const args = process.argv.slice(2)
const expected = [
  ${JSON.stringify(`previous_tag_name=${range.previousTag}`)},
  ${JSON.stringify(`tag_name=v${range.version}`)},
  'target_commitish=' + process.env.EXPECTED_RELEASE_COMMIT,
]
for (const field of expected) {
  if (!args.includes(field)) throw new Error('Missing GitHub release field ' + field + ' in ' + args.join(' '))
}
process.stdout.write(${JSON.stringify(JSON.stringify({ body }))})
`,
      { mode: 0o755 },
    )
    run(directory)
  } finally {
    rmSync(directory, { recursive: true, force: true })
  }
}

function git(directory: string, ...args: string[]): string {
  return execFileSync('git', args, {
    cwd: directory,
    encoding: 'utf8',
    stdio: 'pipe',
  }).trim()
}
