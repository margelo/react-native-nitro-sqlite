export interface BenchmarkBuildInfo {
  libraryVersion: string
  gitSha: string | null
  nitroModulesVersion: string
  buildId: 'A' | 'B' | 'C' | null
  iosBuildSystem: 'CocoaPods' | 'SwiftPM' | null
}

