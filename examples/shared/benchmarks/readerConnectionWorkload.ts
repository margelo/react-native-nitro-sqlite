import type { Connection } from '@example-sqlite/core'
import { createSqlChatClient } from './chatCases'
import {
  createChatDatabase,
  EDITED_MESSAGES,
  NEW_MESSAGES,
  restoreSeedCommands,
  SEEDED_MESSAGES,
  seededUnreadCount,
  syncPayload,
} from './chatData'
import { assertBenchmark, disposeBenchmarkDatabase } from './database'

export const readerWorkloadNames = [
  'inbox-and-pages',
  'history-search',
] as const
export type ReaderWorkloadName = (typeof readerWorkloadNames)[number]

type ReadQuery = (db: Connection) => Promise<unknown[]>

export interface ReaderWorkload {
  kind: ReaderWorkloadName
  databaseName: string
  writer: Connection
  walPath: string
  bursts: ReadQuery[][]
  write(): Promise<void>
  reset(): void
  verify(reads: unknown[][]): void
  dispose(): void
}

export async function createReaderWorkload(
  workload: ReaderWorkloadName,
): Promise<ReaderWorkload> {
  const databaseName = `benchmark_reader_connections_${workload}`
  const writer = await createChatDatabase(databaseName)

  try {
    const file = writer
      .execute<{ name: string; file: string }>('PRAGMA database_list')
      .rows._array.find((row) => row.name === 'main')?.file
    assertBenchmark(!!file, 'Could not locate the benchmark database file')

    const payload = syncPayload()
    const restore = restoreSeedCommands(payload)
    const write = () => createSqlChatClient(writer).sync(payload)
    const bursts = createReadBursts(workload)
    const queries = bursts.flat()

    function reset() {
      writer.executeBatch(restore)
      const checkpoint = writer
        .execute<{
          busy: number
          log: number
        }>('PRAGMA wal_checkpoint(TRUNCATE)')
        .rows.item(0)
      assertBenchmark(
        checkpoint?.busy === 0 && checkpoint.log === 0,
        'Could not reset the benchmark WAL',
      )
    }

    const before = await captureSnapshot(writer, queries)
    await write()
    const after = await captureSnapshot(writer, queries)
    reset()

    return {
      kind: workload,
      databaseName,
      writer,
      walPath: `${file}-wal`,
      bursts,
      write,
      reset,
      verify: (reads) => {
        assertBenchmark(reads.length === queries.length, 'Missing chat reads')
        for (const [index, rows] of reads.entries()) {
          const snapshot = JSON.stringify(rows)
          assertBenchmark(
            snapshot === before[index] || snapshot === after[index],
            `Chat read ${index + 1} did not match a committed snapshot`,
          )
        }
        verifySync(writer)
      },
      dispose: () => disposeBenchmarkDatabase(writer),
    }
  } catch (error) {
    try {
      disposeBenchmarkDatabase(writer)
    } catch (cleanupError) {
      throw new AggregateError([error, cleanupError], 'Reader setup failed', {
        cause: error,
      })
    }
    throw error
  }
}

function createReadBursts(workload: ReaderWorkloadName): ReadQuery[][] {
  const terms = ['tomorrow', 'café', 'meeting', 'tonight', 'link']
  return terms.map((term, index) => [
    workload === 'history-search'
      ? (db) => searchHistory(db, term)
      : (db) => createSqlChatClient(db).inbox(),
    (db) => createSqlChatClient(db).page(index + 1, Number.MAX_SAFE_INTEGER),
    (db) => createSqlChatClient(db).page(index + 21, Number.MAX_SAFE_INTEGER),
    (db) => createSqlChatClient(db).page(index + 41, Number.MAX_SAFE_INTEGER),
  ])
}

async function searchHistory(
  db: Connection,
  term: string,
): Promise<unknown[]> {
  const result = await db.executeAsync(
    `SELECT m.id, m.body, m.sent_at, u.name AS authorName
     FROM messages m JOIN users u ON u.id = m.author_id
     WHERE m.body LIKE ?
     ORDER BY m.sent_at DESC, m.id DESC LIMIT 200`,
    [`%${term}%`],
  )
  return result.rows._array
}

async function captureSnapshot(
  db: Connection,
  queries: ReadQuery[],
): Promise<string[]> {
  const snapshot: string[] = []
  for (const query of queries) {
    const rows = await query(db)
    assertBenchmark(rows.length > 0, 'Chat query returned no fixture rows')
    snapshot.push(JSON.stringify(rows))
  }
  return snapshot
}

function verifySync(db: Connection): void {
  const row = db
    .execute<{ messages: number; edited: number; unread: number }>(
      `SELECT (SELECT COUNT(*) FROM messages) AS messages,
        (SELECT COUNT(*) FROM messages WHERE edited_at IS NOT NULL) AS edited,
        (SELECT SUM(unread_count) FROM conversations) AS unread`,
    )
    .rows.item(0)
  assertBenchmark(
    row?.messages === SEEDED_MESSAGES + NEW_MESSAGES &&
      row.edited === EDITED_MESSAGES &&
      row.unread === seededUnreadCount() + NEW_MESSAGES,
    'Unexpected message, edit, or unread count after chat sync',
  )
}
