import React, { useEffect, useState } from 'react'
import { AppRegistry, Text, View } from 'react-native'
import { name } from './app.json'

async function verifySQLite() {
  const { NitroSQLite, open } = require('react-native-nitro-sqlite')
  const options = {
    name: `smoke-café-${Date.now()}.sqlite`,
    location: '测试',
  }
  const db = open(options)
  try {
    if (!NitroSQLite.native.isConnectionOpen(options.name)) {
      throw new Error(
        'The managed connection is missing from the native object',
      )
    }
    db.execute('CREATE TABLE notes (body TEXT NOT NULL, payload BLOB)')
    const body = 'SQLite on Windows'
    const payload = new Uint8Array([0, 42, 255]).buffer
    await db.executeAsync('INSERT INTO notes VALUES (?, ?)', [body, payload])
    const { rows } = await db.executeAsync('SELECT body, payload FROM notes')
    const row = rows.item(0)
    const raw = db.executeRaw('SELECT payload FROM notes').rows[0][0]
    if (
      row.body !== body ||
      !(row.payload instanceof ArrayBuffer) ||
      new Uint8Array(row.payload).join(',') !== '0,42,255' ||
      !(raw instanceof ArrayBuffer) ||
      new Uint8Array(raw).join(',') !== '0,42,255'
    ) {
      throw new Error('The async query did not return the saved row and BLOB')
    }
  } finally {
    db.close()
  }

  const readOnly = open({
    ...options,
    connection: 'independent',
    readOnly: true,
  })
  try {
    if (
      readOnly.execute('SELECT count(*) AS count FROM notes').rows.item(0)
        .count !== 1
    ) {
      throw new Error('The read-only connection did not reopen the same file')
    }
  } finally {
    readOnly.close()
    db.delete()
  }
}

function App() {
  const [status, setStatus] = useState('Running Nitro SQLite smoke test')
  useEffect(() => {
    async function run() {
      try {
        await verifySQLite()
        setStatus('PASS')
      } catch (error) {
        setStatus(`FAIL: ${String(error)}`)
      }
    }
    run()
  }, [])
  return (
    <View
      accessible
      accessibilityLabel={status}
      testID="nitro-sqlite-smoke-status"
    >
      <Text>{status}</Text>
    </View>
  )
}

AppRegistry.registerComponent(name, () => App)
