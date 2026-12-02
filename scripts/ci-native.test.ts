import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import {
  type CommitPullRequest,
  parseCommitPullRequests,
  selectNative,
} from './ci-native.ts'

const root = fileURLToPath(new URL('../', import.meta.url))
const sha = 'f085db0e8acff36cfa8dc28916ea7a12b7cfd727'
const labelled: CommitPullRequest = {
  number: 571,
  mergeCommitSha: sha,
  labels: ['bug', 'native-ci'],
}

test('pull request commits never run native checks, even when labelled', () => {
  assert.deepEqual(
    selectNative({
      event: 'pull_request',
      isFull: false,
      sha,
      pullRequests: unexpectedLookup,
    }),
    { isNative: false, pullRequest: '' },
  )
})

test('scheduled, manual and release runs always run native checks', () => {
  for (const [event, isFull] of [
    ['schedule', true],
    ['workflow_dispatch', true],
    ['workflow_dispatch', false],
    ['push', true],
  ] as const) {
    assert.deepEqual(
      selectNative({ event, isFull, sha, pullRequests: unexpectedLookup }),
      { isNative: true, pullRequest: '' },
      `${event}, full ${isFull}`,
    )
  }
})

test('a push runs native checks for the merge commit of a labelled pull request', () => {
  assert.deepEqual(
    selectNative({
      event: 'push',
      isFull: false,
      sha,
      pullRequests: () => [labelled],
    }),
    { isNative: true, pullRequest: '571' },
  )
})

test('a push skips native checks without the label or a merged pull request', () => {
  for (const pullRequests of [
    [],
    [{ ...labelled, labels: ['bug'] }],
    [{ ...labelled, mergeCommitSha: null }],
    [{ ...labelled, mergeCommitSha: 'another merge commit' }],
  ]) {
    assert.deepEqual(
      selectNative({
        event: 'push',
        isFull: false,
        sha,
        pullRequests: () => pullRequests,
      }),
      { isNative: false, pullRequest: '' },
    )
  }
})

test('GitHub commit pull requests are validated and reduced to labels', () => {
  assert.deepEqual(
    parseCommitPullRequests([
      {
        number: 571,
        merge_commit_sha: sha,
        labels: [{ name: 'native-ci', color: 'ededed' }],
        title: 'fix: keep inherited column names',
      },
      { number: 3, merge_commit_sha: null, labels: [] },
    ]),
    [
      { number: 571, mergeCommitSha: sha, labels: ['native-ci'] },
      { number: 3, mergeCommitSha: null, labels: [] },
    ],
  )
  assert.throws(() => parseCommitPullRequests({}), /list of pull requests/)
  assert.throws(
    () => parseCommitPullRequests([{ number: '1', merge_commit_sha: null }]),
    /Invalid pull request metadata/,
  )
  assert.throws(
    () =>
      parseCommitPullRequests([
        { number: 1, merge_commit_sha: null, labels: ['native-ci'] },
      ]),
    /Invalid pull request label/,
  )
})

test('the labeler skips release PRs and labels native sources only', () => {
  const workflow = readFileSync(
    `${root}.github/workflows/label-native-ci.yml`,
    'utf8',
  )
  assert.match(workflow, /pull_request_target:/)
  assert.match(workflow, /!startsWith\(github\.head_ref, 'release-please--'\)/)
  assert.doesNotMatch(workflow, /actions\/checkout/)
  const config = readFileSync(`${root}.github/labeler.yml`, 'utf8')
  assert.match(config, /^native-ci:/m)
  for (const glob of [
    'packages/*/cpp/**',
    'packages/*/android/**',
    'packages/*/ios/**',
    'packages/*/*.podspec',
    'packages/*/nitrogen/generated/**',
    'examples/react-native/ios/**',
    'examples/react-native/android/**',
    'examples/react-native/macos/**',
    'packages/integrations/react-native/*/cpp/**',
  ]) {
    assert.ok(config.includes(`'${glob}'`), glob)
  }
  for (const glob of ['packages/*/src/**', 'bun.lock', 'docs/**']) {
    assert.ok(!config.includes(`'${glob}'`), glob)
  }
})

function unexpectedLookup(): never {
  throw new Error('Only pushes look up their pull request.')
}
