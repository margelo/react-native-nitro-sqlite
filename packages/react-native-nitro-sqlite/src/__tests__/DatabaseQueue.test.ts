import {
  closeDatabaseQueue,
  getDatabaseQueue,
  isDatabaseOpen,
  openDatabaseQueue,
  queueNotification,
  queueOperationAsync,
  queueStatementAsync,
  startOperationSync,
  throwIfDatabaseIsNotOpen,
} from '../DatabaseQueue'
import SQLiteError from '../SQLiteError'
import { deferred } from './testUtils'

const dbName = 'queue-test'

afterEach(() => {
  if (isDatabaseOpen(dbName)) closeDatabaseQueue(dbName)
})

describe('DatabaseQueue', () => {
  it('tracks open connections and rejects duplicate or missing connections', () => {
    expect(isDatabaseOpen(dbName)).toBe(false)
    expect(() => throwIfDatabaseIsNotOpen(dbName)).toThrow(SQLiteError)
    expect(() => getDatabaseQueue(dbName)).toThrow('not open')
    expect(() => closeDatabaseQueue(dbName)).toThrow('not open')

    openDatabaseQueue(dbName)
    expect(isDatabaseOpen(dbName)).toBe(true)
    expect(getDatabaseQueue(dbName)).toMatchObject({
      queue: [],
      inProgress: false,
      activeStatements: 0,
      draining: false,
    })
    expect(() => openDatabaseQueue(dbName)).toThrow('already open')

    closeDatabaseQueue(dbName)
    expect(isDatabaseOpen(dbName)).toBe(false)
  })

  it('runs synchronous work and releases the queue after a throw', () => {
    openDatabaseQueue(dbName)
    expect(startOperationSync(dbName, () => 42)).toBe(42)
    expect(() =>
      startOperationSync(dbName, () => {
        throw new Error('callback failed')
      }),
    ).toThrow('callback failed')
    expect(getDatabaseQueue(dbName).inProgress).toBe(false)
    expect(startOperationSync(dbName, () => 'available')).toBe('available')
  })

  it('rejects nested synchronous operations and closing a busy queue', () => {
    openDatabaseQueue(dbName)

    startOperationSync(dbName, () => {
      expect(() => startOperationSync(dbName, () => 1)).toThrow('busy')
      expect(() => closeDatabaseQueue(dbName)).toThrow('busy')
    })
  })

  it('only lets operations that do not require an empty queue use a notification slot', async () => {
    openDatabaseQueue(dbName)
    const prior = deferred<void>()
    const first = queueStatementAsync(dbName, () => prior.promise)
    const order: string[] = []
    const blocked = jest.fn()

    queueNotification(getDatabaseQueue(dbName), () => {
      startOperationSync(dbName, () => order.push('omitted options'))
      startOperationSync(dbName, () => order.push('explicit false'), {
        requiresEmptyQueue: false,
      })
      expect(() =>
        startOperationSync(dbName, blocked, { requiresEmptyQueue: true }),
      ).toThrow('busy')
    })
    const last = queueStatementAsync(dbName, async () =>
      order.push('later work'),
    )

    prior.resolve()
    await Promise.all([first, last])
    expect(blocked).not.toHaveBeenCalled()
    expect(order).toEqual(['omitted options', 'explicit false', 'later work'])
    expect(
      startOperationSync(dbName, () => 'available', {
        requiresEmptyQueue: true,
      }),
    ).toBe('available')
  })

  it('runs async operations in order, including after a rejection', async () => {
    openDatabaseQueue(dbName)
    const first = deferred<void>()
    const started: number[] = []
    const one = queueOperationAsync(dbName, async () => {
      started.push(1)
      await first.promise
      throw new Error('first failed')
    })
    const two = queueOperationAsync(dbName, async () => {
      started.push(2)
      return 2
    })
    const three = queueOperationAsync(dbName, async () => {
      started.push(3)
      return 3
    })

    expect(getDatabaseQueue(dbName).queue).toHaveLength(2)
    expect(() => closeDatabaseQueue(dbName)).toThrow('busy')
    expect(() => startOperationSync(dbName, () => 0)).toThrow('busy')
    first.resolve()

    await expect(one).rejects.toThrow('first failed')
    await expect(two).resolves.toBe(2)
    await expect(three).resolves.toBe(3)
    expect(started).toEqual([1, 2, 3])
    expect(getDatabaseQueue(dbName)).toMatchObject({
      queue: [],
      inProgress: false,
      activeStatements: 0,
      draining: false,
    })
  })

  it('rejects and releases the queue when a callback throws synchronously', async () => {
    openDatabaseQueue(dbName)
    const failed = queueStatementAsync(dbName, () => {
      throw new Error('sync failure')
    })
    const failedExclusive = queueOperationAsync(dbName, () => {
      throw new Error('exclusive sync failure')
    })

    await expect(failed).rejects.toThrow('sync failure')
    await expect(failedExclusive).rejects.toThrow('exclusive sync failure')
    expect(getDatabaseQueue(dbName)).toMatchObject({
      inProgress: false,
      activeStatements: 0,
    })
    await expect(queueOperationAsync(dbName, async () => 1)).resolves.toBe(1)
  })

  it('runs work already queued behind a synchronously throwing exclusive operation', async () => {
    openDatabaseQueue(dbName)
    const prior = deferred<void>()
    const first = queueStatementAsync(dbName, () => prior.promise)
    const failed = queueOperationAsync(dbName, () => {
      throw new Error('exclusive sync failure')
    })
    const nextStatement = jest.fn(async () => 42)
    const next = queueStatementAsync(dbName, nextStatement)

    prior.resolve()
    await first
    await expect(failed).rejects.toThrow('exclusive sync failure')
    expect(nextStatement).toHaveBeenCalledTimes(1)
    await expect(next).resolves.toBe(42)
  })

  it('submits a burst of statements before waiting for native results', async () => {
    openDatabaseQueue(dbName)
    const first = deferred<number>()
    const started: number[] = []
    const operations = Array.from({ length: 64 }, (_, index) =>
      queueStatementAsync(dbName, () => {
        started.push(index)
        return index === 0 ? first.promise : Promise.resolve(index)
      }),
    )

    expect(started).toEqual(Array.from({ length: 64 }, (_, index) => index))
    expect(getDatabaseQueue(dbName).activeStatements).toBe(64)
    expect(() => startOperationSync(dbName, () => 1)).toThrow('busy')
    expect(() => closeDatabaseQueue(dbName)).toThrow('busy')

    first.resolve(0)
    expect(await Promise.all(operations)).toEqual(started)
    expect(getDatabaseQueue(dbName).inProgress).toBe(false)
  })

  it('starts statements without queuing them unless a transaction holds or awaits the queue', async () => {
    openDatabaseQueue(dbName)
    const transactionMayFinish = deferred<void>()
    const order: string[] = []

    const before = queueStatementAsync(dbName, async () => {
      order.push('before')
    })
    expect(order).toEqual(['before'])
    expect(getDatabaseQueue(dbName).queue).toHaveLength(0)
    await before

    const transaction = queueOperationAsync(dbName, async () => {
      order.push('transaction')
      await transactionMayFinish.promise
    })
    const during = queueStatementAsync(dbName, async () => {
      order.push('during')
    })
    expect(order).toEqual(['before', 'transaction'])
    expect(getDatabaseQueue(dbName).queue).toHaveLength(1)

    transactionMayFinish.resolve()
    await Promise.all([transaction, during])
    expect(order).toEqual(['before', 'transaction', 'during'])
    expect(getDatabaseQueue(dbName)).toMatchObject({
      inProgress: false,
      activeStatements: 0,
    })
  })

  it('waits for every earlier statement before starting a transaction', async () => {
    openDatabaseQueue(dbName)
    const first = deferred<void>()
    const second = deferred<void>()
    const order: string[] = []
    const one = queueStatementAsync(dbName, () => {
      order.push('first')
      return first.promise
    })
    const two = queueStatementAsync(dbName, () => {
      order.push('second')
      return second.promise
    })
    const transaction = queueOperationAsync(dbName, async () => {
      order.push('transaction')
    })
    const after = queueStatementAsync(dbName, async () => {
      order.push('after')
    })

    expect(order).toEqual(['first', 'second'])
    second.resolve()
    await two
    expect(order).toEqual(['first', 'second'])
    first.resolve()
    await Promise.all([one, transaction, after])
    expect(order).toEqual(['first', 'second', 'transaction', 'after'])
  })

  it('starts queued async work after a synchronous operation completes', async () => {
    openDatabaseQueue(dbName)
    let pending: Promise<number> | undefined
    startOperationSync(dbName, () => {
      pending = queueStatementAsync(dbName, async () => 42)
    })
    await expect(pending).resolves.toBe(42)
  })

  it('drains reentrant work in order after a synchronous operation throws', async () => {
    openDatabaseQueue(dbName)
    const releaseStatement = deferred<void>()
    const order: string[] = []
    const pending: Promise<unknown>[] = []

    expect(() =>
      startOperationSync(dbName, () => {
        pending.push(
          queueStatementAsync(dbName, () => {
            order.push('statement')
            return releaseStatement.promise
          }),
          queueOperationAsync(dbName, async () => {
            order.push('exclusive')
          }),
          queueStatementAsync(dbName, async () => {
            order.push('after')
          }),
        )
        expect(order).toEqual([])
        throw new Error('sync failure')
      }),
    ).toThrow('sync failure')

    expect(order).toEqual(['statement'])
    expect(() => startOperationSync(dbName, () => 1)).toThrow('busy')
    releaseStatement.resolve()
    await Promise.all(pending)
    expect(order).toEqual(['statement', 'exclusive', 'after'])
    expect(startOperationSync(dbName, () => 42)).toBe(42)
    closeDatabaseQueue(dbName)
    expect(() => getDatabaseQueue(dbName)).toThrow('not open')
    openDatabaseQueue(dbName)
    expect(startOperationSync(dbName, () => 7)).toBe(7)
  })

  it('keeps queues for different databases independent', async () => {
    openDatabaseQueue(dbName)
    openDatabaseQueue('other')
    try {
      const pending = deferred<void>()
      const first = queueOperationAsync(dbName, () => pending.promise)
      await expect(queueOperationAsync('other', async () => 7)).resolves.toBe(7)
      pending.resolve()
      await first
    } finally {
      closeDatabaseQueue('other')
    }
  })
})
