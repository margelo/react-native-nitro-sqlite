import { NativeModules, Platform } from 'react-native'

import type { MemoryMeasurement } from '../../../shared/benchmarks/memoryTypes'
export type { MemoryMeasurement } from '../../../shared/benchmarks/memoryTypes'

interface NativeMemoryMeasurement {
  metric: 'physicalFootprint' | 'totalPss'
  baselineBytes: number
  peakBytes: number
  intervalMs: number
  peakWalBytes?: number
}

interface BenchmarkMemoryModule {
  startSampling(walPath: string | null): Promise<void>
  stopSampling(): Promise<NativeMemoryMeasurement>
  getProcessCpuMs(): Promise<number>
  getDeviceIdentifier(): Promise<string>
}

const nativeMemory = NativeModules.BenchmarkMemory as
  | BenchmarkMemoryModule
  | undefined

export async function measureProcessMemory(
  run: () => unknown | Promise<unknown>,
  walPath: string | null = null,
): Promise<MemoryMeasurement> {
  if (nativeMemory == null) {
    return {
      status: 'unavailable',
      reason: `No process memory sampler for ${Platform.OS}`,
    }
  }

  await nativeMemory.startSampling(walPath)
  try {
    await run()
  } catch (error) {
    try {
      await nativeMemory.stopSampling()
    } catch (cleanupError) {
      throw new AggregateError(
        [error, cleanupError],
        'Memory replay and sampler cleanup failed',
        { cause: error },
      )
    }
    throw error
  }
  const nativeResult = await nativeMemory.stopSampling()

  return {
    status: 'measured',
    ...nativeResult,
    increaseBytes: Math.max(
      0,
      nativeResult.peakBytes - nativeResult.baselineBytes,
    ),
  }
}

export async function measureProcessCpu(
  run: () => Promise<unknown>,
): Promise<number | null> {
  if (nativeMemory == null) return null

  const before = await nativeMemory.getProcessCpuMs()
  await run()
  return (await nativeMemory.getProcessCpuMs()) - before
}

export async function getDeviceIdentifier(): Promise<string | undefined> {
  try {
    return await nativeMemory?.getDeviceIdentifier()
  } catch {
    return undefined
  }
}
