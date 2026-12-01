/**
 * Warms the selected suite bundles on Harness's own Metro server in CI.
 * The awaited run-start hook completes before Harness creates the first app
 * session, so cold transforms do not compete with a live bridge heartbeat.
 * Bundle and graph-release failures abort the run with Metro's response.
 * This only builds JavaScript; Harness still collects and runs tests on device.
 *
 * @type {import('@react-native-harness/plugins').HarnessPlugin<object, import('@react-native-harness/config').Config>}
 */
export const suiteBundleWarmup = {
  name: 'suite-bundle-warmup',
  hooks: {
    run: {
      async started({ config, runner, testFiles, abortSignal, logger }) {
        const platform = runner.bundlePlatform ?? runner.platformId

        for (const file of testFiles) {
          // Match @react-native-harness/runtime's fetchModule request, including
          // Metro's defaults for omitted parameters. Use the already running
          // server so the resolver, transforms and cache are identical.
          const bundleName = file.split('.').slice(0, -1).join('.') + '.bundle'
          const url = new URL(
            bundleName,
            `http://localhost:${config.metroPort}/`,
          )
          url.search = new URLSearchParams({
            modulesOnly: 'true',
            platform,
          }).toString()

          logger.info(`Warming ${platform} suite bundle: ${file}`)
          const response = await fetch(url, { signal: abortSignal })
          const body = await response.text()
          if (!response.ok) {
            throw new Error(
              `Suite bundle warmup failed for ${file} (HTTP ${response.status}): ${body}`,
            )
          }

          // As in Harness's releaseModule, free each dependency graph while
          // retaining cached transforms rather than keeping all suites in RAM.
          const release = await fetch(url, {
            method: 'DELETE',
            signal: abortSignal,
          })
          const releaseBody = await release.text()
          if (!release.ok) {
            throw new Error(
              `Suite bundle graph release failed for ${file} (HTTP ${release.status}): ${releaseBody}`,
            )
          }
          logger.info(`Warmed ${platform} suite bundle: ${file}`)
        }
      },
    },
  },
}
