import {
  NitroSQLite,
  SQLiteError,
  SQLiteExceptionType,
  open,
} from '@example-sqlite/core'
import { expect, it } from '../../../TestApi'
import { TEST_DB_NAME, testDb } from '../../../db'

const slowRead = `
  WITH RECURSIVE numbers(value) AS (
    VALUES(1) UNION ALL SELECT value + 1 FROM numbers WHERE value < 100000000
  )
  SELECT value FROM numbers WHERE value <= 300
`

async function failureOf(promise: Promise<unknown>): Promise<SQLiteError> {
  try {
    await promise
  } catch (error) {
    return SQLiteError.fromError(error)
  }
  throw new Error('Expected the read to reject')
}

export default function registerReadCancellationUnitTests() {
  it('authorizes resolved expressions before SQLite optimizes the query', async () => {
    const options = { signal: new AbortController().signal }
    for (const sql of [
      'SELECT 1 FROM (SELECT load_extension(NULL))',
      'EXPLAIN SELECT 1 FROM (SELECT load_extension(NULL))',
    ]) {
      expect(
        (await failureOf(testDb.executeRawAsync(sql, undefined, options))).type,
      ).toBe(SQLiteExceptionType.SqlExecutionError)
    }
    expect(
      (
        await testDb.executeRawAsync(
          'WITH unused AS (SELECT load_extension(NULL)) SELECT 1',
          undefined,
          options,
        )
      ).rows,
    ).toEqual([[1]])
  })

  it('cancels reads in the native FIFO and interrupts only the active operation', async () => {
    const native = NitroSQLite.native
    const activeToken = native.createReadCancellation()
    const independent = open({
      name: TEST_DB_NAME,
      connection: 'independent',
      readOnly: true,
    })
    const prepared = testDb.prepare('SELECT ? AS value')
    let notifyFirstBatch: () => void = () => {}
    const firstBatch = new Promise<void>((resolve) => {
      notifyFirstBatch = resolve
    })
    const active = failureOf(
      native.executeAsync(
        TEST_DB_NAME,
        slowRead,
        undefined,
        notifyFirstBatch,
        undefined,
        undefined,
        activeToken,
      ),
    )

    let next: Promise<unknown> | undefined
    try {
      await Promise.race([
        firstBatch,
        active.then((error) => Promise.reject(error)),
      ])
      const controller = new AbortController()
      const queued = failureOf(
        prepared.executeRawAsync([2], { signal: controller.signal }),
      )
      const following = prepared.executeAsync([3], {
        signal: new AbortController().signal,
      })
      next = following
      controller.abort()
      expect((await queued).type).toBe(SQLiteExceptionType.OperationCancelled)
      expect((await independent.executeRawAsync('SELECT 9')).rows).toEqual([
        [9],
      ])

      activeToken.cancel()
      expect((await active).type).toBe(SQLiteExceptionType.OperationCancelled)
      expect((await following).rows.item(0)).toEqual({ value: 3 })
      const afterCompletion = native.createReadCancellation()
      await native.executeRawAsync(
        TEST_DB_NAME,
        'SELECT 4',
        undefined,
        undefined,
        afterCompletion,
      )
      const afterAbort = testDb.executeRawAsync('SELECT 5')
      afterCompletion.cancel()
      expect((await afterAbort).rows).toEqual([[5]])
    } finally {
      activeToken.cancel()
      await Promise.allSettled([active, next])
      prepared.finalize()
      independent.close()
    }
  })

  it('resets a prepared statement after aborting an expensive execution', async () => {
    const prepared = testDb.prepare(`
      WITH RECURSIVE numbers(value) AS (
        VALUES(1) UNION ALL SELECT value + 1 FROM numbers WHERE value < ?
      )
      SELECT sum(value) AS total FROM numbers
    `)
    const controller = new AbortController()
    const pending = failureOf(
      prepared.executeAsync([100000000], { signal: controller.signal }),
    )
    // This query returns no rows until its entire input has been read.
    const abort = setTimeout(() => controller.abort(), 25)
    try {
      expect((await pending).type).toBe(SQLiteExceptionType.OperationCancelled)
      expect(
        (
          await prepared.executeRawAsync([4], {
            signal: new AbortController().signal,
          })
        ).rows,
      ).toEqual([[10]])
    } finally {
      clearTimeout(abort)
      prepared.finalize()
    }
  })

  it('can close during native cancellation and reopen for another cancellable read', async () => {
    const native = NitroSQLite.native
    const name = 'read-cancellation-close.sqlite'
    native.open(name)
    let isOpen = true
    const token = native.createReadCancellation()
    let notifyStarted: () => void = () => {}
    const started = new Promise<void>((resolve) => {
      notifyStarted = resolve
    })
    const active = failureOf(
      native.executeAsync(
        name,
        slowRead,
        undefined,
        notifyStarted,
        undefined,
        undefined,
        token,
      ),
    )
    try {
      await Promise.race([
        started,
        active.then((error) => Promise.reject(error)),
      ])
      token.cancel()
      native.close(name)
      isOpen = false
      expect((await active).type).toBe(SQLiteExceptionType.OperationCancelled)
      token.cancel()
      native.open(name)
      isOpen = true
      const next = native.createReadCancellation()
      expect(
        (
          await native.executeRawAsync(
            name,
            'SELECT 42',
            undefined,
            undefined,
            next,
          )
        ).rows,
      ).toEqual([[42]])
    } finally {
      token.cancel()
      await active
      if (isOpen) native.close(name)
    }
  })

  it('rejects writes and connection changes without disturbing transaction state', async () => {
    const options = { signal: new AbortController().signal }
    const write =
      "INSERT INTO User VALUES (1, 'Alice', NULL, NULL) RETURNING id"
    const preparedWrite = testDb.prepare(write)
    const preparedControl = testDb.prepare('BEGIN')
    try {
      for (const operation of [
        () => testDb.executeAsync(write, undefined, options),
        () => preparedWrite.executeRawAsync(undefined, options),
        () => preparedControl.executeAsync(undefined, options),
        () =>
          testDb.executeRawAsync('PRAGMA user_version=99', undefined, options),
      ]) {
        expect((await failureOf(operation())).type).toBe(
          SQLiteExceptionType.SqlExecutionError,
        )
      }
      expect(testDb.executeRaw('PRAGMA user_version').rows).toEqual([[0]])
      expect(testDb.executeRaw('SELECT count(*) FROM User').rows).toEqual([[0]])

      testDb.execute('BEGIN')
      try {
        testDb.execute(write)
        expect(
          (await failureOf(testDb.executeAsync('SELECT 1', undefined, options)))
            .message,
        ).toContain('outside a transaction')
        testDb.execute('COMMIT')
      } catch (error) {
        testDb.execute('ROLLBACK')
        throw error
      }
      expect(
        (
          await testDb.executeRawAsync(
            'SELECT name FROM User',
            undefined,
            options,
          )
        ).rows,
      ).toEqual([['Alice']])
    } finally {
      preparedControl.finalize()
      preparedWrite.finalize()
    }
  })
}
