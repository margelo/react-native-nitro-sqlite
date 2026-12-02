import { Platform } from 'nitro-ui-core'
import { ExampleTools } from 'app-exampletools'
import type { MemoryMeasurement } from '../generated/benchmarks/memoryTypes'

const tools = new ExampleTools()

/** Native platform details included in reports. */
export const platform = {
  OS: Platform.OS,
  version: tools.osVersion,
  model: tools.deviceModel,
}
export const isIOS = Platform.OS === 'ios'
export const copyText = (text: string): Promise<void> => tools.copyText(text)
export const shareText = (text: string): Promise<void> => tools.shareText(text)
export const bundledSQLPath = (): string | undefined =>
  tools.getBundledSQLPath()

/** Measure process memory over the same interval as the React Native benchmark. */
export async function measureProcessMemory(
  run: () => unknown | Promise<unknown>,
): Promise<MemoryMeasurement> {
  await tools.startMemorySampling()
  let sample: Awaited<ReturnType<ExampleTools['stopMemorySampling']>>
  try {
    await run()
  } finally {
    sample = await tools.stopMemorySampling()
  }
  return {
    status: 'measured',
    ...sample,
    increaseBytes: Math.max(0, sample.peakBytes - sample.baselineBytes),
  }
}
