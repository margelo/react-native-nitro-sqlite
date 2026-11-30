import type { BenchmarkLaunch } from '../../../shared/benchmarks/launch'
import { benchmarkBuild } from './buildInfo'
import { version } from '../../package.json'
import { Platform } from 'react-native'
import { getDeviceIdentifier, measureProcessMemory } from './memory'
import {
  runBenchmarkCases as runCases,
  type BenchmarkCase,
  type BenchmarkReport,
  type BenchmarkResult,
} from '../../../shared/benchmarks/runCases'

export type * from '../../../shared/benchmarks/runCases'

export function runBenchmarkCases(
  cases: BenchmarkCase[],
  launch: BenchmarkLaunch,
  onProgress: (label: string, result?: BenchmarkResult) => void,
): Promise<BenchmarkReport> {
  const model =
    'Model' in Platform.constants ? Platform.constants.Model : undefined
  return runCases(cases, launch.buildLabel, onProgress, {
    launch,
    buildInfo: benchmarkBuild,
    appVersion: version,
    platform: Platform.OS,
    osVersion: Platform.Version,
    deviceModel: typeof model === 'string' ? model : undefined,
    developmentBuild: __DEV__,
    getDeviceIdentifier,
    measureProcessMemory,
  })
}
