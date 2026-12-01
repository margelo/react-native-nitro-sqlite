import { version } from '../package.json'
import type { BenchmarkRuntime } from '../generated/benchmarks/runCases'
import { measureProcessMemory, platform } from './platform'

export const benchmarkRuntime: BenchmarkRuntime = {
  appVersion: version,
  platform: platform.OS,
  osVersion: platform.version,
  deviceModel: platform.model,
  developmentBuild: __DEV__,
  getDeviceIdentifier: async () => platform.model,
  measureProcessMemory,
}
