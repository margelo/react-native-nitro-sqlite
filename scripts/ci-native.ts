import { execFileSync } from 'node:child_process'
import { appendFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

/** The label that requests native checks on main after a pull request merges. */
export const nativeLabel = 'native-ci'

/** A pull request associated with a commit, as returned by GitHub. */
export type CommitPullRequest = {
  readonly number: number
  readonly mergeCommitSha: string | null
  readonly labels: readonly string[]
}

/**
 * Decides whether a CI run builds and tests the native apps.
 * Pull requests only run Linux checks. A push to main runs native checks only when it is the merge commit of a
 * pull request labelled `native-ci`. Full, scheduled, manual and release runs always run them.
 * @param options.event The GitHub event that started the run, including the caller's event for reusable workflows.
 * @param options.isFull Whether the run tests every native configuration.
 * @param options.sha The commit the run tests.
 * @param options.pullRequests Pull requests associated with that commit. Only read for pushes.
 * @returns Whether to run native jobs, and the merged pull request to notify when they fail.
 */
export function selectNative(options: {
  event: string
  isFull: boolean
  sha: string
  pullRequests: () => readonly CommitPullRequest[]
}): { isNative: boolean; pullRequest: string } {
  if (options.event === 'pull_request') {
    return { isNative: false, pullRequest: '' }
  }
  if (options.event !== 'push' || options.isFull) {
    return { isNative: true, pullRequest: '' }
  }
  const merged = options
    .pullRequests()
    .find((pullRequest) => pullRequest.mergeCommitSha === options.sha)
  if (!merged?.labels.includes(nativeLabel)) {
    return { isNative: false, pullRequest: '' }
  }
  return { isNative: true, pullRequest: String(merged.number) }
}

/**
 * Validates GitHub's list of pull requests associated with a commit.
 * @param response The parsed response of `GET /repos/{owner}/{repo}/commits/{sha}/pulls`.
 * @returns The fields needed to find the merged pull request and its labels.
 * @throws If the response does not have the documented shape.
 */
export function parseCommitPullRequests(
  response: unknown,
): CommitPullRequest[] {
  if (!Array.isArray(response)) {
    throw new Error('GitHub did not return a list of pull requests.')
  }
  return response.map((pullRequest: unknown) => {
    if (
      !pullRequest ||
      typeof pullRequest !== 'object' ||
      !('number' in pullRequest) ||
      typeof pullRequest.number !== 'number' ||
      !('merge_commit_sha' in pullRequest) ||
      (pullRequest.merge_commit_sha !== null &&
        typeof pullRequest.merge_commit_sha !== 'string') ||
      !('labels' in pullRequest) ||
      !Array.isArray(pullRequest.labels)
    ) {
      throw new Error('Invalid pull request metadata.')
    }
    return {
      number: pullRequest.number,
      mergeCommitSha: pullRequest.merge_commit_sha,
      labels: pullRequest.labels.map((label: unknown) => {
        if (
          !label ||
          typeof label !== 'object' ||
          !('name' in label) ||
          typeof label.name !== 'string'
        ) {
          throw new Error('Invalid pull request label.')
        }
        return label.name
      }),
    }
  })
}

function main(): void {
  const { CI_EVENT, CI_FULL, GITHUB_OUTPUT, GITHUB_REPOSITORY, GITHUB_SHA } =
    process.env
  if (!CI_EVENT || !GITHUB_OUTPUT || !GITHUB_REPOSITORY || !GITHUB_SHA) {
    throw new Error('Event, output, repository and commit are required.')
  }
  const { isNative, pullRequest } = selectNative({
    event: CI_EVENT,
    isFull: CI_FULL === 'true',
    sha: GITHUB_SHA,
    pullRequests: () =>
      parseCommitPullRequests(
        JSON.parse(
          execFileSync(
            'gh',
            ['api', `repos/${GITHUB_REPOSITORY}/commits/${GITHUB_SHA}/pulls`],
            { encoding: 'utf8' },
          ),
        ),
      ),
  })
  appendFileSync(
    GITHUB_OUTPUT,
    `native=${isNative}\npull_request=${pullRequest}\n`,
  )
}

if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  main()
}
