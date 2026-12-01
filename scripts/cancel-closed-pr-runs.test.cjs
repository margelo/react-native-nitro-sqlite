const assert = require('node:assert/strict')
const test = require('node:test')
const {
  cancelClosedPrRuns,
  findClosedPr,
} = require('./cancel-closed-pr-runs.cjs')

const repo = { owner: 'margelo', repo: 'react-native-nitro-sqlite' }
const headRepo = { id: 623876293, owner: { login: 'margelo' } }
const head = {
  ref: 'perf/v1-result-key-cache',
  sha: 'c26036f607262d580b5788dd51ee7796c54ffc60',
  repo: headRepo,
}
const merged = {
  number: 576,
  state: 'closed',
  created_at: '2026-12-01T01:46:21Z',
  closed_at: '2026-12-01T18:46:36Z',
  head,
}
const open = { ...merged, state: 'open', closed_at: null }
const run = {
  id: 46696506387,
  path: '.github/workflows/ci.yml',
  status: 'in_progress',
  event: 'pull_request',
  head_branch: head.ref,
  head_sha: head.sha,
  head_repository: headRepo,
  run_attempt: 1,
  created_at: '2026-12-01T16:52:51Z',
  pull_requests: [],
  referenced_workflows: [
    {
      path: 'margelo/react-native-nitro-sqlite/.github/workflows/test-harness-ios.yml@640d377795ed55662e316e5bd6e90abb7179fdd1',
      ref: 'refs/pull/576/merge',
    },
  ],
}

test('identifies the merged CI run even after a new PR reuses its branch and SHA', async () => {
  const later = { ...open, number: 600, created_at: merged.closed_at }
  assert.equal(await findClosedPr(run, [later, merged], repo), merged)
  assert.equal(
    await findClosedPr({ ...run, head_sha: 'earlier-head' }, [merged], repo),
    merged,
  )
})

test('leaves a run alone when its origin could be an open PR, even with a matching reusable workflow ref', async () => {
  assert.equal(await findClosedPr(run, [open], repo), undefined)
  assert.equal(
    await findClosedPr(run, [merged, { ...open, number: 577 }], repo),
    undefined,
  )
  assert.equal(
    await findClosedPr(
      { ...run, pull_requests: [{ number: 577 }] },
      [merged],
      repo,
    ),
    undefined,
  )
  assert.equal(
    await findClosedPr(
      {
        ...run,
        referenced_workflows: [
          { ...run.referenced_workflows[0], ref: 'refs/pull/577/merge' },
        ],
      },
      [merged],
      repo,
    ),
    undefined,
  )
})

test('matches a standalone fork run by repository, head, and PR lifetime', async () => {
  const fork = { id: 42, owner: { login: 'contributor' } }
  const forkPr = { ...merged, head: { ...head, repo: fork } }
  const standalone = { ...run, head_repository: fork, referenced_workflows: [] }
  assert.equal(await findClosedPr(standalone, [merged, forkPr], repo), forkPr)
  assert.equal(await findClosedPr(standalone, [merged], repo), undefined)
  assert.equal(
    await findClosedPr(
      { ...standalone, created_at: '2026-11-30T00:00:00Z' },
      [forkPr],
      repo,
    ),
    undefined,
  )
  assert.equal(
    await findClosedPr(
      { ...standalone, head_sha: 'earlier-commit' },
      [forkPr],
      repo,
      async (number) => number === forkPr.number,
    ),
    forkPr,
  )
  assert.equal(
    await findClosedPr(
      { ...standalone, head_sha: 'unknown' },
      [forkPr],
      repo,
      async () => false,
    ),
    undefined,
  )
})

function fixture({
  runs = [run],
  history = [merged],
  event = 'pull_request_target',
  livePr,
  beforeCancel,
  afterCancel,
  onCancel,
} = {}) {
  const requests = []
  const actions = {
    listWorkflowRunsForRepo() {},
    async cancelWorkflowRun({ run_id }) {
      requests.push(['cancel', run_id])
      onCancel?.()
    },
    async forceCancelWorkflowRun({ run_id }) {
      requests.push(['force', run_id])
    },
    async getWorkflowRun({ run_id }) {
      if (!requests.some(([, id]) => id === run_id)) {
        return { data: beforeCancel || runs.find((r) => r.id === run_id) }
      }
      return {
        data: afterCancel || {
          ...runs.find((r) => r.id === run_id),
          status: 'completed',
        },
      }
    },
  }
  const pulls = {
    list() {},
    async get() {
      return { data: livePr ? livePr() : merged }
    },
  }
  const statuses = []
  const github = {
    rest: { actions, pulls },
    async paginate(method, params) {
      assert.equal(params.per_page, 100)
      if (method === pulls.list) {
        assert.equal(params.head, 'margelo:perf/v1-result-key-cache')
        assert.equal(params.state, 'all')
        return history
      }
      assert.equal(method, actions.listWorkflowRunsForRepo)
      assert.equal(params.branch, event === 'schedule' ? undefined : head.ref)
      statuses.push(params.status)
      return runs.filter((r) => r.status === params.status)
    },
  }
  const context = {
    repo,
    eventName: event,
    payload: {
      repository: { default_branch: 'main' },
      ...(event === 'schedule'
        ? {}
        : { action: 'closed', pull_request: merged }),
    },
  }
  return {
    requests,
    statuses,
    execute: () =>
      cancelClosedPrRuns({
        github,
        context,
        core: { info() {} },
        wait: async () => {},
      }),
  }
}

