jest.mock('../nitro')

import Database from 'better-sqlite3'
import { HybridNitroSQLite } from '../nitro'
import { closeDatabaseQueue, openDatabaseQueue } from '../DatabaseQueue'
import { executeManaged, executeAsyncManaged } from '../operations/execute'
import { transaction } from '../operations/transaction'
import { open, resetAllDatabases } from '../mock'
import { asLazyQueryResult, executeQuery, executeRawQuery } from '../mock/query'
import type { Transaction } from '../types'
import type { NitroSQLiteConnection } from '../index'

const name = 'transaction-integrity'
type Connection = Pick<
  NitroSQLiteConnection,
  'execute' | 'executeAsync' | 'transaction'
>
const methods = [
  'execute',
  'executeRaw',
  'executeAsync',
  'executeRawAsync',
  'executeLazy',
  'executeLazyAsync',
] as const

for (const owner of ['native', 'mock']) {
  describe(`${owner} transaction integrity with real SQLite`, () => {
    let connection: Connection
    let sqlite: Database.Database | undefined

    beforeEach(() => {
      if (owner === 'mock') {
        connection = open({ name })
      } else {
        const database = new Database(':memory:')
        sqlite = database
        openDatabaseQueue(name)
        const execute = <Result>(
          run: () => Result,
          requireTransaction?: boolean,
        ): Result => {
          if (requireTransaction && !database.inTransaction)
            throw new Error('SQLite ended the transaction')
          try {
            return run()
          } catch (error) {
            // Match the native bridge's Error realm for SQLiteError normalization.
            if (
              typeof error === 'object' &&
              error !== null &&
              'message' in error
            ) {
              throw new Error(String(error.message), { cause: error })
            }
            throw error
          }
        }
        let tail: Promise<unknown> = Promise.resolve()
        const enqueue = <Result>(run: () => Result): Promise<Result> => {
          const operation = tail.then(run)
          tail = operation.catch(() => undefined)
          return operation
        }
        jest
          .mocked(HybridNitroSQLite.execute)
          .mockImplementation((_name, query, params, required) =>
            execute(() => executeQuery(database, query, params), required),
          )
        jest
          .mocked(HybridNitroSQLite.executeRaw)
          .mockImplementation((_name, query, params, required) =>
            execute(() => executeRawQuery(database, query, params), required),
          )
        jest
          .mocked(HybridNitroSQLite.executeAsync)
          .mockImplementation(
            (_name, query, params, _rows, _batchId, required) =>
              enqueue(() =>
                execute(() => executeQuery(database, query, params), required),
              ),
          )
        jest
          .mocked(HybridNitroSQLite.executeRawAsync)
          .mockImplementation((_name, query, params, required) =>
            enqueue(() =>
              execute(() => executeRawQuery(database, query, params), required),
            ),
          )
        jest
          .mocked(HybridNitroSQLite.executeLazy)
          .mockImplementation((_name, query, params, required) =>
            execute(
              () => asLazyQueryResult(executeQuery(database, query, params)),
              required,
            ),
          )
        jest
          .mocked(HybridNitroSQLite.executeLazyAsync)
          .mockImplementation((_name, query, params, required) =>
            enqueue(() =>
              execute(
                () => asLazyQueryResult(executeQuery(database, query, params)),
                required,
              ),
            ),
          )
        connection = {
          execute: (query, params) => executeManaged(name, query, params),
          executeAsync: (query, params) =>
            executeAsyncManaged(name, query, params),
          transaction: (callback) => transaction(name, callback),
        }
      }
      connection.execute('CREATE TABLE items (id INTEGER PRIMARY KEY)')
    })

    afterEach(() => {
      if (sqlite) {
        sqlite.close()
        sqlite = undefined
        closeDatabaseQueue(name)
      }
      resetAllDatabases()
      jest.resetAllMocks()
    })

    it.each(methods)(
      'rejects %s writes and savepoints after implicit rollback',
      async (method) => {
        await expect(
          connection.transaction(async (tx) => {
            tx.execute('INSERT INTO items VALUES (1)')
            await expect(
              Promise.resolve().then(async () => {
                await tx[method]('INSERT OR ROLLBACK INTO items VALUES (1)')
              }),
            ).rejects.toThrow()
            for (const query of [
              'SAVEPOINT child',
              'INSERT INTO items VALUES (2)',
            ]) {
              await expect(
                Promise.resolve().then(async () => {
                  await tx[method](query)
                }),
              ).rejects.toThrow('ended the transaction')
            }
          }),
        ).rejects.toThrow()
        expect(connection.execute('SELECT * FROM items').results).toEqual([])
      },
    )

    it.each(['executeAsync', 'executeRawAsync', 'executeLazyAsync'] as const)(
      'checks queued %s calls when they execute and releases the queue for retries',
      async (method) => {
        let saved: Transaction | undefined
        const failed = connection.transaction(async (tx) => {
          saved = tx
          tx.execute('INSERT INTO items VALUES (1)')
          const outcomes = await Promise.allSettled([
            tx[method]('INSERT OR ROLLBACK INTO items VALUES (1)'),
            tx[method]('SAVEPOINT child'),
            tx[method]('INSERT INTO items VALUES (2)'),
          ])
          expect(outcomes.map((outcome) => outcome.status)).toEqual([
            'rejected',
            'rejected',
            'rejected',
          ])
        })
        const failedResult = failed.catch((error: unknown) => error)
        const order: number[] = []
        const next = connection.transaction(async (tx) => {
          order.push(1)
          tx.execute('INSERT INTO items VALUES (3)')
        })
        const queuedWrite = connection
          .executeAsync('INSERT INTO items VALUES (4)')
          .then(() => {
            order.push(2)
          })
        await failedResult
        await Promise.all([next, queuedWrite])
        if (!saved) throw new Error('Expected transaction handle')
        await expect(
          Promise.resolve().then(async () => {
            await saved?.[method]('INSERT INTO items VALUES (5)')
          }),
        ).rejects.toThrow()
        expect(order).toEqual([1, 2])
        expect(
          connection.execute('SELECT * FROM items ORDER BY id').results,
        ).toEqual([{ id: 3 }, { id: 4 }])
      },
    )

    it.each(methods)(
      'allows %s recovery after ABORT and manual transaction finalization',
      async (method) => {
        await connection.transaction(async (tx) => {
          tx.execute('INSERT INTO items VALUES (1)')
          await expect(
            Promise.resolve().then(async () => {
              await tx[method]('INSERT OR ABORT INTO items VALUES (1)')
            }),
          ).rejects.toThrow()
          await tx[method]('SAVEPOINT child')
          await tx[method]('INSERT INTO items VALUES (2)')
          await tx[method]('SAVEPOINT grandchild')
          await tx[method]('INSERT INTO items VALUES (3)')
          await tx[method]('ROLLBACK TO grandchild')
          await tx[method]('RELEASE grandchild')
          await tx[method]('RELEASE child')
          tx.commit()
        })
        await connection.transaction(async (tx) => {
          tx.execute('INSERT INTO items VALUES (3)')
          tx.rollback()
        })
        connection.execute('BEGIN')
        connection.execute('INSERT INTO items VALUES (4)')
        connection.execute('ROLLBACK')
        expect(
          connection.execute('SELECT * FROM items ORDER BY id').results,
        ).toEqual([{ id: 1 }, { id: 2 }])
      },
    )
  })
}
