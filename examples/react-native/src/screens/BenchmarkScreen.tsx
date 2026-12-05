import React, { useCallback, useEffect, useRef, useState } from 'react'
import type { StaticScreenProps } from '@react-navigation/native'
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  Share,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native'
import { benchmarkCases } from '../../../shared/benchmarks/cases'
import { comparisonCases } from '../../../shared/benchmarks/comparisonCases'
import {
  createBenchmarkSeed,
  type BenchmarkLaunch,
} from '../benchmarks/autorun'
import {
  runBenchmarkCases,
  type BenchmarkReport,
  type BenchmarkResult,
  type BenchmarkSample,
} from '../benchmarks/runner'

type BenchmarkScreenProps = StaticScreenProps<
  { autorun?: BenchmarkLaunch } | undefined
>

export function BenchmarkScreen({ route }: BenchmarkScreenProps) {
  const autorun = route.params?.autorun
  const [buildLabel, setBuildLabel] = useState(autorun?.buildLabel ?? '')
  const [results, setResults] = useState<BenchmarkResult[]>([])
  const [report, setReport] = useState<BenchmarkReport>()
  const [status, setStatus] = useState('Ready')
  const [isRunning, setIsRunning] = useState(false)

  const running = useRef(false)
  const didAutorun = useRef(false)

  const startBenchmarks = useCallback(
    async (launch: BenchmarkLaunch, isAutorun: boolean) => {
      if (running.current) return
      running.current = true
      setResults([])
      setReport(undefined)
      setStatus('Reading SQLite settings')
      setIsRunning(true)

      try {
        const nextReport = await runBenchmarkCases(
          isAutorun ? comparisonCases : benchmarkCases,
          launch,
          (label, result) => {
            if (result == null) {
              setStatus(`Running ${label}`)
              return
            }
            setResults((previous) => [...previous, result])
          },
        )
        logReport(nextReport)
        setReport(nextReport)
        setStatus(
          nextReport.results.some((result) => result.status === 'failed')
            ? 'Finished with failures'
            : 'Finished',
        )
      } catch (error) {
        setStatus(
          `Could not start: ${error instanceof Error ? error.message : String(error)}`,
        )
      } finally {
        running.current = false
        setIsRunning(false)
      }
    },
    [],
  )

  useEffect(() => {
    if (!autorun || didAutorun.current) return
    didAutorun.current = true
    void startBenchmarks(autorun, true)
  }, [autorun, startBenchmarks])

  const runManually = () => {
    void startBenchmarks(
      { buildLabel: buildLabel.trim(), seed: createBenchmarkSeed() },
      false,
    )
  }

  const shareReport = useCallback(async () => {
    if (report == null) return
    await Share.share({ message: JSON.stringify(report, null, 2) })
  }, [report])

  return (
    <ScrollView contentContainerStyle={styles.container}>
      <Text style={styles.title}>NitroSQLite benchmarks</Text>
      <Text style={styles.explanation}>
        One warmup precedes each case. Timed work excludes database setup and
        result checks. Run a Release build on a physical device for comparisons.
      </Text>
      <TextInput
        accessibilityLabel="Build or commit label"
        editable={!isRunning}
        onChangeText={setBuildLabel}
        placeholder="Build or commit label (optional)"
        style={styles.input}
        value={buildLabel}
      />
      <View style={styles.actions}>
        <Pressable
          accessibilityRole="button"
          disabled={isRunning}
          onPress={runManually}
          style={[styles.button, isRunning && styles.disabled]}
        >
          <Text style={styles.buttonText}>Run suite</Text>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          disabled={report == null || isRunning}
          onPress={shareReport}
          style={[
            styles.button,
            (report == null || isRunning) && styles.disabled,
          ]}
        >
          <Text style={styles.buttonText}>Share results</Text>
        </Pressable>
      </View>
      <View style={styles.statusRow}>
        {isRunning && <ActivityIndicator color="#555" />}
        <Text style={styles.status}>{status}</Text>
      </View>
      {results.map((result) => (
        <BenchmarkResultView
          key={result.id}
          result={result}
        />
      ))}
      {report != null && (
        <Text style={styles.note}>
          {report.environment.platform} {report.environment.osVersion} ·{' '}
          {report.environment.deviceModel} · SQLite{' '}
          {report.environment.sqliteVersion} ·{' '}
          {report.environment.developmentBuild ? 'Development' : 'Release'}
        </Text>
      )}
    </ScrollView>
  )
}

