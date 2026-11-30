import {
  AbstractSqlDriver,
  BaseSqliteConnection,
  SqlitePlatform,
  type Configuration,
} from '@mikro-orm/sql'
import { GenericSqliteDialect } from 'kysely-generic-sqlite'
import {
  open,
  type NitroSQLiteConnectionOptions,
  type SQLiteValue,
} from 'react-native-nitro-sqlite'

/**
 * MikroORM SQLite driver for React Native. Set `dbName` to the database file
 * name and use `driverOptions` to pass Nitro SQLite open options.
 *
 * Each ORM connection opens a dedicated native handle on first use and releases
 * it when the ORM closes. SQLite queries run asynchronously. Use the entity
 * manager passed to a transaction callback for every operation in that transaction.
 */
export class NitroSQLiteDriver extends AbstractSqlDriver<NitroSQLiteConnection> {
  /** @param config The MikroORM configuration for this database. */
  constructor(config: Configuration) {
    super(config, new SqlitePlatform(), NitroSQLiteConnection, ['kysely'])
  }
}

/** Nitro SQLite options accepted in MikroORM's `driverOptions`. */
export type NitroSQLiteDriverOptions = Pick<
  NitroSQLiteConnectionOptions,
  'location' | 'readOnly' | 'encryptionKey'
>

class NitroSQLiteConnection extends BaseSqliteConnection {
  /**
   * Creates a dialect whose lifetime controls one Nitro SQLite connection.
   * Open or query errors propagate through MikroORM.
   * @param options Nitro SQLite options from the ORM configuration.
   * @returns The async Kysely dialect used by this connection.
   * @throws If the configuration has no database file name.
   */
  override createKyselyDialect(options: NitroSQLiteDriverOptions) {
    const { location, readOnly, encryptionKey } = options
    const dbName = this.config.get('dbName')
    if (!dbName) throw new Error('NitroSQLiteDriver requires dbName')
    return new GenericSqliteDialect(() => {
      const db = open({
        name: dbName,
        location,
        readOnly,
        encryptionKey,
        connection: 'independent',
      })

      return {
        db,
        close: () => db.close(),
        query: async (_isSelect, sql, parameters) => {
          const result = await db.executeAsync(sql, parameters.map(bindValue))
          const rows = result.results.map((row) =>
            Object.fromEntries(
              Object.entries(row).map(([column, value]) => [
                column,
                value instanceof ArrayBuffer ? new Uint8Array(value) : value,
              ]),
            ),
          )

          // Row-producing statements can leave SQLite's change and rowid counters untouched.
          // MikroORM uses the row count for writes with RETURNING.
          if (result.metadata) return { rows }

          return {
            rows,
            numAffectedRows: BigInt(result.rowsAffected),
            insertId:
              result.insertId == null ? undefined : BigInt(result.insertId),
          }
        },
      }
    })
  }
}

function bindValue(value: unknown): SQLiteValue {
  if (
    value == null ||
    typeof value === 'boolean' ||
    typeof value === 'number' ||
    typeof value === 'string' ||
    value instanceof ArrayBuffer
  ) {
    return value
  }

  if (ArrayBuffer.isView(value)) {
    return new Uint8Array(
      value.buffer,
      value.byteOffset,
      value.byteLength,
    ).slice().buffer
  }

  throw new TypeError('Unsupported Nitro SQLite query parameter type')
}
