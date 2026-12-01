jest.mock('../nitro')

import NitroSQLiteError from '../NitroSQLiteError'
import { HybridNitroSQLite } from '../nitro'
import { executeLazy, executeLazyAsync } from '../operations/executeLazy'
import { open } from '../operations/session'
import { deferred, nativeLazyResult, nativeResult } from './testUtils'

const dbName = 'lazy-queries'
const query = 'SELECT ? AS value'

beforeEach(() => jest.resetAllMocks())

it('returns the native rows untouched from the name-based helpers', async () => {
  const native = nativeLazyResult(7)
  jest.mocked(HybridNitroSQLite.executeLazy).mockReturnValue(native)
  jest.mocked(HybridNitroSQLite.executeLazyAsync).mockResolvedValue(native)

  expect(executeLazy(dbName, query, [7])).toBe(native)
  expect(await executeLazyAsync(dbName, query, [7])).toBe(native)
  expect(HybridNitroSQLite.executeLazy).toHaveBeenCalledWith(dbName, query, [7])
  expect(HybridNitroSQLite.executeLazyAsync).toHaveBeenCalledWith(
    dbName,
    query,
    [7],
  )
  expect(native.rows.item).not.toHaveBeenCalled()
  expect(native.rows.toArray).not.toHaveBeenCalled()
})

it('keeps managed lazy queries queued and returns their unmaterialized results', async () => {
  const native = nativeLazyResult(7)
  const pendingResult = deferred<typeof native>()
  jest.mocked(HybridNitroSQLite.executeLazy).mockReturnValue(native)
  jest.mocked(HybridNitroSQLite.executeLazyAsync).mockResolvedValue(native)
  jest
    .mocked(HybridNitroSQLite.executeLazyAsync)
    .mockReturnValueOnce(pendingResult.promise)
  const db = open({ name: dbName })

  try {
    const pending = executeLazyAsync(dbName, query, [7])
    expect(() => executeLazy(dbName, query, [7])).toThrow('busy')
    pendingResult.resolve(native)
    await expect(pending).resolves.toBe(native)
    expect(executeLazy(dbName, query, [7])).toBe(native)
    expect(db.executeLazy(query, [7])).toBe(native)
    await expect(db.executeLazyAsync(query, [7])).resolves.toBe(native)
    expect(native.rows.item).not.toHaveBeenCalled()
  } finally {
    db.close()
  }
})

it('uses the native transaction connection for lazy queries', async () => {
  const native = nativeLazyResult(7)
  jest
    .mocked(HybridNitroSQLite.execute)
    .mockImplementation(() => nativeResult())
  jest.mocked(HybridNitroSQLite.executeLazy).mockReturnValue(native)
  jest.mocked(HybridNitroSQLite.executeLazyAsync).mockResolvedValue(native)
  const db = open({ name: dbName })

  try {
    await db.transaction(async (tx) => {
      expect(tx.executeLazy(query, [7])).toBe(native)
      const pending = tx.executeLazyAsync(query, [7])
      expect(() => tx.executeLazy(query, [7])).toThrow(
        'while async queries are pending',
      )
      for (const finalize of [tx.commit, tx.rollback]) {
        expect(finalize).toThrow('tx.executeLazyAsync')
      }
      await expect(pending).resolves.toBe(native)
    })
  } finally {
    db.close()
  }
})

it('normalizes native errors from lazy queries', async () => {
  jest.mocked(HybridNitroSQLite.executeLazy).mockImplementation(() => {
    throw new Error('invalid SQL')
  })
  jest
    .mocked(HybridNitroSQLite.executeLazyAsync)
    .mockRejectedValue('invalid SQL')

  expect(() => executeLazy(dbName, query)).toThrow(NitroSQLiteError)
  await expect(executeLazyAsync(dbName, query)).rejects.toMatchObject({
    name: 'NitroSQLiteError',
    message: 'invalid SQL',
  })
})
