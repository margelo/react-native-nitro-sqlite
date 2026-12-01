import { useState } from 'react'
import { Text, View } from 'nitro-ui-renderer'
import {
  beginWorkflow,
  createScreenStore,
  finishWorkflow,
  useActiveWorkflow,
  useScreenStore,
} from '../activeWorkflows'
import { benchmarkCases } from '../../generated/benchmarks/cases'
import {
  runBenchmarkCases,
  type BenchmarkReport,
  type BenchmarkResult,
  type BenchmarkSample,
} from '../../generated/benchmarks/runCases'
import { shareText } from '../platform'
import { benchmarkRuntime } from '../benchmarkRuntime'
import { Body, Button, Mono, Page, TextField } from '../ui'

interface BenchmarkState {
  buildLabel: string
  selectedIds: ReadonlySet<string>
  results: BenchmarkResult[]
  report?: BenchmarkReport
  status: string
  error?: string
  isRunning: boolean
}
const benchmarkState = createScreenStore<BenchmarkState>({
  buildLabel: '',
  selectedIds: new Set(benchmarkCases.map((item) => item.id)),
  results: [],
  status: 'Ready',
  isRunning: false,
})

async function startBenchmarks() {
  const settings = benchmarkState.getSnapshot()
  if (settings.selectedIds.size === 0 || !beginWorkflow('benchmarks')) return
  const buildLabel = settings.buildLabel.trim()
  benchmarkState.update((current) => ({
    ...current,
    buildLabel,
    isRunning: true,
    results: [],
    report: undefined,
    error: undefined,
    status: 'Reading SQLite settings',
  }))
  try {
    const report = await runBenchmarkCases(
      benchmarkCases.filter((item) => settings.selectedIds.has(item.id)),
      buildLabel,
      (label, result) =>
        benchmarkState.update((current) =>
          result == null
            ? { ...current, status: `Running ${label}` }
            : { ...current, results: [...current.results, result] },
        ),
      benchmarkRuntime,
    )
    benchmarkState.update((current) => ({
      ...current,
      report,
      status: report.results.some((result) => result.status === 'failed')
        ? 'Finished with failures'
        : 'Finished',
    }))
  } catch (failure) {
    benchmarkState.update((current) => ({
      ...current,
      error: failure instanceof Error ? failure.message : String(failure),
      status: 'Could not run benchmarks',
    }))
  } finally {
    benchmarkState.update((current) => ({ ...current, isRunning: false }))
    finishWorkflow('benchmarks')
  }
}

async function shareReport() {
  const { report } = benchmarkState.getSnapshot()
  if (report == null) return
  try {
    await shareText(JSON.stringify(report, null, 2))
  } catch (failure) {
    benchmarkState.update((current) => ({
      ...current,
      error: failure instanceof Error ? failure.message : String(failure),
    }))
  }
}

