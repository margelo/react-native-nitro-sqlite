import { open, type NitroSQLiteConnection } from 'react-native-nitro-sqlite'
import { assertBenchmark } from '../../../shared/benchmarks/database'
import {
  measureProcessCpu,
  measureProcessMemory,
  type MemoryMeasurement,
} from './memory'
import {
  createReaderWorkload,
  readerWorkloadNames,
  type ReaderWorkload,
  type ReaderWorkloadName,
} from '../../../shared/benchmarks/readerConnectionWorkload'
import {
  percentile,
  readEnvironment,
  readSQLiteSettings,
  sleep,
  type BenchmarkReport,
  type SQLiteSettings,
} from './runner'

const BLOCK_ORDERS = [
  [0, 1, 2, 2, 1, 0],
  [1, 2, 0, 0, 2, 1],
  [2, 0, 1, 1, 0, 2],
] as const
const BURST_INTERVAL_MS = 25
const BETWEEN_SAMPLES_MS = 200
const BETWEEN_BLOCKS_MS = 2000

type ReaderCount = (typeof BLOCK_ORDERS)[number][number]

interface ConnectionSample {
  readerCount: ReaderCount
  elapsedMs: number
  reads: OperationTiming[]
  write: OperationTiming
  readLatencyP95Ms: number
  processCpuMs: number | null
  memory: MemoryMeasurement
}

interface OperationTiming {
  submittedOffsetMs: number
  queueWaitMs: number
  roundTripMs: number
}

interface Lane {
  db: NitroSQLiteConnection
  tail: Promise<void>
}

export interface ReaderConnectionReport {
  createdAt: string
  environment: BenchmarkReport['environment']
  burstIntervalMs: number
  workloads: {
    name: ReaderWorkloadName
    sqliteSettings: SQLiteSettings
    blocks: ConnectionSample[][]
  }[]
}

export async function runReaderConnectionBenchmark(
  buildLabel: string,
  onProgress: (workload: ReaderWorkloadName, completedBlocks: number) => void,
): Promise<ReaderConnectionReport> {
  const environment = await readEnvironment(buildLabel)
  const workloads: ReaderConnectionReport['workloads'] = []

  for (const name of readerWorkloadNames) {
    onProgress(name, 0)
    const workload = await createReaderWorkload(name)
    try {
      const sqliteSettings = readSQLiteSettings(workload.writer)
      const blocks: ConnectionSample[][] = []
      for (const order of [...BLOCK_ORDERS, ...BLOCK_ORDERS]) {
        const samples: ConnectionSample[] = []
        for (const readerCount of order) {
          await sleep(BETWEEN_SAMPLES_MS)
          samples.push(await measureSample(workload, readerCount))
        }
        blocks.push(samples)
        onProgress(name, blocks.length)
        await sleep(BETWEEN_BLOCKS_MS)
      }
      workloads.push({ name, sqliteSettings, blocks })
    } finally {
      workload.dispose()
    }
  }

  return {
    createdAt: new Date().toISOString(),
    environment,
    burstIntervalMs: BURST_INTERVAL_MS,
    workloads,
  }
}

async function measureSample(
  workload: ReaderWorkload,
  readerCount: ReaderCount,
): Promise<ConnectionSample> {
  const readers: NitroSQLiteConnection[] = []
  try {
    for (let index = 0; index < readerCount; index++) {
      readers.push(
        open({
          name: workload.databaseName,
          connection: 'independent',
          readOnly: true,
        }),
      )
    }

    const run = () => runTrace(workload, readers)
    workload.reset()
    workload.verify((await run()).rows)

    workload.reset()
    const latency = await run()
    workload.verify(latency.rows)

    let resourceRows: unknown[][] = []
    const runForResources = async () => {
      resourceRows = (await run()).rows
    }
    workload.reset()
    const processCpuMs = await measureProcessCpu(runForResources)
    if (processCpuMs !== null) workload.verify(resourceRows)

    workload.reset()
    const memory = await measureProcessMemory(runForResources, workload.walPath)
    if (memory.status === 'measured') {
      workload.verify(resourceRows)
      assertBenchmark(
        (memory.peakWalBytes ?? 0) > 0,
        'No writes sampled in the benchmark WAL',
      )
    }

    return {
      readerCount,
      elapsedMs: latency.elapsedMs,
      reads: latency.reads,
      write: latency.write,
      readLatencyP95Ms: percentile(
        latency.reads.map((read) => read.queueWaitMs + read.roundTripMs),
        0.95,
      ),
      processCpuMs,
      memory,
    }
  } finally {
    const errors: unknown[] = []
    for (const reader of readers) {
      try {
        reader.close()
      } catch (error) {
        errors.push(error)
      }
    }
    if (errors.length > 0)
      throw new AggregateError(errors, 'Could not close benchmark readers')
  }
}

async function runTrace(
  workload: ReaderWorkload,
  readers: NitroSQLiteConnection[],
) {
  const writer = { db: workload.writer, tail: Promise.resolve() }
  const readLanes = readers.map((db) => ({ db, tail: Promise.resolve() }))
  const started = performance.now()
  const startsWithSync = workload.kind === 'inbox-and-pages'
  const earlyWrite = startsWithSync
    ? enqueue(writer, started, workload.write)
    : undefined
  const bursts = workload.bursts.map(async (burst, index) => {
    if (index > 0) await sleep(index * BURST_INTERVAL_MS)
    return Promise.allSettled(
      burst.map((query, position) => {
        const readIndex = index * burst.length + position
        const lane =
          readLanes.length === 0
            ? writer
            : (readLanes[readIndex % readLanes.length] ?? writer)
        return enqueue(lane, started, () => query(lane.db))
      }),
    )
  })
  const [[writeResult], readResults] = await Promise.all([
    Promise.allSettled([
      earlyWrite ?? enqueue(writer, started, workload.write),
    ]),
    Promise.all(bursts),
  ])
  const elapsedMs = performance.now() - started
  const reads = readResults.flat().map(unwrap)
  return {
    elapsedMs,
    write: unwrap(writeResult).timing,
    reads: reads.map((read) => read.timing),
    rows: reads.map((read) => read.value),
  }
}

function enqueue<T>(lane: Lane, started: number, run: () => Promise<T>) {
  const queued = performance.now()
  const result = lane.tail.then(async () => {
    const dispatched = performance.now()
    const value = await run()
    const timing: OperationTiming = {
      submittedOffsetMs: queued - started,
      queueWaitMs: dispatched - queued,
      roundTripMs: performance.now() - dispatched,
    }
    return { timing, value }
  })
  lane.tail = result.then(
    () => undefined,
    () => undefined,
  )
  return result
}

function unwrap<T>(result: PromiseSettledResult<T>): T {
  if (result.status === 'rejected') throw result.reason
  return result.value
}
