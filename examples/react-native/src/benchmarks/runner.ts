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
  buildLabel: string,
  onProgress: (label: string, result?: BenchmarkResult) => void,
): Promise<BenchmarkReport> {
  const model =
    'Model' in Platform.constants ? Platform.constants.Model : undefined
  return runCases(cases, buildLabel, onProgress, {
    appVersion: version,
    platform: Platform.OS,
    osVersion: Platform.Version,
    deviceModel: typeof model === 'string' ? model : undefined,
    developmentBuild: __DEV__,
    getDeviceIdentifier,
    measureProcessMemory,
  })
}
