import '@/initGlobals'
import {
  afterAll,
  beforeAll,
  describe,
  expect,
  test,
} from 'react-native-harness'
import { Platform } from 'react-native'
import {
  createReaderWorkload,
  type ReaderWorkload,
} from '../../../shared/benchmarks/readerConnectionWorkload'
import { measureReaderConnectionSample } from '@/benchmarks/readerConnections'

describe('reader connection benchmark', () => {
  let workload: ReaderWorkload | undefined
  beforeAll(async () => {
    workload = await createReaderWorkload('history-search')
  })
  afterAll(() => workload?.dispose())

  for (const readerCount of [0, 1, 2] as const) {
    test(`replays ${readerCount} readers and verifies the native sampler bridge`, async () => {
      if (!workload) throw new Error('Reader workload setup failed')
      const sample = await measureReaderConnectionSample(workload, readerCount)
      expect(sample.reads.length).toBe(20)
      expect(
        sample.reads
          .filter((_, index) => index % 4 === 0)
          .map((read) => read.connectionIndex),
      ).toEqual(
        readerCount === 2 ? [1, 2, 1, 2, 1] : Array(5).fill(readerCount),
      )
      if (Platform.OS === 'ios' || Platform.OS === 'android') {
        expect(sample.processCpuMs !== null && sample.processCpuMs >= 0).toBe(
          true,
        )
        expect(sample.memory.status).toBe('measured')
        if (sample.memory.status === 'measured') {
          expect((sample.memory.peakWalBytes ?? 0) > 0).toBe(true)
        }
      }
    })
  }
})
