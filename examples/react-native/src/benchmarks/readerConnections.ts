import { open, type NitroSQLiteConnection } from 'react-native-nitro-sqlite'
import { assertBenchmark } from '../../../shared/benchmarks/database'
import { describeBenchmarkError } from '../../../shared/benchmarks/errors'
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
  connectionIndex: number
  roundTripMs: number
}

/** Completed samples remain exportable if a later replay fails. */
export type ReaderConnectionReport = {
  createdAt: string
  environment: BenchmarkReport['environment']
  burstIntervalMs: number
  workloads: {
    name: ReaderWorkloadName
    sqliteSettings: SQLiteSettings
    blocks: ConnectionSample[][]
  }[]
} & ({ status: 'complete' } | { status: 'failed'; error: string })

/** Run both reader workloads, retaining completed samples and error details on failure. */
export async function runReaderConnectionBenchmark(
  buildLabel: string,
  onProgress: (workload: ReaderWorkloadName, completedBlocks: number) => void,
): Promise<ReaderConnectionReport> {
  const environment = await readEnvironment(buildLabel)
  const workloads: ReaderConnectionReport['workloads'] = []

  const report = {
    createdAt: new Date().toISOString(),
    environment,
    burstIntervalMs: BURST_INTERVAL_MS,
    workloads,
  }
  try {
    for (const name of readerWorkloadNames) {
      onProgress(name, 0)
      const workload = await createReaderWorkload(name)
      const errors: unknown[] = []
      try {
        const sqliteSettings = readSQLiteSettings(workload.writer)
        const blocks: ConnectionSample[][] = []
        workloads.push({ name, sqliteSettings, blocks })
        for (const order of [...BLOCK_ORDERS, ...BLOCK_ORDERS]) {
          const samples: ConnectionSample[] = []
          blocks.push(samples)
          for (const readerCount of order) {
            await sleep(BETWEEN_SAMPLES_MS)
            samples.push(
              await measureReaderConnectionSample(workload, readerCount),
            )
          }
          onProgress(name, blocks.length)
          await sleep(BETWEEN_BLOCKS_MS)
        }
      } catch (error) {
        errors.push(error)
      } finally {
        try {
          workload.dispose()
        } catch (error) {
          errors.push(error)
        }
      }
      if (errors.length > 0) {
        throw new AggregateError(errors, 'Reader workload ' + name + ' failed')
      }
    }
    return { ...report, status: 'complete' }
  } catch (error) {
    return { ...report, status: 'failed', error: describeBenchmarkError(error) }
  }
}

/** Replay one warmed sample, checking snapshots, CPU and the native memory bridge.
 * Readers close on success or failure. Failed cleanup preserves the original error.
 */
export async function measureReaderConnectionSample(
  workload: ReaderWorkload,
  readerCount: ReaderCount,
): Promise<ConnectionSample> {
  const readers: NitroSQLiteConnection[] = []
  const errors: unknown[] = []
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

    const run = () => runReaderConnectionTrace(workload, readers)
    const prepare = async () => {
      workload.reset()
      // Reset/checkpoint can invalidate each reader's page cache.
      for (const db of readers.length === 0 ? [workload.writer] : readers) {
        for (const query of workload.bursts.flat()) await query(db)
      }
    }
    await prepare()
    const latency = await run()
    workload.verify(latency.rows)

    let resourceRows: unknown[][] = []
    const runForResources = async () => {
      resourceRows = (await run()).rows
    }
    await prepare()
    const processCpuMs = await measureProcessCpu(runForResources)
    if (processCpuMs !== null) workload.verify(resourceRows)

    await prepare()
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
        latency.reads.map((read) => read.roundTripMs),
        0.95,
      ),
      processCpuMs,
      memory,
    }
  } catch (error) {
    errors.push(error)
    throw error
  } finally {
    for (const reader of readers) {
      try {
        reader.close()
      } catch (error) {
        errors.push(error)
      }
    }
    if (errors.length > 0)
      throw new AggregateError(errors, 'Reader sample failed', {
        cause: errors[0],
      })
  }
}

/** Submit directly to managed connections, rotating the first reader per burst.
 * The library's transaction queue gates writes; reads need no extra JS lane queue.
 * Connection index zero identifies the writer, and independent readers start at one.
 */
export async function runReaderConnectionTrace(
  workload: ReaderWorkload,
  readers: NitroSQLiteConnection[],
) {
  const started = performance.now()
  const earlyWrite =
    workload.kind === 'inbox-and-pages'
      ? measureOperation(started, 0, workload.write)
      : undefined
  const bursts = workload.bursts.map(async (burst, index) => {
    if (index > 0) await sleep(index * BURST_INTERVAL_MS)
    return Promise.allSettled(
      burst.map((query, position) => {
        const readerIndex =
          readers.length === 0 ? -1 : (index + position) % readers.length
        const reader = readers[readerIndex]
        return measureOperation(
          started,
          reader === undefined ? 0 : readerIndex + 1,
          () => query(reader ?? workload.writer),
        )
      }),
    )
  })
  const [[writeResult], readResults] = await Promise.all([
    Promise.allSettled([
      earlyWrite ?? measureOperation(started, 0, workload.write),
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

async function measureOperation<T>(
  started: number,
  connectionIndex: number,
  run: () => Promise<T>,
) {
  const submitted = performance.now()
  const value = await run()
  return {
    timing: {
      connectionIndex,
      submittedOffsetMs: submitted - started,
      roundTripMs: performance.now() - submitted,
    },
    value,
  }
}

function unwrap<T>(result: PromiseSettledResult<T>): T {
  if (result.status === 'rejected') throw result.reason
  return result.value
}
