import React, { useEffect, useState } from 'react'
import { AppRegistry, Text, View } from 'react-native'
import { name } from './app.json'

async function verifySQLite(onProgress) {
  onProgress('RUNNING: initializing Nitro SQLite')
  const {
    NitroSQLite,
    NitroSQLiteError,
    open,
  } = require('react-native-nitro-sqlite')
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
    await db.executeAsync(
      `WITH RECURSIVE sequence(value) AS (
        SELECT 2 UNION ALL SELECT value + 1 FROM sequence WHERE value < 300
      ) INSERT INTO notes SELECT ?, zeroblob(0) FROM sequence`,
      [body],
    )
    onProgress('RUNNING: reading 300 rows')
    const { rows } = await db.executeAsync(
      'SELECT rowid, body, payload FROM notes ORDER BY rowid',
    )
    if (rows.length !== 300) {
      throw new Error(
        'The async query lost rows across the 256-row batch boundary',
      )
    }
    for (let index = 0; index < rows.length; index++) {
      const row = rows.item(index)
      const expectedBytes = index === 0 ? '0,42,255' : ''
      if (
        row.rowid !== index + 1 ||
        row.body !== body ||
        !(row.payload instanceof ArrayBuffer) ||
        new Uint8Array(row.payload).join(',') !== expectedBytes
      ) {
        throw new Error(
          `The async row or BLOB is incorrect at row ${index + 1}`,
        )
      }
    }
    const raw = await db.executeRawAsync(
      'SELECT payload FROM notes ORDER BY rowid',
    )
    for (let index = 0; index < raw.rows.length; index++) {
      const blob = raw.rows[index][0]
      if (
        !(blob instanceof ArrayBuffer) ||
        new Uint8Array(blob).join(',') !== (index === 0 ? '0,42,255' : '')
      ) {
        throw new Error(`The raw BLOB is incorrect at row ${index + 1}`)
      }
    }
    if (raw.rows.length !== 300) throw new Error('The raw query lost rows')

    onProgress('RUNNING: prepared statements')
    const prepared = db.prepare(
      'SELECT body, payload FROM notes WHERE rowid = ?',
    )
    try {
      const result = await prepared.executeAsync([300])
      if (
        result.rows.item(0).body !== body ||
        !(result.rows.item(0).payload instanceof ArrayBuffer) ||
        result.rows.item(0).payload.byteLength !== 0 ||
        prepared.executeRaw([1]).rows[0][1].byteLength !== 3
      ) {
        throw new Error(
          'Prepared statements did not preserve their bindings and BLOBs',
        )
      }
    } finally {
      prepared.finalize()
    }

    onProgress('RUNNING: committed change listener')
    let resolveChanges
    const committedChanges = new Promise((resolve) => {
      resolveChanges = resolve
    })
    const subscription = db.addChangeListener((changes) =>
      resolveChanges(changes),
    )
    let timeout
    try {
      await db.transaction(async (tx) => {
        await tx.executeAsync('INSERT INTO notes VALUES (?, zeroblob(0))', [
          'committed',
        ])
      })
      const changes = await Promise.race([
        committedChanges,
        new Promise((_, reject) => {
          timeout = setTimeout(
            () => reject(new Error('The change listener did not run')),
            10000,
          )
        }),
      ])
      if (
        changes.length !== 1 ||
        changes[0].operation !== 'insert' ||
        changes[0].table !== 'notes'
      ) {
        throw new Error(
          'The change listener did not report the committed transaction',
        )
      }
    } finally {
      clearTimeout(timeout)
      subscription.remove()
    }
    onProgress('RUNNING: transaction rollback')
    const rollback = new NitroSQLiteError('rollback smoke transaction')
    try {
      await db.transaction(async (tx) => {
        await tx.executeAsync('INSERT INTO notes VALUES (?, zeroblob(0))', [
          'rolled back',
        ])
        throw rollback
      })
      throw new Error('The failed transaction resolved')
    } catch (error) {
      if (error !== rollback) throw error
    }
    if (
      db.execute('SELECT count(*) AS count FROM notes').rows.item(0).count !==
      301
    ) {
      throw new Error('Transaction rollback changed the saved rows')
    }

    onProgress('RUNNING: SQLite defaults')
    let rejectedDoubleQuotedString = false
    try {
      db.execute('SELECT "not_a_column"')
    } catch {
      rejectedDoubleQuotedString = true
    }
    if (
      !rejectedDoubleQuotedString ||
      db.execute("SELECT x'61' LIKE 'a' AS matches").rows.item(0).matches !== 0
    ) {
      throw new Error(
        'The default performance-mode SQL behavior differs on Windows',
      )
    }
    db.execute('PRAGMA journal_mode = WAL')
    db.execute('CREATE VIRTUAL TABLE spatial USING rtree(id, minX, maxX)')
  } finally {
    db.close()
  }

  onProgress('RUNNING: read-only WAL reopen')
  const readOnly = open({
    ...options,
    connection: 'independent',
    readOnly: true,
  })
  try {
    if (readOnly.execute('PRAGMA synchronous').rows.item(0).synchronous !== 1) {
      throw new Error('New WAL connections must default to synchronous NORMAL')
    }
    if (
      readOnly.execute('SELECT count(*) AS count FROM notes').rows.item(0)
        .count !== 301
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
        await verifySQLite(setStatus)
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
