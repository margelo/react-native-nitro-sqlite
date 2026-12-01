import '../src/polyfills'
import { describe, expect, it } from 'nitro-ui-harness'
import { benchmarkCases } from '../generated/benchmarks/cases'
import { runBenchmarkCases } from '../generated/benchmarks/runCases'
import { benchmarkRuntime } from '../src/benchmarkRuntime'

describe('Shared benchmark runner', () => {
  it('runs a batch workload with verification, timers, and process memory', async () => {
    const benchmark = benchmarkCases.find((item) => item.id === 'write-batch')
    if (benchmark == null) throw new Error('Batch benchmark case is missing')
    const progress: string[] = []
    const report = await runBenchmarkCases(
      [{ ...benchmark, measuredRuns: 1 }],
      'standalone-harness',
      (label) => {
        progress.push(label)
      },
      benchmarkRuntime,
    )
    expect(report.warmupRuns).toBe(1)
    expect(report.environment.buildLabel).toBe('standalone-harness')
    expect(report.results).toHaveLength(1)
    expect(progress).toHaveLength(2)
    const result = report.results[0]
    if (result?.status !== 'passed') {
      throw new Error(result?.error ?? 'Benchmark produced no result')
    }
    expect(result.samples).toHaveLength(1)
    expect(result.jsTimerDelayMs == null).toBe(false)
    expect(result.memory.status).toBe('measured')
    if (result.memory.status === 'measured') {
      expect(result.memory.intervalMs).toBe(20)
      expect(result.memory.baselineBytes > 0).toBe(true)
      expect(result.memory.peakBytes >= result.memory.baselineBytes).toBe(true)
    }
  }, 30000)
})
