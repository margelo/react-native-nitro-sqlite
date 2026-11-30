export interface BenchmarkLaunch {
  buildLabel: string
  seed: number
}

export function createBenchmarkSeed(): number {
  return Math.floor(Math.random() * 0x100000000)
}

