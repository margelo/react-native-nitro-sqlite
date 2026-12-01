import React, { useEffect, useRef, useState } from 'react'
import { open, type Connection } from 'nitro-sqlite'
import {
  CONSOLE_DATABASE_NAME,
  SAMPLE_QUERIES,
  initializeDatabase,
  formatQueryResult,
  type QueryHistoryEntry,
} from '../../generated/sqlConsole'
import { copyText } from '../platform'
import { Text, View } from 'nitro-ui-renderer'
import { Button, Page, Status, TextField } from '../ui'
import { useTapGesture } from '../useTapGesture'

/** Runs SQL against the same disposable sample data as the React Native console. */
export function SqlConsoleScreen() {
  const database = useRef<Connection | null>(null)
  const [query, setQuery] = useState('')
  const [history, setHistory] = useState<QueryHistoryEntry[]>([])
  const [isReady, setIsReady] = useState(false)
  const [isRunning, setIsRunning] = useState(false)
  const [setupError, setSetupError] = useState<string | null>(null)
  const [databasePath, setDatabasePath] = useState('')

  useEffect(() => {
    try {
      const connection = open({ name: CONSOLE_DATABASE_NAME })
      database.current = connection
      initializeDatabase(connection)
      setDatabasePath(
        connection
          .execute<{ file: string }>('PRAGMA database_list')
          .rows.item(0)?.file ?? '',
      )
      setIsReady(true)
    } catch (error) {
      setSetupError(getErrorMessage(error))
    }

    return () => {
      const connection = database.current
      database.current = null
      if (connection != null) {
        connection.close()
        connection.delete()
      }
    }
  }, [])

  function runQuery() {
    const connection = database.current
    const trimmedQuery = query.trim()
    if (
      connection == null ||
      !isReady ||
      trimmedQuery.length === 0 ||
      isRunning
    )
      return
    setIsRunning(true)
    const start = Date.now()
    try {
      const result = connection.execute(trimmedQuery)
      const entry: QueryHistoryEntry = {
        query: trimmedQuery,
        result,
        durationMs: Date.now() - start,
      }
      setHistory((previous) => [entry, ...previous])
    } catch (error) {
      const entry: QueryHistoryEntry = {
        query: trimmedQuery,
        error: getErrorMessage(error),
        durationMs: Date.now() - start,
      }
      setHistory((previous) => [entry, ...previous])
    } finally {
      setIsRunning(false)
    }
  }

  function resetDatabase() {
    const connection = database.current
    if (connection == null || !isReady || isRunning) return
    try {
      initializeDatabase(connection)
      setHistory([])
      setSetupError(null)
    } catch (error) {
      setSetupError(getErrorMessage(error))
    }
  }

  return (
    <Page>
      <View>
        <Text
          fontSize={24}
          fontWeight="bold"
          color="black"
          layout={{ marginBottom: 8 }}
        >
          SQL Console
        </Text>
        <Text
          fontSize={14}
          color="#666666"
          layout={{ marginBottom: 20 }}
        >
          Database seeded with `users` (4 rows) and `products` (5 rows).
        </Text>
        {setupError != null && (
          <Status
            kind="error"
            message={setupError}
          />
        )}
        {!isReady && setupError == null && (
          <Status message="Preparing database…" />
        )}
        <SectionLabel title="SAMPLE QUERIES" />
        <View layout={{ gap: 8, marginBottom: 20 }}>
          {SAMPLE_QUERIES.map((sample) => (
            <ConsoleTap
              key={sample}
              onPress={() => setQuery(sample)}
            >
              <View
                layout={{ padding: 10 }}
                style={{ background: '#f3f4f6', cornerRadius: 8 }}
              >
                <Text
                  fontSize={12}
                  color="#111111"
                >
                  {sample}
                </Text>
              </View>
            </ConsoleTap>
          ))}
        </View>
        <SectionLabel title="QUERY" />
        <View layout={{ marginBottom: 16 }}>
          <TextField
            value={query}
            onChangeText={setQuery}
            placeholder={SAMPLE_QUERIES[0]}
            multiline
            autoFocus
            layout={{ minHeight: 120, padding: 12 }}
            textLayout={{ minHeight: 96 }}
            style={{ borderColor: '#d1d5db' }}
          />
        </View>
        <View layout={{ flexDirection: 'row', gap: 12, marginBottom: 24 }}>
          <View layout={{ flex: 1 }}>
            <Button
              title={isRunning ? 'Running query…' : 'Run query'}
              onPress={runQuery}
              disabled={!isReady || isRunning}
            />
          </View>
          <View layout={{ flex: 1 }}>
            <Button
              title="Reset data"
              onPress={resetDatabase}
              variant="secondary"
              disabled={!isReady || isRunning}
            />
          </View>
        </View>
        {history.length > 0 && <SectionLabel title="RESULTS" />}
        {history.map((entry, index) => (
          <ResultCard
            key={`${entry.query}-${index}`}
            entry={entry}
          />
        ))}
        {databasePath.length > 0 && (
          <Text
            fontSize={12}
            color="#6b7280"
            layout={{ marginTop: 16 }}
          >
            {databasePath}
          </Text>
        )}
      </View>
    </Page>
  )
}

