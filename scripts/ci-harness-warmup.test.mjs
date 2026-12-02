import assert from 'node:assert/strict'
import { once } from 'node:events'
import { readFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { join } from 'node:path'
import test from 'node:test'
import { runInNewContext } from 'node:vm'
import { createHarnessPluginManager } from '@react-native-harness/plugins'
import { suiteBundleWarmup } from '../examples/shared/tests/harness-warmup.mjs'

const suiteFiles = [
  'tests/harness/mikro-orm.harness.ts',
  'tests/harness/drizzle.harness.tsx',
]

for (const platform of ['ios', 'android']) {
  test(`warmup matches Harness runtime requests for ${platform} and releases each graph`, async (t) => {
    const requests = []
    const context = await metroFixture(t, (request, response) => {
      requests.push(`${request.method} ${request.url}`)
      response.end('bundle')
    })
    context.runner.platformId = platform
    await suiteBundleWarmup.hooks.run.started(context)

    // Compare against the installed runtime rather than a second URL formula.
    const runtimeRequests = []
    const runtimeUrl = new URL(
      './bundler/bundle.js',
      import.meta.resolve('@react-native-harness/runtime/entry-point'),
    )
    const runtime = readFileSync(runtimeUrl, 'utf8')
      .replace(/^import .*;$/gm, '')
      .replaceAll('export const ', 'const ')
    const { fetchModule, releaseModule } = runInNewContext(
      `${runtime}\n;({ fetchModule, releaseModule })`,
      {
        Platform: { OS: platform },
        getDevServerUrl: () => `http://localhost:${context.config.metroPort}/`,
        URLSearchParams,
        fetch: async (url, options) => {
          const parsed = new URL(url)
          runtimeRequests.push(
            `${options?.method ?? 'GET'} ${parsed.pathname}${parsed.search}`,
          )
          return { ok: true, text: async () => 'bundle' }
        },
      },
    )
    for (const file of suiteFiles) {
      await fetchModule(file)
      await releaseModule(file)
    }
    assert.deepEqual(requests, runtimeRequests)
  })
}

test('warmup uses the selected runner bundle platform', async (t) => {
  const context = await metroFixture(t, (request, response) => {
    assert.equal(
      new URL(request.url, 'http://localhost').searchParams.get('platform'),
      'ios',
    )
    response.end('bundle')
  })
  context.runner.bundlePlatform = 'ios'
  await suiteBundleWarmup.hooks.run.started(context)
})

for (const method of ['GET', 'DELETE']) {
  test(`Metro ${method} errors fail warmup with the suite and response`, async (t) => {
    const requests = []
    const context = await metroFixture(t, (request, response) => {
      requests.push(request.method)
      response.statusCode = request.method === method ? 500 : 200
      response.end('Metro failure detail')
    })
    await assert.rejects(suiteBundleWarmup.hooks.run.started(context), {
      message: /mikro-orm.harness.ts.*HTTP 500.*Metro failure detail/,
    })
    assert.deepEqual(requests, method === 'GET' ? ['GET'] : ['GET', 'DELETE'])
  })
}

test('session cancellation aborts warmup instead of starting another suite', async (t) => {
  const controller = new AbortController()
  const requests = []
  const context = await metroFixture(t, (request) => {
    requests.push(request.url)
    controller.abort()
  })
  context.abortSignal = controller.signal
  await assert.rejects(suiteBundleWarmup.hooks.run.started(context), {
    name: 'AbortError',
  })
  assert.equal(requests.length, 1)
})

for (const hasBundleError of [false, true]) {
  test(`the installed Harness run gates app requests on warmup success (bundle error: ${hasBundleError})`, async (t) => {
    const requests = []
    const context = await metroFixture(t, (request, response) => {
      requests.push(request.method)
      response.statusCode = hasBundleError ? 500 : 200
      response.end('bundle')
    })
    const projectRoot = '/example'
    const config = { ...context.config, runners: [context.runner] }
    const manager = createHarnessPluginManager({
      plugins: [suiteBundleWarmup],
      projectRoot,
      config,
      runner: context.runner,
      abortSignal: context.abortSignal,
    })
    const { executeRun } = await import(
      new URL(
        './execute-run.js',
        import.meta.resolve('@react-native-harness/jest'),
      )
    )
    const appRequests = []
    const diagnostics = {
      enabled: false,
      child: () => diagnostics,
      start: () => ({ end() {} }),
    }
    const session = {
      config,
      context: { platform: context.runner },
      diagnostics,
      lifecycle: { emit() {} },
      onTestRunnerEvent: () => () => {},
      setRunState() {},
      callHook: manager.callHook,
      flushClientLogs: () => [],
      resetEnvironment() {},
      async ensureAppReady() {
        appRequests.push([...requests])
        // Stop at the native boundary. No device is allocated by this test.
        throw new Error('device boundary')
      },
    }
    const run = executeRun(
      session,
      suiteFiles.map((file) => ({ path: join(projectRoot, file) })),
      { isInterrupted: () => false },
      async () => {},
      { rootDir: projectRoot },
    )
    if (hasBundleError) {
      await assert.rejects(run, /Suite bundle warmup failed/)
      assert.deepEqual(appRequests, [])
      return
    }
    await run
    assert.deepEqual(
      appRequests,
      suiteFiles.map(() => ['GET', 'DELETE', 'GET', 'DELETE']),
    )
  })
}

test('the example enables warmup in CI without requiring diagnostics', async () => {
  const previous = {
    CI: process.env.CI,
    diagnostics: process.env.RN_HARNESS_DIAGNOSTICS,
  }
  try {
    for (const ci of ['true', 'false']) {
      process.env.CI = ci
      delete process.env.RN_HARNESS_DIAGNOSTICS
      const { default: config } = await import(
        `../examples/react-native/rn-harness.config.mjs?ci=${ci}`
      )
      assert.equal(config.plugins.includes(suiteBundleWarmup), ci === 'true')
    }
  } finally {
    for (const [key, value] of [
      ['CI', previous.CI],
      ['RN_HARNESS_DIAGNOSTICS', previous.diagnostics],
    ]) {
      if (value === undefined) delete process.env[key]
      else process.env[key] = value
    }
  }
})

async function metroFixture(t, handler) {
  const server = createServer(handler)
  server.listen(0)
  await once(server, 'listening')
  t.after(async () => {
    server.closeAllConnections()
    await new Promise((resolve) => server.close(resolve))
  })
  return {
    config: { metroPort: server.address().port },
    runner: {
      name: 'android',
      platformId: 'android',
      config: {},
      runner: 'unused',
    },
    testFiles: suiteFiles,
    abortSignal: new AbortController().signal,
    logger: { info() {} },
  }
}
