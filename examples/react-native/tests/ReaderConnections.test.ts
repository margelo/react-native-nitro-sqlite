import { beforeEach, describe, expect, it, jest } from '@jest/globals'
import { open, type NitroSQLiteConnection } from 'react-native-nitro-sqlite'
import {
  runReaderConnectionBenchmark,
  runReaderConnectionTrace,
} from '../src/benchmarks/readerConnections'
import {
  createReaderWorkload,
  type ReaderWorkload,
} from '../../shared/benchmarks/readerConnectionWorkload'

jest.mock('react-native-nitro-sqlite', () => ({ open: jest.fn() }))
jest.mock('../../shared/benchmarks/readerConnectionWorkload', () => ({
  createReaderWorkload: jest.fn(),
  readerWorkloadNames: ['history-search'],
}))
jest.mock('../src/benchmarks/runner', () => ({
  readEnvironment: async () => ({}),
  readSQLiteSettings: () => ({}),
  sleep: async () => {},
  percentile: (values: number[]) => Math.max(...values),
}))
jest.mock('../src/benchmarks/memory', () => ({
  measureProcessCpu: async (run: () => Promise<void>) => {
    await run()
    return 1
  },
  measureProcessMemory: async (run: () => Promise<void>) => {
    await run()
    return { status: 'measured', peakWalBytes: 1 }
  },
}))

// These tests isolate submission and failure reporting; the Harness spec uses real handles.
const writer = { close: jest.fn() } as unknown as NitroSQLiteConnection
const reader = { close: jest.fn() } as unknown as NitroSQLiteConnection
const otherReader = { close: jest.fn() } as unknown as NitroSQLiteConnection

function workload(): ReaderWorkload {
  return {
    kind: 'history-search',
    databaseName: 'reader-routing-test',
    writer,
    walPath: 'reader-routing-test-wal',
    bursts: Array.from({ length: 5 }, () =>
      Array.from({ length: 4 }, () => async () => []),
    ),
    write: async () => {},
    reset: jest.fn(),
    verify: jest.fn(),
    dispose: jest.fn(),
  }
}

describe('reader connection comparison', () => {
  beforeEach(() => {
    jest.clearAllMocks()
    jest.mocked(open).mockReturnValue(reader)
  })

  it('spreads the first query of successive bursts across both readers', async () => {
    const fixture = workload()
    const targets: NitroSQLiteConnection[] = []
    fixture.bursts = fixture.bursts.map((burst) => [
      async (db) => {
        targets.push(db)
        return []
      },
      ...burst.slice(1),
    ])
    await runReaderConnectionTrace(fixture, [reader, otherReader])
    expect(targets).toEqual([reader, otherReader, reader, otherReader, reader])
  })

  it('submits reads before earlier results return to JavaScript', async () => {
    const fixture = workload()
    let release = () => {}
    const pending = new Promise<unknown[]>((resolve) => {
      release = () => resolve([])
    })
    const first = jest.fn(() => pending)
    const second = jest.fn(async () => [])
    fixture.bursts = [[first, second]]
    const trace = runReaderConnectionTrace(fixture, [])
    try {
      await Promise.resolve()
      await Promise.resolve()
      expect(first).toHaveBeenCalledTimes(1)
      expect(second).toHaveBeenCalledTimes(1)
    } finally {
      release()
      await trace
    }
  })

  it('retains finished samples when a later reset and disposal fail', async () => {
    const fixture = workload()
    let resets = 0
    fixture.reset = () => {
      if (++resets === 4) throw new Error('checkpoint busy')
    }
    fixture.dispose = () => {
      throw new Error('dispose failed')
    }
    jest.mocked(createReaderWorkload).mockResolvedValue(fixture)
    const report = await runReaderConnectionBenchmark('test', () => {})
    expect(report.status).toBe('failed')
    expect(report.workloads[0]?.blocks[0]).toHaveLength(1)
    if (report.status !== 'failed') throw new Error('Expected partial report')
    expect(report.error).toContain('checkpoint busy')
    expect(report.error).toContain('dispose failed')
    expect(reader.close).toHaveBeenCalledTimes(1)
  })
})
