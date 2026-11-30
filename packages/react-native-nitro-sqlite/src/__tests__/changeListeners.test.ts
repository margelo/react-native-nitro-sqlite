jest.mock('../nitro')

import { HybridNitroSQLite } from '../nitro'
import { closeDatabaseQueue, isDatabaseOpen } from '../DatabaseQueue'
import { open } from '../operations/session'
import type { DatabaseChange } from '../types'
import { deferred, nativeResult } from './testUtils'

const dbName = 'change-listener-test'
const insert: DatabaseChange = {
  operation: 'insert',
  database: 'main',
  table: 'users',
  rowId: 1,
}

// Returns the handler most recently passed to native code.
function nativeHandler() {
  const { calls } = jest.mocked(HybridNitroSQLite.setChangeHandler).mock
  const handler = calls[calls.length - 1]?.[1]
  if (!handler) throw new Error('No native change handler is set')
  return handler
}

beforeEach(() => {
  jest.clearAllMocks()
  jest.mocked(HybridNitroSQLite.isConnectionOpen).mockReturnValue(true)
})

afterEach(() => {
  jest.useRealTimers()
  if (isDatabaseOpen(dbName)) closeDatabaseQueue(dbName)
})

describe('addChangeListener', () => {
  it('sets the native handler for the first listener and clears it after the last', () => {
    const db = open({ name: dbName })
    const first = jest.fn()
    const second = jest.fn()

    const firstSubscription = db.addChangeListener(first)
    const secondSubscription = db.addChangeListener(second)
    expect(HybridNitroSQLite.setChangeHandler).toHaveBeenCalledTimes(1)
    expect(HybridNitroSQLite.setChangeHandler).toHaveBeenCalledWith(
      dbName,
      expect.any(Function),
    )

    nativeHandler()([insert])
    expect(first).toHaveBeenCalledWith([insert])
    expect(second).toHaveBeenCalledWith([insert])

    firstSubscription.remove()
    expect(HybridNitroSQLite.setChangeHandler).toHaveBeenCalledTimes(1)
    secondSubscription.remove()
    secondSubscription.remove()
    expect(HybridNitroSQLite.setChangeHandler).toHaveBeenCalledTimes(2)
    expect(HybridNitroSQLite.setChangeHandler).toHaveBeenLastCalledWith(dbName)
    db.close()
  })

  it('treats each registration of the same function as its own subscription', () => {
    const db = open({ name: dbName })
    const listener = jest.fn()
    const subscription = db.addChangeListener(listener)
    db.addChangeListener(listener)

    nativeHandler()([insert])
    expect(listener).toHaveBeenCalledTimes(2)

    subscription.remove()
    nativeHandler()([insert])
    expect(listener).toHaveBeenCalledTimes(3)
    db.close()
  })

  it('skips a removed listener and waits for the next batch to call a new one', () => {
    const db = open({ name: dbName })
    const removed = jest.fn()
    const added = jest.fn()
    const first = db.addChangeListener(() => {
      removedSubscription.remove()
      db.addChangeListener(added)
      first.remove()
    })
    const removedSubscription = db.addChangeListener(removed)

    nativeHandler()([insert])
    expect(removed).not.toHaveBeenCalled()
    expect(added).not.toHaveBeenCalled()
    nativeHandler()([insert])
    expect(added).toHaveBeenCalledWith([insert])
    db.close()
  })

  it('skips the remaining listeners if the connection closes during notification', () => {
    const db = open({ name: dbName })
    db.addChangeListener(() => db.close())
    const remaining = jest.fn()
    db.addChangeListener(remaining)

    nativeHandler()([insert])
    expect(remaining).not.toHaveBeenCalled()
  })

  it('does not send a queued native batch to a replacement subscription', () => {
    const db = open({ name: dbName })
    const initial = db.addChangeListener(jest.fn())
    const previousHandler = nativeHandler()
    initial.remove()
    const replacement = jest.fn()
    db.addChangeListener(replacement)

    previousHandler([insert])
    expect(replacement).not.toHaveBeenCalled()
    nativeHandler()([insert])
    expect(replacement).toHaveBeenCalledWith([insert])
    db.close()
  })

  it('lets a listener read after an async write in queue order', async () => {
    jest.useFakeTimers()
    const db = open({ name: dbName })
    const write = deferred<ReturnType<typeof nativeResult>>()
    const earlier = deferred<ReturnType<typeof nativeResult>>()
    const order: string[] = []
    jest
      .mocked(HybridNitroSQLite.executeAsync)
      .mockImplementationOnce(() => write.promise)
      .mockImplementationOnce(() => earlier.promise)
      .mockImplementationOnce(async () => {
        order.push('later query')
        return nativeResult()
      })
    jest
      .mocked(HybridNitroSQLite.execute)
      .mockReturnValueOnce(nativeResult([{ id: insert.rowId }]))
    const read = jest.fn()
    const closeError = jest.fn()
    db.addChangeListener(() => {
      order.push('listener')
      read(db.execute('SELECT id FROM users').results)
      try {
        db.close()
      } catch (error) {
        closeError(error)
      }
    })

    const pendingWrite = db.executeAsync('INSERT INTO users DEFAULT VALUES')
    const pendingEarlier = db.executeAsync('SELECT 1')
    nativeHandler()([insert])
    const pendingLater = db.executeAsync('SELECT 2')
    write.resolve(nativeResult())
    await pendingWrite
    const callsBeforeRelease = order.slice()
    earlier.resolve(nativeResult())
    await Promise.all([pendingEarlier, pendingLater])

    expect(callsBeforeRelease).toEqual([])
    expect(order).toEqual(['listener', 'later query'])
    expect(read).toHaveBeenCalledWith([{ id: insert.rowId }])
    expect(closeError).toHaveBeenCalledWith(
      expect.objectContaining({
        message: expect.stringContaining('busy'),
      }),
    )
    expect(HybridNitroSQLite.close).not.toHaveBeenCalled()
    db.close()
  })

  it('keeps calling other listeners and reports a listener error later', () => {
    jest.useFakeTimers()
    const db = open({ name: dbName })
    const error = new Error('listener failed')
    const after = jest.fn()
    db.addChangeListener(() => {
      throw error
    })
    db.addChangeListener(after)

    nativeHandler()([insert])
    expect(after).toHaveBeenCalledWith([insert])
    expect(() => jest.runOnlyPendingTimers()).toThrow(error)
    db.close()
  })

  it('does not touch native code when removing a listener after close', () => {
    const db = open({ name: dbName })
    const subscription = db.addChangeListener(jest.fn())
    db.close()

    subscription.remove()
    expect(HybridNitroSQLite.setChangeHandler).toHaveBeenCalledTimes(1)
  })

  it('drops listeners when the database is deleted', () => {
    const db = open({ name: dbName })
    const subscription = db.addChangeListener(jest.fn())
    db.delete()

    subscription.remove()
    expect(HybridNitroSQLite.setChangeHandler).toHaveBeenCalledTimes(1)
  })

  it('drops listeners when a failed delete already closed the native connection', () => {
    const db = open({ name: dbName })
    const subscription = db.addChangeListener(jest.fn())
    jest.mocked(HybridNitroSQLite.drop).mockImplementationOnce(() => {
      throw new Error('unlink failed')
    })
    jest.mocked(HybridNitroSQLite.isConnectionOpen).mockReturnValue(false)

    expect(() => db.delete()).toThrow('unlink failed')
    subscription.remove()
    expect(HybridNitroSQLite.setChangeHandler).toHaveBeenCalledTimes(1)
  })

  it('rejects a listener on a closed connection', () => {
    const db = open({ name: dbName })
    db.close()
    expect(() => db.addChangeListener(jest.fn())).toThrow(/not open/)
    expect(HybridNitroSQLite.setChangeHandler).not.toHaveBeenCalled()
  })
})
