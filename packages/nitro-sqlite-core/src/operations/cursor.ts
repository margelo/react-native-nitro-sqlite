import SQLiteError from '../SQLiteError'
import { callNativeAsync } from '../nativePromise'
import { HybridNitroSQLite } from '../nitro'
import type {
  QueryCursor,
  QueryCursorOptions,
  QueryCursorPage,
  QueryResultRow,
} from '../types'

export async function openManagedCursor<Row extends QueryResultRow>(
  connectionId: string,
  query: string,
  options?: QueryCursorOptions,
  encryptionKey?: string,
): Promise<QueryCursor<Row>> {
  const cursor = await callNativeAsync(() =>
    HybridNitroSQLite.openCursor(
      connectionId,
      query,
      options?.pageSize ?? 256,
      options?.params,
      encryptionKey,
    ),
  )

  let hasPendingPage = false
  return {
    async readPage() {
      if (hasPendingPage) {
        throw new SQLiteError('A cursor page is already pending')
      }
      hasPendingPage = true
      try {
        const page = await callNativeAsync(() => cursor.readPage())
        // The caller supplies Row from the selected columns, as with executeAsync.
        return page as unknown as QueryCursorPage<Row>
      } finally {
        hasPendingPage = false
      }
    },
    close: () => callNativeAsync(() => cursor.close()),
  }
}
