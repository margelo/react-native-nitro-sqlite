import { useEffect } from 'react'
import { Text, View } from 'nitro-ui-renderer'
import {
  beginWorkflow,
  createScreenStore,
  finishWorkflow,
  useActiveWorkflow,
  useScreenStore,
} from '../activeWorkflows'
import {
  runTests,
  type MochaTestResult,
} from '../../generated/tests/MochaSetup'
import { getVisibleTestResults } from '../../generated/tests/TestResultTree'
import {
  registerDrizzleUnitTests,
  registerSqliteVecUnitTests,
  registerTypeORMUnitTests,
  registerKyselyUnitTests,
  registerMikroORMUnitTests,
  registerUnitTestsForEnvironment,
} from '../../generated/tests/unit/register'
import { bundledSQLPath, platform } from '../platform'
import { Button, Page } from '../ui'
import { useTapGesture } from '../useTapGesture'

type TestRun =
  | { kind: 'idle' }
  | { kind: 'running' }
  | { kind: 'complete' }
  | { kind: 'failed'; error: string }

const testState = createScreenStore<{
  results: MochaTestResult[]
  expanded: ReadonlyMap<string, boolean>
  run: TestRun
}>({ results: [], expanded: new Map(), run: { kind: 'idle' } })

async function startTests() {
  if (!beginWorkflow('tests')) return
  testState.update(() => ({
    results: [],
    expanded: new Map(),
    run: { kind: 'running' },
  }))
  try {
    const loadFileFixturePath = bundledSQLPath()
    await runTests(
      (result) =>
        testState.update((current) => ({
          ...current,
          results: [...current.results, result],
        })),
      () =>
        registerUnitTestsForEnvironment({
          platform: platform.OS,
          loadFileFixturePath,
        }),
      registerTypeORMUnitTests,
      registerKyselyUnitTests,
      registerMikroORMUnitTests,
      registerSqliteVecUnitTests,
      registerDrizzleUnitTests,
    )
    testState.update((current) => ({ ...current, run: { kind: 'complete' } }))
  } catch (error) {
    testState.update((current) => ({
      ...current,
      run: {
        kind: 'failed',
        error: error instanceof Error ? error.message : String(error),
      },
    }))
  } finally {
    finishWorkflow('tests')
  }
}

export function UnitTestScreen() {
  const { results, expanded, run } = useScreenStore(testState)
  const active = useActiveWorkflow()
  useEffect(() => {
    if (run.kind === 'idle' && active === undefined) void startTests()
  }, [run.kind, active])

  const visibleResults = getVisibleTestResults(results, expanded)
  const passed = results.filter(
    (result) => result.type === 'test' && result.status === 'passed',
  ).length
  const failed = results.filter(
    (result) => result.type === 'test' && result.status === 'failed',
  ).length

  return (
    <Page
      padding={16}
      gap={0}
    >
      <View layout={{ marginBottom: 16 }}>
        <Text
          fontSize={16}
          fontWeight="semibold"
          color={run.kind === 'failed' ? '#b42318' : '#111'}
          layout={{ marginBottom: 4 }}
        >
          {run.kind === 'failed'
            ? `Could not run tests: ${run.error}`
            : run.kind === 'complete'
              ? 'Tests complete'
              : run.kind === 'idle'
                ? 'Waiting for the current benchmark run to finish'
                : 'Running tests…'}
        </Text>
        <ResultCounts
          passed={passed}
          failed={failed}
        />
      </View>
      {visibleResults.map((item) => {
        const { depth } = item
        if ('expanded' in item) {
          const { result } = item
          return (
            <SuiteRow
              key={result.id}
              title={result.title}
              depth={depth}
              expanded={item.expanded}
              passed={item.passed}
              failed={item.failed}
              onPress={() =>
                testState.update((current) => {
                  const next = new Map(current.expanded)
                  next.set(result.id, !item.expanded)
                  return { ...current, expanded: next }
                })
              }
            />
          )
        }
        const { result } = item
        return (
          <View
            key={result.id}
            layout={{
              marginLeft: depth * 16,
              paddingHorizontal: 12,
              paddingVertical: 7,
            }}
          >
            <View layout={{ flexDirection: 'row', alignItems: 'center' }}>
              <View
                layout={{
                  width: 20,
                  height: 20,
                  marginRight: 8,
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
                style={{
                  background:
                    result.status === 'passed' ? '#15803d' : '#b42318',
                  cornerRadius: 10,
                }}
              >
                <Text
                  fontSize={13}
                  fontWeight="bold"
                  color="#fff"
                >
                  {result.status === 'passed' ? '✓' : '✕'}
                </Text>
              </View>
              <Text
                fontSize={14}
                color="#111"
                layout={{ flex: 1 }}
              >
                {result.title}
              </Text>
            </View>
            {result.status === 'failed' && (
              <Text
                fontSize={12}
                color="#b42318"
                layout={{ marginLeft: 28, marginTop: 3 }}
              >
                {result.errorMsg}
              </Text>
            )}
          </View>
        )
      })}
      <View layout={{ marginTop: 16 }}>
        <Button
          title="Run tests again"
          onPress={() => {
            void startTests()
          }}
          disabled={active !== undefined}
        />
      </View>
    </Page>
  )
}

function ResultCounts({ passed, failed }: { passed: number; failed: number }) {
  return (
    <View layout={{ flexDirection: 'row' }}>
      <Text
        fontSize={12}
        color={passed > 0 ? '#15803d' : '#666'}
        fontWeight={passed > 0 ? 'semibold' : 'regular'}
      >{`${passed} passed`}</Text>
      <Text
        fontSize={12}
        color="#666"
      >
        {' '}
        ·{' '}
      </Text>
      <Text
        fontSize={12}
        color={failed > 0 ? '#b42318' : '#666'}
        fontWeight={failed > 0 ? 'semibold' : 'regular'}
      >{`${failed} failed`}</Text>
    </View>
  )
}

function SuiteRow({
  title,
  depth,
  expanded,
  passed,
  failed,
  onPress,
}: {
  title: string
  depth: number
  expanded: boolean
  passed: number
  failed: number
  onPress: () => void
}) {
  const gestures = useTapGesture(onPress)
  return (
    <View layout={{ marginLeft: depth * 16, marginTop: depth === 0 ? 8 : 0 }}>
      <View
        gestureRecognizers={gestures}
        layout={{ paddingHorizontal: 12, paddingVertical: 10 }}
        style={{
          background: depth === 0 ? '#f1f3f5' : '#fff',
          cornerRadius: depth === 0 ? 8 : 0,
        }}
      >
        <Text
          fontSize={depth === 0 ? 15 : 14}
          fontWeight={depth === 0 ? 'bold' : 'semibold'}
          color="#111"
          layout={{ marginBottom: 3 }}
        >
          {expanded ? '▾' : '▸'} {title}
        </Text>
        <ResultCounts
          passed={passed}
          failed={failed}
        />
      </View>
      <View
        layout={{ height: 0.5 }}
        style={{ background: '#ddd' }}
      />
    </View>
  )
}
