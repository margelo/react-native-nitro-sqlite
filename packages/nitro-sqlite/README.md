# NitroUI SQLite

SQLite for NitroUI on iOS and Android. It shares its database operations, connection queues, transactions, prepared statements, result conversion, and SQLite amalgamation with `react-native-nitro-sqlite`.

SQLite stores a database in a file. Closing a connection releases the native handle but preserves that file. Reopening its name reads the same database. A relative `location` places the file below the platform database directory.

## Installation

Install this pre-release adapter from a source checkout or local archive. The [NitroUI installation guide](../../docs/content/docs/nitro-ui/index.mdx) covers packaging the adapter, adding it to your app, and rebuilding for iOS or Android. The [example app](../../examples/nitro-ui/README.md) uses the adapter directly from the checkout.

The adapter includes SQLite, its native bindings, and the TypeScript API. Install only the adapter for your host. See [Supported platforms](../../docs/content/docs/supported-platforms.mdx) for React Native installation and usage.

When upgrading an earlier build that used `rnnitrosqlite.*` runtime class names, rebuild the native app and JavaScript bundle together. This package uses `nitrosqlite.*`. Database files keep their existing paths. The React Native package retains its existing runtime class names.

On Android, the configured activity initializer records the application context before JavaScript starts. A custom runtime host must call `com.margelo.nitro.nitrosqlite.SQLiteModule.initialize(applicationContext)` before importing the package. The initializer keeps the application context across Activity recreation. The earlier `com.margelo.nitro.rnnitrosqlite.SQLiteModule` entry point forwards to the same initializer.

## Usage

```ts
import { open } from 'nitro-sqlite'

const database = open({ name: 'notes.sqlite' })
database.execute(
  'CREATE TABLE IF NOT EXISTS notes (id INTEGER PRIMARY KEY, title TEXT NOT NULL)',
)
await database.executeAsync('INSERT INTO notes (title) VALUES (?)', [
  'First note',
])
const result = database.execute<{ title: string }>('SELECT title FROM notes')
database.close()
```

The public SQLite API matches `react-native-nitro-sqlite`. Error-only imports use `nitro-sqlite/errors` without creating the native database root.

Node tests can import `nitro-sqlite/mock` after installing the optional `better-sqlite3` dependency. That entry point does not initialize the native runtime.

## Storage and native builds

iOS uses the app's Documents directory by default. Set `NitroSQLite_DatabaseLocation` to `ApplicationSupport` in Info.plist to use Application Support and migrate databases from Documents on access. `NitroSQLite_AppGroup` selects an entitled app group container instead. Each key falls back to its earlier `RNNitroSQLite_*` name when the neutral key is absent. The neutral key takes precedence when both are present. Invalid setting types, invalid locations, and unavailable app groups throw during initialization. These names select the same storage paths as the earlier keys.

Android uses `Context.filesDir` for persistent databases and `Context.cacheDir` for temporary SQLite files. Both paths belong to the app, independent of the current Activity.

The host compiles the bundled SQLite once with thread safety and RTree enabled. The iOS Swift package includes the shared C++ implementation and Apple directory provider. Android's native build hook adds the SQLite C translation unit to the CLI's generated module target. The host does not link React Native.
