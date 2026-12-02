# NitroUI SQLite

SQLite for NitroUI on iOS and Android. It shares its database operations, connection queues, transactions, prepared statements, result conversion, and SQLite amalgamation with `react-native-nitro-sqlite`.

SQLite stores a database in a file. Closing a connection releases the native handle but preserves that file. Reopening its name reads the same database. A relative `location` places the file below the platform database directory.

## Installation

Install the prerelease in your NitroUI app:

```sh
npm install nitro-sqlite@next
```

The package includes its TypeScript API, native implementation, SQLite C source, generated bindings, and third-party notices. It does not need an unpublished shared package or React Native.

The app must use Nitro Core and Nitrogen `1.0.0-alpha.nightly.137.gd4793c40b8b8`. The React Native package uses a different generation of Nitro, so its generated files cannot be reused here.

Run the app's native preparation after installation, then rebuild its native app. Preparation discovers `nitro.json` from the app dependency, generates bindings, and adds the native module to the app's startup registration. On iOS the app must call `nitroUIRegisterAppModules()` before evaluating JavaScript, as the host's starter does.

On Android, the configured activity initializer records the application context before JavaScript starts. A custom runtime host must call `com.margelo.nitro.nitrosqlite.SQLiteModule.initialize(applicationContext)` before importing the package. The initializer keeps the application context across Activity recreation.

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