export function BenchmarkScreen() {
  const [isSelectionVisible, setIsSelectionVisible] = useState(false)
  const [isReportVisible, setIsReportVisible] = useState(false)
  const { buildLabel, selectedIds, results, report, status, error, isRunning } =
    useScreenStore(benchmarkState)
  const active = useActiveWorkflow()
  const setBuildLabel = (value: string) =>
    benchmarkState.update((current) =>
      current.isRunning ? current : { ...current, buildLabel: value },
    )
  const setSelectedIds = (
    update:
      | ReadonlySet<string>
      | ((previous: ReadonlySet<string>) => ReadonlySet<string>),
  ) =>
    benchmarkState.update((current) =>
      current.isRunning
        ? current
        : {
            ...current,
            selectedIds:
              typeof update === 'function'
                ? update(current.selectedIds)
                : update,
          },
    )

  return (
    <Page>
      <Text
        fontSize={22}
        fontWeight="bold"
        color="#111"
      >
        NitroSQLite benchmarks
      </Text>
      <Body>
        One warmup precedes each case. Timed work excludes database setup and
        result checks. Run a Release build on a physical device for comparisons.
      </Body>
      <TextField
        value={buildLabel}
        onChangeText={setBuildLabel}
        editable={!isRunning}
        placeholder="Build or commit label (optional)"
      />
      <View layout={{ flexDirection: 'row', gap: 12 }}>
        <Button
          title={
            selectedIds.size === benchmarkCases.length
              ? 'Run suite'
              : 'Run selected cases'
          }
          onPress={() => {
            void startBenchmarks()
          }}
          disabled={active !== undefined || selectedIds.size === 0}
        />
        <Button
          title="Share results"
          onPress={() => {
            void shareReport()
          }}
          disabled={isRunning || report == null}
        />
      </View>
      <Text
        fontSize={14}
        color="#333"
      >
        {active === 'tests'
          ? 'Unit tests are still running. Benchmarks can start when they finish.'
          : status}
      </Text>
      {error != null && <Mono>{error}</Mono>}
      {results.map((result) => (
        <BenchmarkResultCard
          key={result.id}
          result={result}
        />
      ))}
      {report != null && (
        <View
          layout={{ borderWidth: 1, padding: 12, gap: 4 }}
          style={{ borderColor: '#ddd', cornerRadius: 6 }}
        >
          <Mono>
            {report.environment.platform} {report.environment.osVersion} ·{' '}
            {report.environment.deviceModel} · SQLite{' '}
            {report.environment.sqliteVersion} ·{' '}
            {report.environment.developmentBuild ? 'Development' : 'Release'}
          </Mono>
          <Button
            title={isReportVisible ? 'Hide report JSON' : 'View report JSON'}
            variant="link"
            onPress={() => setIsReportVisible(!isReportVisible)}
          />
          {isReportVisible && <Mono>{JSON.stringify(report, null, 2)}</Mono>}
        </View>
      )}
      <Button
        title={
          isSelectionVisible
            ? 'Hide case selection'
            : `Choose cases (${selectedIds.size} of ${benchmarkCases.length})`
        }
        variant="link"
        onPress={() => setIsSelectionVisible(!isSelectionVisible)}
      />
      {isSelectionVisible && (
        <View
          layout={{ borderWidth: 1, padding: 12, gap: 4 }}
          style={{ borderColor: '#ddd', cornerRadius: 6 }}
        >
          <Body>
            {selectedIds.size} of {benchmarkCases.length} cases selected
          </Body>
          <Button
            title="Select all cases"
            disabled={isRunning}
            variant="secondary"
            onPress={() =>
              setSelectedIds(new Set(benchmarkCases.map((item) => item.id)))
            }
          />
          <Button
            title="Clear selection"
            disabled={isRunning}
            variant="secondary"
            onPress={() => setSelectedIds(new Set())}
          />
          {benchmarkCases.map((item) => (
            <Button
              key={item.id}
              title={`${selectedIds.has(item.id) ? 'Selected' : 'Include'}: ${item.label}`}
              disabled={isRunning}
              variant="secondary"
              onPress={() =>
                setSelectedIds((current) => {
                  const next = new Set(current)
                  if (next.has(item.id)) next.delete(item.id)
                  else next.add(item.id)
                  return next
                })
              }
            />
          ))}
        </View>
      )}
    </Page>
  )
}

function BenchmarkResultCard({ result }: { result: BenchmarkResult }) {
  if (result.status === 'failed') {
    return (
      <View
        layout={{ borderWidth: 1, padding: 12, gap: 4 }}
        style={{ borderColor: '#ddd', cornerRadius: 6 }}
      >
        <Text
          fontSize={14}
          fontWeight="bold"
          color="#111"
        >
          {result.label}
        </Text>
        <Text
          fontSize={14}
          color="#b00020"
        >{`Failed: ${result.error}`}</Text>
      </View>
    )
  }
  const extraMetrics = Object.keys(result.samples[0]?.metrics ?? {})
  return (
    <View
      layout={{ borderWidth: 1, padding: 12, gap: 4 }}
      style={{ borderColor: '#ddd', cornerRadius: 6 }}
    >
      <Text
        fontSize={14}
        fontWeight="bold"
        color="#111"
      >
        {result.label}
      </Text>
      <Body>
        Median {result.medianMs.toFixed(1)} ms · range {result.minMs.toFixed(1)}{' '}
        to {result.maxMs.toFixed(1)} ms
      </Body>
      <Mono>
        Samples:{' '}
        {result.samples.map((sample) => sample.elapsedMs.toFixed(1)).join(', ')}{' '}
        ms
      </Mono>
      <Mono>
        JS timer delay (separate run):{' '}
        {result.jsTimerDelayMs == null
          ? 'not sampled'
          : `${result.jsTimerDelayMs.toFixed(1)} ms`}
      </Mono>
      <Mono>
        {result.memory.status === 'measured'
          ? `Sampled process peak: +${(result.memory.increaseBytes / 1048576).toFixed(1)} MiB (${result.memory.metric}, ${result.memory.intervalMs} ms interval; separate run)`
          : `Process memory: ${result.memory.reason}`}
      </Mono>
      {extraMetrics.map((key) => (
        <Mono key={key}>
          {key}: {medianMetric(result.samples, key).toFixed(1)} ms median
        </Mono>
      ))}
    </View>
  )
}

function medianMetric(samples: BenchmarkSample[], key: string): number {
  const values = samples
    .map((sample) => sample.metrics?.[key])
    .filter((value): value is number => value != null)
    .sort((a, b) => a - b)
  return values[Math.floor(values.length / 2)] ?? 0
}