test('both triggers cancel every active status, including queued jobs', async () => {
  const statuses = ['requested', 'waiting', 'pending', 'queued', 'in_progress']
  const runs = statuses.map((status, id) => ({ ...run, id, status }))
  for (const event of ['pull_request_target', 'schedule']) {
    const sweep = fixture({ event, runs })
    await sweep.execute()
    assert.deepEqual(sweep.statuses, statuses)
    assert.deepEqual(
      sweep.requests,
      runs.map((r) => ['cancel', r.id]),
    )
  }
})

test('excludes release workflows and independent runs, even on the same head', async () => {
  const events = [
    'push',
    'schedule',
    'workflow_dispatch',
    'release',
    'workflow_run',
    'pull_request_target',
  ]
  const runs = events.map((event) => ({ ...run, event }))
  runs.push(
    { ...run, path: '.github/workflows/release.yml' },
    { ...run, path: '.github/workflows/build-android-release.yml' },
  )
  for (const candidate of runs) {
    const sweep = fixture({ runs: [candidate] })
    await sweep.execute()
    assert.deepEqual(sweep.requests, [])
  }
})

test('cancels manually dispatched PR CI only with a unique, explicit PR association', async () => {
  const dispatched = {
    ...run,
    event: 'workflow_dispatch',
    pull_requests: [{ number: merged.number }],
    referenced_workflows: [],
  }
  for (const event of ['pull_request_target', 'schedule']) {
    const sweep = fixture({ event, runs: [dispatched] })
    await sweep.execute()
    assert.deepEqual(sweep.requests, [['cancel', run.id]])
  }
  const noLongerAssociated = { ...dispatched, pull_requests: [] }
  const stuck = fixture({
    runs: [dispatched],
    beforeCancel: noLongerAssociated,
    afterCancel: noLongerAssociated,
  })
  await stuck.execute()
  assert.deepEqual(stuck.requests, [
    ['cancel', run.id],
    ['force', run.id],
  ])
  for (const candidate of [
    { ...dispatched, pull_requests: [] },
    { ...dispatched, pull_requests: [{ number: 123 }] },
    { ...dispatched, head_branch: 'main' },
    { ...dispatched, path: '.github/workflows/release.yml' },
  ]) {
    const sweep = fixture({ runs: [candidate], event: 'schedule' })
    await sweep.execute()
    assert.deepEqual(sweep.requests, [])
  }
})

test('a late close delivery cannot cancel runs after the PR reopens', async () => {
  const sweep = fixture({ livePr: () => open })
  await sweep.execute()
  assert.deepEqual(sweep.requests, [])
})

test('only escalates when the same attempt is still active and the PR is still closed', async () => {
  const conflict = () => {
    throw Object.assign(new Error('Conflict'), { status: 409 })
  }
  const stuck = fixture({ onCancel: conflict, afterCancel: run })
  await stuck.execute()
  assert.deepEqual(stuck.requests, [
    ['cancel', run.id],
    ['force', run.id],
  ])
  for (const options of [
    { afterCancel: { ...run, run_attempt: 2 } },
    { afterCancel: { ...run, status: 'completed' } },
  ]) {
    const sweep = fixture(options)
    await sweep.execute()
    assert.deepEqual(sweep.requests, [['cancel', run.id]])
  }
  let current = merged
  const reopened = fixture({
    afterCancel: run,
    onCancel: () => {
      current = open
    },
    livePr: () => current,
  })
  await reopened.execute()
  assert.deepEqual(reopened.requests, [['cancel', run.id]])
})

test('null and missing associations do not interrupt a scheduled sweep', async () => {
  const runs = [null, undefined].map((pull_requests, id) => ({
    ...run,
    id,
    referenced_workflows: [],
    pull_requests,
  }))
  const sweep = fixture({ event: 'schedule', runs })
  await sweep.execute()
  assert.deepEqual(sweep.requests, [
    ['cancel', 0],
    ['cancel', 1],
  ])
})

test('manual CI keeps its declared PR after GitHub drops the association', async () => {
  const dispatched = {
    ...run,
    event: 'workflow_dispatch',
    display_title: 'CI for PR #576',
    pull_requests: null,
    referenced_workflows: [],
  }
  for (const event of ['pull_request_target', 'schedule']) {
    const sweep = fixture({
      runs: [dispatched],
      event,
      afterCancel: dispatched,
    })
    await sweep.execute()
    assert.deepEqual(sweep.requests, [
      ['cancel', run.id],
      ['force', run.id],
    ])
  }
  for (const overrides of [
    { display_title: 'CI for PR #575' },
    { display_title: 'CI for PR #abc', pull_requests: [{ number: 576 }] },
    { display_title: 'CI (manual)', pull_requests: [{ number: 576 }] },
    { pull_requests: [{ number: 575 }] },
  ]) {
    const sweep = fixture({ runs: [{ ...dispatched, ...overrides }] })
    await sweep.execute()
    assert.deepEqual(sweep.requests, [])
  }
})

test('a replaced attempt is skipped before graceful cancellation', async () => {
  const sweep = fixture({ beforeCancel: { ...run, run_attempt: 2 } })
  await sweep.execute()
  assert.deepEqual(sweep.requests, [])
})
