import React, { useState } from 'react'
import { open } from 'nitro-sqlite'
import {
  createMigrationFixture,
  type MigrationFixture,
} from '../../generated/migrationTest'
import { copyText, isIOS } from '../platform'
import { Text, View } from 'nitro-ui-renderer'
import { Button, Page, TextField } from '../ui'

const { seedMigrationFixture, verifyMigrationFixture } =
  createMigrationFixture(open)

type TestStatus =
  | { kind: 'idle' }
  | { kind: 'seeded'; fixture: MigrationFixture }
  | { kind: 'verified'; fixture: MigrationFixture }
  | { kind: 'failed'; message: string }

/** Checks persistent database migration between two native builds on iOS. */
export function MigrationTestScreen() {
  const [expectedMarker, setExpectedMarker] = useState('')
  const [status, setStatus] = useState<TestStatus>({ kind: 'idle' })
  const [isRunning, setIsRunning] = useState(false)
  const [copyStatus, setCopyStatus] = useState<string | null>(null)

  function runOperation(operation: 'seed' | 'verify') {
    if (isRunning) return
    setIsRunning(true)
    setCopyStatus(null)
    try {
      if (operation === 'seed') {
        const fixture = seedMigrationFixture()
        setExpectedMarker(fixture.marker)
        setStatus({ kind: 'seeded', fixture })
      } else {
        setStatus({
          kind: 'verified',
          fixture: verifyMigrationFixture(expectedMarker),
        })
      }
    } catch (error) {
      setStatus({ kind: 'failed', message: getErrorMessage(error) })
    } finally {
      setIsRunning(false)
    }
  }

  async function copyMarker(marker: string) {
    try {
      await copyText(marker)
      setCopyStatus('Marker copied')
    } catch (error) {
      setCopyStatus(getErrorMessage(error))
    }
  }

  return (
    <Page>
      <View>
        <Text
          fontSize={24}
          fontWeight="bold"
          color="#111827"
          layout={{ marginBottom: 12 }}
        >
          Database migration
        </Text>
        {!isIOS ? (
          <MigrationBody text="This test needs iOS because the database location is selected by the app's Info.plist." />
        ) : (
          <>
            <MigrationBody text="This is a two-build test. Change ios.databaseLocation in examples/nitro-ui/native-settings.json, then rebuild the native app. Keep the same app installation and bundle ID between builds." />
            <StepTitle text="1. Seed in Documents" />
            <MigrationBody text="With ios.databaseLocation set to Documents, build the app and seed both test databases. Copy the marker before replacing this build." />
            <View layout={{ marginBottom: 8 }}>
              <Button
                title="Seed test databases"
                onPress={() => runOperation('seed')}
                disabled={isRunning}
              />
            </View>
            <StepTitle text="2. Verify in Application Support" />
            <MigrationBody text="Set ios.databaseLocation to ApplicationSupport and install the new build over the old one. Do not uninstall the app or seed again. Paste the marker and verify that both databases moved with their data intact." />
            <View layout={{ marginBottom: 12 }}>
              <TextField
                value={expectedMarker}
                onChangeText={setExpectedMarker}
                placeholder="Marker from the Documents build"
                layout={{
                  minHeight: 48,
                  paddingHorizontal: 12,
                  paddingVertical: 0,
                }}
                textLayout={{ minHeight: 48 }}
                style={{ borderColor: '#9ca3af' }}
              />
            </View>
            <View layout={{ marginBottom: 8 }}>
              <Button
                title="Verify migration"
                onPress={() => runOperation('verify')}
                disabled={isRunning}
              />
            </View>
            {(status.kind === 'seeded' || status.kind === 'verified') && (
              <View
                layout={{ marginTop: 20, padding: 16 }}
                style={{ background: '#f3f4f6', cornerRadius: 8 }}
              >
                <Text
                  fontSize={18}
                  fontWeight="bold"
                  color="#166534"
                  layout={{ marginBottom: 8 }}
                >
                  {status.kind === 'seeded'
                    ? 'Seeded in Documents'
                    : 'Migration verified'}
                </Text>
                {status.kind === 'verified' && (
                  <MigrationBody text="Both markers match. Both database paths are in Library/Application Support, and both databases pass integrity_check." />
                )}
                <Text
                  fontSize={17}
                  fontWeight="semibold"
                  color="#111827"
                  layout={{ marginBottom: 8 }}
                >
                  {status.fixture.marker}
                </Text>
                <Button
                  title="Copy marker"
                  onPress={() => {
                    void copyMarker(status.fixture.marker)
                  }}
                  variant="link"
                />
                {copyStatus != null && <MigrationBody text={copyStatus} />}
                <Text
                  fontSize={12}
                  color="#4b5563"
                  layout={{ marginTop: 6 }}
                >{`Main: ${status.fixture.mainPath}`}</Text>
                <Text
                  fontSize={12}
                  color="#4b5563"
                  layout={{ marginTop: 6 }}
                >{`Attached: ${status.fixture.attachedPath}`}</Text>
              </View>
            )}
            {status.kind === 'failed' && (
              <View
                layout={{ marginTop: 20, padding: 16 }}
                style={{ background: '#f3f4f6', cornerRadius: 8 }}
              >
                <Text
                  fontSize={18}
                  fontWeight="bold"
                  color="#b91c1c"
                  layout={{ marginBottom: 8 }}
                >
                  Test failed
                </Text>
                <MigrationBody text={status.message} />
              </View>
            )}
          </>
        )}
      </View>
    </Page>
  )
}

function MigrationBody({ text }: { text: string }) {
  return (
    <Text
      color="#374151"
      fontSize={15}
      lineHeight={22}
      layout={{ marginBottom: 12 }}
    >
      {text}
    </Text>
  )
}

function StepTitle({ text }: { text: string }) {
  return (
    <Text
      color="#111827"
      fontSize={18}
      fontWeight="semibold"
      layout={{ marginTop: 16, marginBottom: 8 }}
    >
      {text}
    </Text>
  )
}

function getErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}
