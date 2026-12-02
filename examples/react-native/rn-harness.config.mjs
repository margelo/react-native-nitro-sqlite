import { readFileSync } from 'node:fs'
import {
  androidPlatform,
  androidEmulator,
} from '@react-native-harness/platform-android'
import {
  applePlatform,
  appleSimulator,
} from '@react-native-harness/platform-apple'
import { suiteBundleWarmup } from '../shared/tests/harness-warmup.mjs'

const app = JSON.parse(
  readFileSync(new URL('./app.json', import.meta.url), 'utf8'),
)

/** @type {import('@react-native-harness/config').Config} */
const config = {
  entryPoint: './index.js',
  appRegistryComponentName: app.name,

  runners: [
    androidPlatform({
      name: 'android',
      device: androidEmulator(
        process.env.ANDROID_EMULATOR_NAME ??
          'Pixel_7_Pro_Google_APIs_Android_15_API_35',
        {
          apiLevel: 35,
          profile: 'pixel_7_pro',
          diskSize: '6G',
          heapSize: '1G',
          snapshot: {
            enabled: true,
          },
        },
      ),
      bundleId: app.android.package,
    }),
    applePlatform({
      name: 'ios',
      device: appleSimulator(
        process.env.IOS_SIMULATOR_NAME ?? 'iPhone 17 Pro',
        process.env.IOS_SIMULATOR_OS ?? '26.5',
      ),
      bundleId: app.ios.bundleIdentifier,
    }),
  ],

  defaultRunner: 'android',
  bridgeTimeout: 300000,

  plugins: [
    ...(process.env.CI === 'true' ? [suiteBundleWarmup] : []),
    ...(process.env.CI === 'true' && process.env.RN_HARNESS_DIAGNOSTICS === '1'
      ? [
          {
            name: 'ci-progress',
            hooks: {
              metro: {
                bundleStarted: logProgress,
                bundleFinished: logProgress,
                bundleFailed: logProgress,
              },
              collection: { started: logProgress, finished: logProgress },
              test: { started: logProgress, finished: logProgress },
              runtime: { disconnected: logProgress },
            },
          },
        ]
      : []),
  ],

  resetEnvironmentBetweenTestFiles: true,
  unstable__skipAlreadyIncludedModules: false,
}

export default config

function logProgress({
  logger,
  timestamp,
  meta,
  file,
  name,
  duration,
  status,
}) {
  logger.info(
    JSON.stringify({
      timestamp,
      event: meta.hook,
      file,
      name,
      duration,
      status,
    }),
  )
}
