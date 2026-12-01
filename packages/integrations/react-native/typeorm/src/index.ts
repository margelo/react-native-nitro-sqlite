import {
  typeORMDriver as legacyDriver,
  type TypeOrmConnection as LegacyConnection,
} from 'react-native-nitro-sqlite'

/**
 * Callback connection owned by a TypeORM `react-native` DataSource.
 * Queries run asynchronously through `executeSql`; transactions use Nitro
 * SQLite's managed transaction queue. Close the connection through
 * `DataSource.destroy()` when the DataSource is no longer needed.
 *
 * Opening and query failure callbacks preserve the caught error value, even
 * though the legacy callback signature declares a string. Close failures use
 * the failure callback; attachment and detachment failures throw synchronously.
 */
export type TypeOrmConnection = LegacyConnection

/**
 * Compatibility name for {@link TypeOrmConnection} used by existing TypeORM apps.
 * The connection has the same callbacks and lifecycle as `TypeOrmConnection`.
 */
export type TypeOrmNitroSQLiteConnection = TypeOrmConnection

/**
 * SQLite callback adapter for TypeORM's `react-native` DataSource type.
 * Pass this object as the DataSource's `driver` option. `openDatabase` accepts
 * a database `name`, optional relative `location`, and optional SEE
 * `encryptionKey`. It calls `ok` and returns the connection on success, or
 * calls `fail` and returns `null` when opening fails.
 *
 * This package shares the core adapter implementation, so legacy core imports
 * and this entry point use the same connection lifecycle and callbacks.
 * TypeORM and react-native-nitro-sqlite must be installed as peer dependencies.
 */
export const typeORMDriver = legacyDriver