function ResultCard({ entry }: { entry: QueryHistoryEntry }) {
  const [didCopy, setDidCopy] = useState(false)
  const [copyError, setCopyError] = useState<string | null>(null)
  const copyTimeout = useRef<ReturnType<typeof setTimeout> | null>(null)
  const output =
    entry.error ?? (entry.result == null ? '' : formatQueryResult(entry.result))

  useEffect(() => {
    setDidCopy(false)
    return () => {
      if (copyTimeout.current != null) clearTimeout(copyTimeout.current)
    }
  }, [output])

  async function copyOutput() {
    try {
      await copyText(output)
      setDidCopy(true)
      setCopyError(null)
      if (copyTimeout.current != null) clearTimeout(copyTimeout.current)
      copyTimeout.current = setTimeout(() => setDidCopy(false), 1500)
    } catch (error) {
      setCopyError(getErrorMessage(error))
    }
  }

  const hasError = entry.error != null
  return (
    <View
      layout={{ padding: 12, borderWidth: 1, marginBottom: 12 }}
      style={{
        background: hasError ? '#fef2f2' : '#f9fafb',
        borderColor: hasError ? '#fecaca' : '#e5e7eb',
        cornerRadius: 8,
      }}
    >
      <View
        layout={{
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 12,
          marginBottom: 8,
        }}
      >
        <Text
          fontSize={12}
          color="#6b7280"
          layout={{ flex: 1 }}
        >
          {`${hasError ? 'Failed' : 'Success'} · ${entry.durationMs}ms`}
        </Text>
        <ConsoleTap
          onPress={() => {
            void copyOutput()
          }}
        >
          <View
            layout={{ paddingHorizontal: 10, paddingVertical: 6 }}
            style={{ background: '#e5e7eb', cornerRadius: 6 }}
          >
            <Text
              fontSize={12}
              fontWeight="semibold"
              color="#111827"
            >
              {didCopy ? 'Copied' : 'Copy output'}
            </Text>
          </View>
        </ConsoleTap>
      </View>
      <Text
        fontSize={12}
        color="#374151"
        layout={{ marginBottom: 8 }}
      >
        {entry.query}
      </Text>
      <Text
        fontSize={12}
        color={hasError ? '#b91c1c' : '#111827'}
      >
        {output}
      </Text>
      {copyError != null && (
        <Status
          kind="error"
          message={copyError}
        />
      )}
    </View>
  )
}

function SectionLabel({ title }: { title: string }) {
  return (
    <Text
      fontSize={13}
      fontWeight="semibold"
      color="#444444"
      layout={{ marginBottom: 8 }}
    >
      {title}
    </Text>
  )
}

function ConsoleTap({
  onPress,
  children,
}: {
  onPress: () => void
  children: React.ReactNode
}) {
  const gestures = useTapGesture(onPress)
  return (
    <View
      gestureRecognizers={gestures}
    >
      {children}
    </View>
  )
}

function getErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}
