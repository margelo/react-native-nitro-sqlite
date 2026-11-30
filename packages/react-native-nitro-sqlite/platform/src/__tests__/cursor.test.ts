jest.mock('../nitro')

import { closeDatabaseQueue, isDatabaseOpen } from '../DatabaseQueue'
import { HybridNitroSQLite } from '../nitro'
import { open } from '../operations/session'
import type {
  NitroSQLiteCursor,
  NitroSQLiteCursorPage,
} from '../specs/NitroSQLiteCursor.nitro'
import { deferred } from './testUtils'

const name = 'cursor-test'
const query = 'SELECT ? AS value'

beforeEach(() => {
  jest.clearAllMocks()
})

afterEach(() => {
  if (isDatabaseOpen(name)) closeDatabaseQueue(name)
})

function mockCursor() {
  return {
    name: 'NitroSQLiteCursor',
    toString: () => 'NitroSQLiteCursor',
    equals: () => false,
    dispose: jest.fn(),
    readPage: jest.fn<Promise<NitroSQLiteCursorPage>, []>(),
    close: jest.fn(async () => {}),
  } satisfies NitroSQLiteCursor
}

it('opens a cursor with its independent connection ID, options, and key', async () => {
  jest.mocked(HybridNitroSQLite.openConnection).mockReturnValueOnce('reader-id')
  const native = mockCursor()
  jest.mocked(HybridNitroSQLite.openCursor).mockResolvedValueOnce(native)
  const db = open({ name, connection: 'independent', encryptionKey: 'key' })

  const cursor = await db.openCursor(query, { pageSize: 2, params: [7] })
  expect(HybridNitroSQLite.openCursor).toHaveBeenCalledWith(
    'reader-id',
    query,
    2,
    [7],
    'key',
  )
  await cursor.close()
  expect(native.close).toHaveBeenCalledTimes(1)
  db.close()
})

it('waits for the pending page before allowing another read', async () => {
  const native = mockCursor()
  jest.mocked(HybridNitroSQLite.openCursor).mockResolvedValueOnce(native)
  const db = open({ name })
  const cursor = await db.openCursor<{ value: number }>(query)
  expect(HybridNitroSQLite.openCursor).toHaveBeenCalledWith(
    name,
    query,
    256,
    undefined,
    undefined,
  )
  const pending = deferred<NitroSQLiteCursorPage>()
  native.readPage.mockReturnValueOnce(pending.promise)

  const firstPage = cursor.readPage()
  await expect(cursor.readPage()).rejects.toMatchObject({
    name: 'NitroSQLiteError',
    message: 'A cursor page is already pending',
  })
  expect(native.readPage).toHaveBeenCalledTimes(1)
  const page = { rows: [{ value: 1 }], columns: [], done: false }
  pending.resolve(page)
  await expect(firstPage).resolves.toEqual(page)

  native.readPage.mockRejectedValueOnce('read failed')
  await expect(cursor.readPage()).rejects.toMatchObject({
    name: 'NitroSQLiteError',
    message: 'read failed',
  })
  await cursor.close()
  db.close()
})

it('rejects opening on a closed or replaced source', async () => {
  const db = open({ name })
  db.close()
  await expect(db.openCursor(query)).rejects.toMatchObject({
    name: 'NitroSQLiteError',
  })
  const replacement = open({ name })
  await expect(db.openCursor(query)).rejects.toMatchObject({
    name: 'NitroSQLiteError',
  })
  expect(HybridNitroSQLite.openCursor).not.toHaveBeenCalled()
  replacement.close()
})