function logReport(report: BenchmarkReport) {
  const runId = Date.now()
  // Keep each chunk below the iOS and Android log limits, including Unicode labels.
  const text = JSON.stringify(report).replace(
    /[^\x20-\x7e]/g,
    (character) =>
      `\\u${character.charCodeAt(0).toString(16).padStart(4, '0')}`,
  )
  const chunkSize = 700
  const count = Math.ceil(text.length / chunkSize)
  for (let index = 0; index < count; index++) {
    const start = index * chunkSize
    console.info(
      `NITRO_BENCH_REPORT ${runId} ${index + 1}/${count} ${text.slice(start, start + chunkSize)}`,
    )
  }
  console.info(`NITRO_BENCH_DONE ${runId}`)
}

function BenchmarkResultView({ result }: { result: BenchmarkResult }) {
  if (result.status === 'failed') {
    return (
      <View style={styles.result}>
        <Text style={styles.resultTitle}>{result.label}</Text>
        <Text style={styles.error}>Failed: {result.error}</Text>
      </View>
    )
  }

  const extraMetrics = Object.keys(result.samples[0]?.metrics ?? {})

  return (
    <View style={styles.result}>
      <Text style={styles.resultTitle}>{result.label}</Text>
      <Text>
        Median {result.medianMs.toFixed(1)} ms · range {result.minMs.toFixed(1)}
        –{result.maxMs.toFixed(1)} ms
      </Text>
      <Text style={styles.detail}>
        Samples:{' '}
        {result.samples.map((sample) => sample.elapsedMs.toFixed(1)).join(', ')}
        {' ms'}
      </Text>
      <Text style={styles.detail}>
        JS timer delay (separate run):{' '}
        {result.jsTimerDelayMs == null
          ? 'not sampled'
          : `${result.jsTimerDelayMs.toFixed(1)} ms`}
      </Text>
      <Text style={styles.detail}>
        {result.memory.status === 'measured'
          ? `Sampled process peak: +${(result.memory.increaseBytes / 1048576).toFixed(1)} MiB (${result.memory.metric}, ${result.memory.intervalMs} ms interval; separate run)`
          : `Process memory: ${result.memory.reason}`}
      </Text>
      {extraMetrics.map((key) => (
        <Text
          key={key}
          style={styles.detail}
        >
          {key}: {medianMetric(result.samples, key).toFixed(1)} ms median
        </Text>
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

const styles = StyleSheet.create({
  container: { padding: 20, gap: 12 },
  title: { color: '#111', fontSize: 22, fontWeight: '700' },
  explanation: { color: '#444', lineHeight: 20 },
  input: {
    borderColor: '#aaa',
    borderRadius: 6,
    borderWidth: 1,
    color: '#111',
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  actions: { flexDirection: 'row', gap: 12 },
  button: {
    backgroundColor: '#1769aa',
    borderRadius: 6,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  disabled: { opacity: 0.5 },
  buttonText: { color: '#fff', fontWeight: '600' },
  statusRow: { alignItems: 'center', flexDirection: 'row', gap: 8 },
  status: { color: '#333', flexShrink: 1 },
  result: {
    borderColor: '#ddd',
    borderRadius: 6,
    borderWidth: 1,
    gap: 4,
    padding: 12,
  },
  resultTitle: { color: '#111', fontWeight: '700' },
  detail: { color: '#555', fontSize: 12 },
  error: { color: '#b00020' },
  note: { color: '#555', fontSize: 12 },
})
