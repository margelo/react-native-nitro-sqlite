jest.mock('../nitro')

import { NitroSQLite } from '../index'
import { HybridNitroSQLite } from '../nitro'
import { SQLiteExceptionType } from '../errors'
import type { ReadCancellation } from '../specs/ReadCancellation.nitro'
import { deferred, nativeRawResult, nativeResult } from './testUtils'

const dbName = 'read-cancellation'
const query = 'SELECT 1 AS value'
const cancelled = { type: SQLiteExceptionType.OperationCancelled }
let deliverRowBatch:
  | Parameters<typeof HybridNitroSQLite.setRowBatchHandler>[0]
  | undefined
jest
  .mocked(HybridNitroSQLite.setRowBatchHandler)
  .mockImplementation((handler) => {
    deliverRowBatch = handler
  })

function mockCancellation(): ReadCancellation {
  return {
    name: 'ReadCancellation',
    toString: () => 'ReadCancellation',
    equals: () => false,
    dispose: jest.fn(),
    cancel: jest.fn(),
  }
}

beforeEach(() => {
  jest.clearAllMocks()
  jest.mocked(HybridNitroSQLite.execute).mockReturnValue(nativeResult())
  jest.mocked(HybridNitroSQLite.executeAsync).mockResolvedValue(nativeResult())
  jest
    .mocked(HybridNitroSQLite.executeRawAsync)
    .mockResolvedValue(nativeRawResult(['value'], [[1]]))
  jest
    .mocked(HybridNitroSQLite.createReadCancellation)
    .mockImplementation(mockCancellation)
})

it('rejects a pre-aborted read before native work, with or without a managed connection', async () => {
  const controller = new AbortController()
  const reason = new Error('search replaced')
  controller.abort(reason)
  const options = { signal: controller.signal }

  await expect(
    NitroSQLite.executeAsync(dbName, query, undefined, options),
  ).rejects.toMatchObject({ ...cancelled, cause: reason })
  const db = NitroSQLite.open({ name: dbName })
  await expect(
    db.executeRawAsync(query, undefined, options),
  ).rejects.toMatchObject({ ...cancelled, cause: reason })
  expect(HybridNitroSQLite.createReadCancellation).not.toHaveBeenCalled()
  expect(HybridNitroSQLite.executeAsync).not.toHaveBeenCalled()
  expect(HybridNitroSQLite.executeRawAsync).not.toHaveBeenCalled()
  db.close()
})

it('removes a JS-queued read and rejects while the transaction is still open', async () => {
  const db = NitroSQLite.open({ name: dbName })
  const started = deferred<void>()
  const release = deferred<void>()
  const transaction = db.transaction(async () => {
    started.resolve()
    await release.promise
  })
  await started.promise

  const controller = new AbortController()
  const pending = NitroSQLite.executeAsync(dbName, query, undefined, {
    signal: controller.signal,
  })
  const reason = { requestId: 7 }
  controller.abort(reason)
  try {
    await expect(pending).rejects.toMatchObject({ ...cancelled, cause: reason })
    expect(HybridNitroSQLite.createReadCancellation).not.toHaveBeenCalled()
    expect(HybridNitroSQLite.executeAsync).not.toHaveBeenCalled()
  } finally {
    release.resolve()
    await transaction
  }
  await expect(db.executeAsync(query)).resolves.toMatchObject({
    rows: { length: 0 },
  })
  db.close()
})

it('does not submit a read aborted by the preceding admission in the same drain', async () => {
  const db = NitroSQLite.open({ name: dbName })
  const started = deferred<void>()
  const release = deferred<void>()
  const transaction = db.transaction(async () => {
    started.resolve()
    await release.promise
  })
  await started.promise

  const controller = new AbortController()
  jest
    .mocked(HybridNitroSQLite.executeAsync)
    .mockImplementationOnce(async () => {
      controller.abort()
      return nativeResult()
    })
  const first = db.executeAsync(query)
  const second = db.executeAsync(query, undefined, {
    signal: controller.signal,
  })
  release.resolve()
  await expect(second).rejects.toMatchObject(cancelled)
  await Promise.all([transaction, first])
  expect(HybridNitroSQLite.createReadCancellation).not.toHaveBeenCalled()
  expect(HybridNitroSQLite.executeAsync).toHaveBeenCalledTimes(1)
  db.close()
})

