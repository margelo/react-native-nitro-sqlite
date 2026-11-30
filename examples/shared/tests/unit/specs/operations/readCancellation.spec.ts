import {
  NitroSQLite,
  SQLiteError,
  SQLiteExceptionType,
  open,
} from 'react-native-nitro-sqlite'
import { expect, it } from '@tests/TestApi'
import { TEST_DB_NAME, testDb } from '@tests/db'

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
      const following = prepared.executeAsync([3])
      next = following
      controller.abort()
      expect((await queued).type).toBe(
        SQLiteExceptionType.OperationCancelled,
      )
      expect((await independent.executeRawAsync('SELECT 9')).rows).toEqual([
        [9],
      ])

      activeToken.cancel()
      expect((await active).type).toBe(
        SQLiteExceptionType.OperationCancelled,
      )
      expect((await following).rows.item(0)).toEqual({ value: 3 })
      const afterCompletion = native.createReadCancellation()
      await native.executeRawAsync(
        TEST_DB_NAME,
        'SELECT 4',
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
      expect((await pending).type).toBe(
        SQLiteExceptionType.OperationCancelled,
      )
      expect((await prepared.executeRawAsync([4])).rows).toEqual([[10]])
    } finally {
      clearTimeout(abort)
      prepared.finalize()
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
