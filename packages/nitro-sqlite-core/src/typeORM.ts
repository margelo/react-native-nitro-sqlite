//   _________     _______  ______ ____  _____  __  __            _____ _____
//  |__   __\ \   / /  __ \|  ____/ __ \|  __ \|  \/  |     /\   |  __ \_   _|
//     | |   \ \_/ /| |__) | |__ | |  | | |__) | \  / |    /  \  | |__) || |
//     | |    \   / |  ___/|  __|| |  | |  _  /| |\/| |   / /\ \ |  ___/ | |
//     | |     | |  | |    | |___| |__| | | \ \| |  | |  / ____ \| |    _| |_
//     |_|     |_|  |_|    |______\____/|_|  \_\_|  |_| /_/    \_\_|   |_____|

import type {
  Transaction,
  SQLiteQueryParams,
  QueryResultRow,
  QueryResult,
} from './types'
import * as Operations from './operations/session'

/**
 * Callback-oriented connection returned to TypeORM.
 * Destroy the owning DataSource to close the connection.
 * @deprecated Import from `react-native-nitro-sqlite-typeorm` on React Native or
 * `nitro-sqlite-typeorm` on NitroUI instead.
 */
export interface TypeOrmConnection {
  /**
   * Execute SQL asynchronously on the managed connection.
   * @param sql SQL statement to execute.
   * @param params Positional values, or `undefined` when SQL has no parameters.
   * @param okExecute Receives the typed query result after successful execution.
   * @param failExecute Receives the caught failure value. The string annotation
   * preserves the legacy signature; actual failures can be Error objects.
   * @returns A promise that settles after the corresponding callback runs.
   */
  executeSql: <RowData extends QueryResultRow = never>(
    sql: string,
    params: SQLiteQueryParams | undefined,
    okExecute: (res: QueryResult<RowData>) => void,
    failExecute: (msg: string) => void,
  ) => Promise<void>
  /**
   * Run TypeORM work in Nitro SQLite's managed transaction queue.
   * @param fn Receives the active transaction. Await all work inside it.
   * @returns A promise that resolves after commit, or rejects after rollback
   * when the callback or a transaction operation fails.
   */
  transaction: (fn: (tx: Transaction) => Promise<void>) => Promise<void>
  /**
   * Close the underlying database connection synchronously.
   * @param okClose Called after the connection closes.
   * @param failClose Receives a close failure, including active transaction errors.
   * @returns Nothing. TypeORM calls this method during `DataSource.destroy()`.
   */
  close: (okClose: () => void, failClose: (e: unknown) => void) => void
  /**
   * Attach another database to this connection synchronously.
   * @param dbNameToAttach Database file name to attach.
   * @param alias Schema alias used to qualify attached tables.
   * @param location Relative directory, or `undefined` for the default directory.
   * @param callback Called after the database attaches.
   * @throws The SQLite error when attachment fails. The callback is not called.
   */
  attach: (
    dbNameToAttach: string,
    alias: string,
    location: string | undefined,
    callback: () => void,
  ) => void
  /**
   * Detach an attached database from this connection synchronously.
   * @param alias Attached schema alias to detach.
   * @param callback Called after the database detaches.
   * @throws The SQLite error when detachment fails. The callback is not called.
   */
  detach: (alias: string, callback: () => void) => void
}

/**
 * Adapter for TypeORM's `react-native` driver on React Native and NitroUI.
 * `openDatabase` reports success or failure through callbacks and returns the
 * connection on success, or `null` when opening fails. This implementation does
 * not import TypeORM; applications install TypeORM explicitly.
 * @deprecated Import from `react-native-nitro-sqlite-typeorm` on React Native or
 * `nitro-sqlite-typeorm` on NitroUI instead.
 */
export const typeORMDriver = {
  /** Open a database for TypeORM.
   * @param options Database name, optional relative directory, and optional SEE key.
   * @param ok Receives the adapter connection on success.
   * @param fail Receives the caught opening error on failure. The legacy string
   * signature does not convert Error objects to strings.
   * @returns The callback connection after `ok` runs, or `null` after `fail` runs.
   * A supplied encryption key requires a licensed SEE build; without SEE the
   * failure callback receives `EncryptionNotEnabled`.
   */
  openDatabase: (
    options: {
      /** Database file name. */
      name: string
      /** Directory relative to the platform database directory. */
      location?: string
      /**
       * Key for a licensed SQLite SEE build. Without SEE, a supplied key fails
       * with `EncryptionNotEnabled`. An existing plaintext file is rejected.
       */
      encryptionKey?: string
    },
    ok: (db: TypeOrmConnection) => void,
    fail: (msg: string) => void,
  ): TypeOrmConnection | null => {
    try {
      const db = Operations.open(options)

      const connection: TypeOrmConnection = {
        executeSql: async <RowData extends QueryResultRow = never>(
          sql: string,
          params: SQLiteQueryParams | undefined,
          okExecute: (res: QueryResult<RowData>) => void,
          failExecute: (msg: string) => void,
        ) => {
          try {
            const result = await db.executeAsync<RowData>(sql, params)
            okExecute(result)
          } catch (e: unknown) {
            failExecute(e as string)
          }
        },
        transaction: (
          fn: (tx: Transaction) => Promise<void>,
        ): Promise<void> => {
          return db.transaction(fn)
        },
        close: (okClose: () => void, failClose: (e: unknown) => void) => {
          try {
            db.close()
            okClose()
          } catch (e) {
            failClose(e)
          }
        },
        attach: (
          dbNameToAttach: string,
          alias: string,
          location: string | undefined,
          callback: () => void,
        ) => {
          db.attach(dbNameToAttach, alias, location)
          callback()
        },
        detach: (alias: string, callback: () => void) => {
          db.detach(alias)
          callback()
        },
      }

      ok(connection)

      return connection
    } catch (e: unknown) {
      fail(e as string)

      return null
    }
  },
}
