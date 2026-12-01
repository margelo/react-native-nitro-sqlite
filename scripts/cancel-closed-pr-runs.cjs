const { setTimeout: delay } = require('node:timers/promises')

const activeStatuses = [
  'requested',
  'waiting',
  'pending',
  'queued',
  'in_progress',
]
const releaseWorkflows = new Set([
  '.github/workflows/release.yml',
  '.github/workflows/build-android-release.yml',
])

async function cancelClosedPrRuns({ github, context, core, wait = delay }) {
  const { actions, pulls } = github.rest
  const repo = context.repo
  const defaultBranch = context.payload.repository.default_branch
  const closed =
    context.eventName === 'pull_request_target'
      ? context.payload.pull_request
      : null
  if (
    context.eventName !== 'schedule' &&
    (!closed || context.payload.action !== 'closed')
  ) {
    throw new Error('Expected a PR close event or a scheduled run')
  }

  const runs = new Map()
  for (const status of activeStatuses) {
    const page = await github.paginate(actions.listWorkflowRunsForRepo, {
      ...repo,
      status,
      per_page: 100,
      ...(closed && { branch: closed.head.ref }),
    })
    for (const run of page) runs.set(run.id, run)
  }

  const histories = new Map()
  const requested = []
  for (const run of runs.values()) {
    if (
      !isPrBuild(run, defaultBranch) ||
      !run.head_repository ||
      !run.head_branch
    )
      continue
    if (
      closed &&
      (run.head_branch !== closed.head.ref ||
        run.head_repository.id !== closed.head.repo?.id)
    )
      continue

    const head = `${run.head_repository.owner.login}:${run.head_branch}`
    if (!histories.has(head)) {
      histories.set(
        head,
        await github.paginate(pulls.list, {
          ...repo,
          head,
          state: 'all',
          per_page: 100,
        }),
      )
    }
    const pr = await findClosedPr(
      run,
      histories.get(head),
      repo,
      async (number) => {
        const commits = await github.paginate(pulls.listCommits, {
          ...repo,
          pull_number: number,
          per_page: 100,
        })
        return commits.some((commit) => commit.sha === run.head_sha)
      },
    )
    if (!pr || (closed && pr.number !== closed.number)) continue

    const params = { ...repo, run_id: run.id }
    async function stillEligible() {
      const { data: current } = await actions.getWorkflowRun(params)
      if (
        !isPrBuild(current, defaultBranch) ||
        current.run_attempt !== run.run_attempt
      )
        return false
      if (current.pull_requests?.some((item) => item.number !== pr.number))
        return false
      const { data } = await pulls.get({ ...repo, pull_number: pr.number })
      return data.state === 'closed' && data.closed_at === pr.closed_at
    }
    if (!(await stillEligible())) continue
    core.info(`Cancelling run ${run.id} for closed PR #${pr.number}`)
    await requestCancellation(actions.cancelWorkflowRun, params)
    requested.push({ params, stillEligible })
  }

  if (!requested.length) return
  // GitHub accepts cancellation before runners stop. Jobs using always() can keep running.
  await wait(60_000)
  for (const { params, stillEligible } of requested) {
    if (await stillEligible()) {
      core.info(
        `Force-cancelling run ${params.run_id} after graceful cancellation`,
      )
      const accepted = await requestCancellation(
        actions.forceCancelWorkflowRun,
        params,
      )
      if (!accepted && (await stillEligible())) {
        core.setFailed(
          `GitHub declined force-cancellation for active run ${params.run_id}`,
        )
      }
    }
  }
}

function isPrBuild(run, defaultBranch) {
  if (!activeStatuses.includes(run.status) || releaseWorkflows.has(run.path)) {
    return false
  }
  if (run.event === 'pull_request') return true
  return (
    run.event === 'workflow_dispatch' &&
    run.path === '.github/workflows/ci.yml' &&
    run.head_branch !== defaultBranch &&
    run.display_title !== 'CI (manual)'
  )
}

async function findClosedPr(run, history, repo, hasEarlierCommit) {
  // GitHub can drop pull_requests after merge. A head can also be reused or target several bases.
  const possible = history.filter(
    (pr) =>
      pr.head.ref === run.head_branch &&
      (!pr.head.repo || pr.head.repo.id === run.head_repository.id) &&
      pr.created_at <= run.created_at &&
      (!pr.closed_at || run.created_at <= pr.closed_at),
  )
  if (possible.length !== 1) return
  const [pr] = possible
  if (
    pr.state !== 'closed' ||
    !pr.closed_at ||
    pr.head.repo?.id !== run.head_repository.id
  )
    return

  const numbers = new Set((run.pull_requests ?? []).map((item) => item.number))
  if (run.event === 'workflow_dispatch') {
    // Older manual runs have no durable PR label. Require GitHub to identify their PR.
    if (run.display_title?.startsWith('CI for PR #')) {
      if (run.display_title !== `CI for PR #${pr.number}`) return
      numbers.add(pr.number)
    }
    if (!numbers.size) return
  }
  const prefix = `${repo.owner}/${repo.repo}/.github/workflows/`.toLowerCase()
  for (const workflow of run.referenced_workflows || []) {
    if (!workflow.path.toLowerCase().startsWith(prefix)) continue
    const match = /^refs\/pull\/(\d+)\/merge$/.exec(workflow.ref)
    if (match) numbers.add(Number(match[1]))
  }
  if (numbers.size) {
    if (numbers.size !== 1 || !numbers.has(pr.number)) return
    if (run.event !== 'workflow_dispatch') return pr
  }
  if (run.head_sha === pr.head.sha || (await hasEarlierCommit(pr.number)))
    return pr
}

async function requestCancellation(cancel, params) {
  try {
    await cancel(params)
    return true
  } catch (error) {
    // The run can finish or another close/scheduled sweep can cancel it first.
    if (error.status !== 409) throw error
    return false
  }
}

module.exports = { cancelClosedPrRuns, findClosedPr }
