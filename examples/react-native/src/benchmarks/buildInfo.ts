import { version as libraryVersion } from '../../../../packages/react-native-nitro-sqlite/package.json'
import { version as nitroModulesVersion } from 'react-native-nitro-modules/package.json'
import type { BenchmarkBuildInfo } from '../../../shared/benchmarks/buildInfo'

export const benchmarkBuild: BenchmarkBuildInfo = {
  libraryVersion,
  gitSha: null,
  nitroModulesVersion,
  buildId: null,
  iosBuildSystem: null,
}
