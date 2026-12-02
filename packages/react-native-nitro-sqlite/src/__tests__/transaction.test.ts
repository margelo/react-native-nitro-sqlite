jest.mock('../nitro')

import Database from 'better-sqlite3'
import { HybridNitroSQLite } from '../nitro'
import { closeDatabaseQueue, openDatabaseQueue } from '../DatabaseQueue'
import { transaction } from '../operations/transaction'
import type { Transaction } from '../types'
import { deferred, nativeRawResult, nativeResult } from './testUtils'

const dbName = 'transaction-test'

beforeEach(() => {
  jest.clearAllMocks()
  openDatabaseQueue(dbName)
  jest.mocked(HybridNitroSQLite.execute).mockReturnValue(nativeResult())
  jest.mocked(HybridNitroSQLite.executeAsync).mockResolvedValue(nativeResult())
})

afterEach(() => closeDatabaseQueue(dbName))

/** Native execute mock that fails the listed statements, e.g. "rollback failed" for ROLLBACK. */
const failOn =
  (...queries: string[]) =>
  (_name: string, query: string) => {
    if (queries.includes(query))
      throw new Error(`${query.toLowerCase()} failed`)
    return nativeResult()
  }

describe('transaction', () => {
  it('requires an open database', async () => {
    closeDatabaseQueue(dbName)
    await expect(transaction(dbName, async () => {})).rejects.toThrow(
      'not open',
    )
    openDatabaseQueue(dbName)
  })

  it('begins a normal transaction, runs queries, commits, and returns the callback result', async () => {
    const result = await transaction(dbName, async (tx) => {
      expect(tx.execute('SELECT ?', [1]).rows.length).toBe(0)
      expect((await tx.executeAsync('SELECT ?', [2])).rows.length).toBe(0)
      return 'finished'
    })

    expect(result).toBe('finished')
    expect(HybridNitroSQLite.execute).toHaveBeenNthCalledWith(
      1,
      dbName,
      'BEGIN TRANSACTION',
      undefined,
    )
    expect(HybridNitroSQLite.execute).toHaveBeenNthCalledWith(
      2,
      dbName,
      'SELECT ?',
      [1],
      true,
    )
    expect(HybridNitroSQLite.executeAsync).toHaveBeenCalledTimes(1)
    expect(HybridNitroSQLite.executeAsync).toHaveBeenCalledWith(
      dbName,
      'SELECT ?',
      [2],
      undefined,
      expect.any(Number),
      true,
    )
    expect(HybridNitroSQLite.execute).toHaveBeenLastCalledWith(
      dbName,
      'COMMIT',
      undefined,
    )
  })

  it('starts the callback after transaction() returns', async () => {
    const callback = jest.fn(async () => {})
    const pending = transaction(dbName, callback)

    expect(HybridNitroSQLite.execute).toHaveBeenCalledWith(
      dbName,
      'BEGIN TRANSACTION',
      undefined,
    )
    expect(callback).not.toHaveBeenCalled()
    await pending
    expect(callback).toHaveBeenCalledTimes(1)
  })

  it('runs raw queries inside the transaction with the same guards', async () => {
    const raw = nativeRawResult(['value'], [[1]])
    const pendingQuery = deferred<typeof raw>()
    jest.mocked(HybridNitroSQLite.executeRaw).mockReturnValue(raw)
    jest
      .mocked(HybridNitroSQLite.executeRawAsync)
      .mockReturnValue(pendingQuery.promise)

    let handle: Transaction | undefined
    await transaction(dbName, async (tx) => {
      handle = tx
      expect(tx.executeRaw('SELECT ?', [1])).toBe(raw)
      const pending = tx.executeRawAsync('SELECT ?', [2])
      expect(() => tx.executeRaw('SELECT sync')).toThrow(
        'Await all tx.executeAsync',
      )
      pendingQuery.resolve(raw)
      await expect(pending).resolves.toBe(raw)
    })

    expect(HybridNitroSQLite.executeRaw).toHaveBeenCalledWith(
      dbName,
      'SELECT ?',
      [1],
      true,
    )
    expect(HybridNitroSQLite.executeRawAsync).toHaveBeenCalledWith(
      dbName,
      'SELECT ?',
      [2],
      true,
    )
    expect(() => handle!.executeRaw('SELECT 1')).toThrow(
      'finalized transaction',
    )
    expect(() => handle!.executeRawAsync('SELECT 1')).toThrow(
      'finalized transaction',
    )
  })

  it('rejects synchronous transaction work until earlier async queries settle', async () => {
    const pendingQuery = deferred<ReturnType<typeof nativeResult>>()
    jest
      .mocked(HybridNitroSQLite.executeAsync)
      .mockImplementation((_name, query) =>
        query === 'SELECT pending'
          ? pendingQuery.promise
          : Promise.resolve(nativeResult()),
      )

    await transaction(dbName, async (tx) => {
      const pending = tx.executeAsync('SELECT pending')
      expect(() => tx.execute('SELECT sync')).toThrow(
        'Await all tx.executeAsync',
      )
      expect(() => tx.commit()).toThrow('Await all tx.executeAsync')
      expect(() => tx.rollback()).toThrow('Await all tx.executeAsync')

      pendingQuery.resolve(nativeResult())
      await pending
      expect(tx.execute('SELECT sync').rows.length).toBe(0)
    })

    expect(HybridNitroSQLite.execute).toHaveBeenLastCalledWith(
      dbName,
      'COMMIT',
      undefined,
    )
  })

  it('waits for unawaited async queries before rolling back', async () => {
    const pendingQuery = deferred<ReturnType<typeof nativeResult>>()
    const queryStarted = deferred<void>()
    jest
      .mocked(HybridNitroSQLite.executeAsync)
      .mockImplementation((_name, query) =>
        query === 'SELECT pending'
          ? pendingQuery.promise
          : Promise.resolve(nativeResult()),
      )

    const pendingTransaction = transaction(dbName, async (tx) => {
      tx.executeAsync('SELECT pending')
      queryStarted.resolve()
    })
    await queryStarted.promise
    expect(HybridNitroSQLite.execute).toHaveBeenCalledTimes(1)

    pendingQuery.resolve(nativeResult())
    await expect(pendingTransaction).rejects.toThrow(
      'Await all tx.executeAsync',
    )
    expect(HybridNitroSQLite.execute).toHaveBeenCalledTimes(2)
    expect(HybridNitroSQLite.execute).toHaveBeenLastCalledWith(
      dbName,
      'ROLLBACK',
      undefined,
    )
  })

  it('rolls back after an async query rejects', async () => {
    jest
      .mocked(HybridNitroSQLite.executeAsync)
      .mockImplementation((_name, query) =>
        query === 'SELECT failed'
          ? Promise.reject(new Error('query failed'))
          : Promise.resolve(nativeResult()),
      )

    await expect(
      transaction(dbName, async (tx) => {
        await tx.executeAsync('SELECT failed')
      }),
    ).rejects.toThrow('query failed')
    expect(HybridNitroSQLite.execute).toHaveBeenCalledWith(
      dbName,
      'ROLLBACK',
      undefined,
    )
  })

  it('starts an exclusive transaction and does not commit after an explicit commit', async () => {
    await transaction(
      dbName,
      async (tx) => {
        tx.commit()
        expect(() => tx.commit()).toThrow('finalized transaction')
        expect(() => tx.rollback()).toThrow('finalized transaction')
        expect(() => tx.execute('SELECT 1')).toThrow('finalized transaction')
        expect(() => tx.executeAsync('SELECT 1')).toThrow(
          'finalized transaction',
        )
      },
      true,
    )

    expect(HybridNitroSQLite.executeAsync).toHaveBeenCalledWith(
      dbName,
      'BEGIN EXCLUSIVE TRANSACTION',
      undefined,
      undefined,
      expect.any(Number),
    )
    expect(HybridNitroSQLite.execute).toHaveBeenCalledTimes(1)
    expect(HybridNitroSQLite.execute).toHaveBeenCalledWith(
      dbName,
      'COMMIT',
      undefined,
    )
  })

  it('does not commit after an explicit rollback', async () => {
    await transaction(dbName, async (tx) => {
      tx.rollback()
      expect(() => tx.rollback()).toThrow('finalized transaction')
    })

    expect(HybridNitroSQLite.execute).toHaveBeenCalledTimes(2)
    expect(HybridNitroSQLite.execute).toHaveBeenLastCalledWith(
      dbName,
      'ROLLBACK',
      undefined,
    )
  })

  it('rolls back when the callback fails', async () => {
    await expect(
      transaction(dbName, async () => {
        throw new Error('callback failed')
      }),
    ).rejects.toMatchObject({
      name: 'SQLiteError',
      message: 'callback failed',
    })
    expect(HybridNitroSQLite.execute).toHaveBeenCalledWith(
      dbName,
      'ROLLBACK',
      undefined,
    )
  })

  it('converts a rollback failure when handling a callback error', async () => {
    jest
      .mocked(HybridNitroSQLite.execute)
      .mockImplementation(failOn('ROLLBACK'))

    await expect(
      transaction(dbName, async () => {
        throw new Error('callback failed')
      }),
    ).rejects.toMatchObject({
      name: 'SQLiteError',
      message: 'callback failed\nRollback failed: rollback failed',
      cause: expect.any(AggregateError),
    })
  })

  it('does not roll back a transaction already committed before a callback error', async () => {
    await expect(
      transaction(dbName, async (tx) => {
        tx.commit()
        throw new Error('after commit')
      }),
    ).rejects.toThrow('after commit')
    expect(HybridNitroSQLite.execute).toHaveBeenCalledTimes(2)
  })

  it('serializes transactions behind the same queue', async () => {
    const firstMayFinish = deferred<void>()
    const order: string[] = []
    const first = transaction(dbName, async () => {
      order.push('first')
      await firstMayFinish.promise
    })
    const second = transaction(dbName, async () => {
      order.push('second')
    })

    await new Promise<void>((resolve) => setImmediate(resolve))
    expect(order).toEqual(['first'])
    firstMayFinish.resolve()
    await Promise.all([first, second])
    expect(order).toEqual(['first', 'second'])
  })
  it.each(['automatic', 'manual', 'caught manual'])(
    'rolls back a real deferred constraint after a %s commit failure',
    async (mode) => {
      const sqlite = new Database(':memory:')
      sqlite.exec(
        'PRAGMA foreign_keys = ON; CREATE TABLE Parent (id INTEGER PRIMARY KEY); CREATE TABLE Child (parentId INTEGER REFERENCES Parent(id) DEFERRABLE INITIALLY DEFERRED)',
      )
      const execute = (_name: string, query: string) => {
        try {
          sqlite.exec(query)
          return nativeResult()
        } catch (error) {
          // The addon creates errors outside Jest's realm. The native bridge
          // exposes a JavaScript Error, so mirror that boundary here.
          if (
            typeof error === 'object' &&
            error !== null &&
            'message' in error &&
            typeof error.message === 'string'
          ) {
            throw new Error(error.message, { cause: error })
          }
          throw error
        }
      }
      jest.mocked(HybridNitroSQLite.execute).mockImplementation(execute)
      jest
        .mocked(HybridNitroSQLite.executeAsync)
        .mockImplementation(async (name, query) => execute(name, query))
      try {
        await expect(
          transaction(dbName, async (tx) => {
            tx.execute('INSERT INTO Child VALUES (1)')
            if (mode === 'manual') tx.commit()
            if (mode === 'caught manual') {
              expect(() => tx.commit()).toThrow('FOREIGN KEY constraint failed')
              expect(() => tx.execute('SELECT 1')).toThrow(
                'finalized transaction',
              )
              expect(() => tx.executeAsync('SELECT 1')).toThrow(
                'finalized transaction',
              )
              expect(() => tx.commit()).toThrow('finalized transaction')
            }
          }),
        ).rejects.toThrow('FOREIGN KEY constraint failed')
        expect(sqlite.inTransaction).toBe(false)
        expect(
          sqlite.prepare('SELECT COUNT(*) AS count FROM Child').get(),
        ).toEqual({ count: 0 })
        await transaction(dbName, async (tx) => {
          tx.execute('INSERT INTO Parent VALUES (1)')
        })
        expect(sqlite.inTransaction).toBe(false)
      } finally {
        sqlite.close()
      }
    },
  )

  it('allows explicit rollback to recover a caught commit failure', async () => {
    jest
      .mocked(HybridNitroSQLite.execute)
      .mockImplementation((_name, query) => {
        if (query === 'COMMIT') throw new Error('commit failed')
        return nativeResult()
      })
    await expect(
      transaction(dbName, async (tx) => {
        expect(() => tx.commit()).toThrow('commit failed')
        tx.rollback()
        return 'recovered'
      }),
    ).resolves.toBe('recovered')
  })

  it.each([false, true])(
    'rejects a failed manual rollback even when caught: %s',
    async (caught) => {
      jest
        .mocked(HybridNitroSQLite.execute)
        .mockImplementation(failOn('ROLLBACK'))
      await expect(
        transaction(dbName, async (tx) => {
          if (caught) {
            expect(() => tx.rollback()).toThrow('rollback failed')
            return
          }
          tx.rollback()
        }),
      ).rejects.toThrow('rollback failed')
      expect(HybridNitroSQLite.execute).toHaveBeenCalledTimes(2)
    },
  )

  it('preserves commit and rollback errors in order', async () => {
    jest
      .mocked(HybridNitroSQLite.execute)
      .mockImplementation(failOn('COMMIT', 'ROLLBACK'))
    await expect(transaction(dbName, async () => {})).rejects.toMatchObject({
      message: 'commit failed\nRollback failed: rollback failed',
      cause: {
        errors: [
          expect.objectContaining({ message: 'commit failed' }),
          expect.objectContaining({ message: 'rollback failed' }),
        ],
      },
    })
  })

  it('preserves both errors when manual rollback after a failed commit also fails', async () => {
    jest
      .mocked(HybridNitroSQLite.execute)
      .mockImplementation(failOn('COMMIT', 'ROLLBACK'))
    await expect(
      transaction(dbName, async (tx) => {
        expect(() => tx.commit()).toThrow('commit failed')
        expect(() => tx.rollback()).toThrow('rollback failed')
      }),
    ).rejects.toMatchObject({
      message: 'commit failed\nRollback failed: rollback failed',
      cause: {
        errors: [
          expect.objectContaining({ message: 'commit failed' }),
          expect.objectContaining({ message: 'rollback failed' }),
        ],
      },
    })
    expect(HybridNitroSQLite.execute).toHaveBeenCalledTimes(3)
  })

  it('does not roll back when BEGIN fails', async () => {
    jest
      .mocked(HybridNitroSQLite.execute)
      .mockImplementation(failOn('BEGIN TRANSACTION'))
    const callback = jest.fn()
    await expect(transaction(dbName, callback)).rejects.toThrow(
      'begin transaction failed',
    )
    expect(callback).not.toHaveBeenCalled()
    expect(HybridNitroSQLite.execute).toHaveBeenCalledTimes(1)
  })

  it('does not roll back when BEGIN EXCLUSIVE fails', async () => {
    jest
      .mocked(HybridNitroSQLite.executeAsync)
      .mockRejectedValue(new Error('begin failed'))
    const callback = jest.fn()
    await expect(transaction(dbName, callback, true)).rejects.toThrow(
      'begin failed',
    )
    expect(callback).not.toHaveBeenCalled()
    expect(HybridNitroSQLite.execute).not.toHaveBeenCalled()
  })
})