it('passes the abort to the exact native token and detaches once the read rejects', async () => {
  const db = NitroSQLite.open({ name: dbName })
  const controller = new AbortController()
  const result = deferred<ReturnType<typeof nativeRawResult>>()
  const token = mockCancellation()
  const removeListener = jest.spyOn(controller.signal, 'removeEventListener')
  jest
    .mocked(HybridNitroSQLite.createReadCancellation)
    .mockReturnValueOnce(token)
  jest
    .mocked(HybridNitroSQLite.executeRawAsync)
    .mockReturnValueOnce(result.promise)

  const pending = db.executeRawAsync(query, undefined, {
    signal: controller.signal,
  })
  const reason = new Error('deadline exceeded')
  reason.name = 'TimeoutError'
  controller.abort(reason)
  expect(HybridNitroSQLite.executeRawAsync).toHaveBeenCalledWith(
    dbName,
    query,
    undefined,
    token,
  )
  expect(token.cancel).toHaveBeenCalledTimes(1)
  result.reject(
    new Error(
      '[NativeNitroSQLiteException][OperationCancelled] SQLite read was cancelled',
    ),
  )
  await expect(pending).rejects.toMatchObject({ ...cancelled, cause: reason })
  expect(removeListener).toHaveBeenCalledWith('abort', expect.any(Function))
  await expect(db.executeRawAsync(query)).resolves.toMatchObject({
    rows: [[1]],
  })
  db.close()
})

it('removes a completed read listener before a late abort', async () => {
  const controller = new AbortController()
  const token = mockCancellation()
  jest
    .mocked(HybridNitroSQLite.createReadCancellation)
    .mockReturnValueOnce(token)
  await NitroSQLite.executeRawAsync(dbName, query, undefined, {
    signal: controller.signal,
  })
  controller.abort()
  expect(token.cancel).not.toHaveBeenCalled()
})

it('discards row batches delivered after a cancelled query rejects', async () => {
  const controller = new AbortController()
  const nativeResultPending = deferred<ReturnType<typeof nativeResult>>()
  const token = mockCancellation()
  jest
    .mocked(HybridNitroSQLite.createReadCancellation)
    .mockReturnValueOnce(token)
  jest
    .mocked(HybridNitroSQLite.executeAsync)
    .mockReturnValueOnce(nativeResultPending.promise)
  const pending = NitroSQLite.executeAsync(dbName, query, undefined, {
    signal: controller.signal,
  })
  const rowBatchId = jest.mocked(HybridNitroSQLite.executeAsync).mock
    .lastCall?.[4]
  expect(rowBatchId).toEqual(expect.any(Number))
  if (rowBatchId === undefined || deliverRowBatch === undefined)
    throw new Error('Expected a row batch handler')
  deliverRowBatch(rowBatchId, [{ value: 1 }])
  controller.abort()
  nativeResultPending.reject(
    '[NativeNitroSQLiteException][OperationCancelled] SQLite read was cancelled',
  )
  await expect(pending).rejects.toMatchObject(cancelled)
  deliverRowBatch(rowBatchId, [{ value: 2 }])
  await expect(NitroSQLite.executeAsync(dbName, query)).resolves.toMatchObject({
    results: [],
  })
})

it('releases the listener when the bridge throws while submitting', async () => {
  const controller = new AbortController()
  const token = mockCancellation()
  jest
    .mocked(HybridNitroSQLite.createReadCancellation)
    .mockReturnValueOnce(token)
  jest.mocked(HybridNitroSQLite.executeRawAsync).mockImplementationOnce(() => {
    throw new Error('native call failed')
  })
  await expect(
    NitroSQLite.executeRawAsync(dbName, query, undefined, {
      signal: controller.signal,
    }),
  ).rejects.toThrow('native call failed')
  controller.abort()
  expect(token.cancel).not.toHaveBeenCalled()
})

it('does not silently drop a signal on an older native build', async () => {
  const factory = HybridNitroSQLite.createReadCancellation
  Object.defineProperty(HybridNitroSQLite, 'createReadCancellation', {
    value: undefined,
  })
  try {
    const signal = new AbortController().signal
    await expect(
      NitroSQLite.executeAsync(dbName, query, undefined, { signal }),
    ).rejects.toThrow('newer Nitro SQLite native build')
  } finally {
    Object.defineProperty(HybridNitroSQLite, 'createReadCancellation', {
      value: factory,
    })
  }
})

it('preserves a native failure if completion beats an abort', async () => {
  const controller = new AbortController()
  const result = deferred<ReturnType<typeof nativeRawResult>>()
  jest
    .mocked(HybridNitroSQLite.executeRawAsync)
    .mockReturnValueOnce(result.promise)
  const pending = NitroSQLite.executeRawAsync(dbName, query, undefined, {
    signal: controller.signal,
  })
  controller.abort(new Error('late abort'))
  result.reject(
    new Error('[NativeNitroSQLiteException][SqlExecutionError] invalid SQL'),
  )
  await expect(pending).rejects.toMatchObject({
    type: 'SqlExecutionError',
    cause: undefined,
  })
})
