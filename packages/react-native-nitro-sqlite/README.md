# react-native-nitro-sqlite

SQLite for React Native, built with [Nitro Modules](https://nitro.margelo.com/). It provides synchronous and asynchronous queries, transactions, prepared statements, and batch operations. NitroUI apps use the separate [`nitro-sqlite`](https://www.npmjs.com/package/nitro-sqlite) package with the same API.

SQLite stores a database in a local file. Opening a connection creates the file when needed. Closing the connection releases its resources and keeps the data for the next connection.

## Installation

The 11.0.0 alpha installs from the `alpha` npm tag. [Stable 10.x](https://sqlite.margelo.com/docs/10.5.x/react-native) stays on the `latest` tag, so an install without a tag gets 10.x.

Install the alpha with the Nitro Modules version used by its generated bindings. Save exact versions: npm otherwise saves `^11.0.0-alpha.0`, which also matches the older `11.0.0-nitro-v1.x` builds.

```sh
npm install --save-exact react-native-nitro-sqlite@alpha react-native-nitro-modules@1.0.0-alpha.nightly.138.g43e09c161101
```

With Yarn or Bun, pass `--exact`. With pnpm, pass `--save-exact`.

The alpha requires React Native 0.88 or newer with the New Architecture. iOS requires a deployment target of 16.0 or later, Swift Package Manager, and Xcode with Swift 6.4 or newer. Follow the [Swift Package Manager setup](https://sqlite.margelo.com/docs/11.0-alpha/configuration/ios#set-up-swift-package-manager). Android needs no additional configuration for the default setup.

11.0.0 doesn't support macOS and visionOS yet. For those platforms, use Nitro SQLite 10.x with Nitro Modules 0.37.2. See the [macOS setup](https://sqlite.margelo.com/docs/10.5.x/configuration/macos) and [supported platforms](https://sqlite.margelo.com/docs/11.0-alpha/supported-platforms).

Packaged x64 Windows apps use React Native Windows 0.85 with React Native 0.85.3. Follow the [Windows setup](https://sqlite.margelo.com/docs/11.0-alpha/configuration/windows) for the Nitro pin and build limits.

Rebuild the native app after installing. Expo projects need a development build, because Expo Go cannot load this native module. See the [React Native installation guide](https://sqlite.margelo.com/docs/11.0-alpha/react-native) and the [Expo configuration](https://sqlite.margelo.com/docs/11.0-alpha/configuration/expo).

## Usage

```ts
import { open } from 'react-native-nitro-sqlite'

const database = open({ name: 'notes.sqlite' })

try {
  database.execute(
    'CREATE TABLE IF NOT EXISTS notes (id INTEGER PRIMARY KEY, body TEXT NOT NULL)',
  )
  await database.executeAsync('INSERT INTO notes (body) VALUES (?)', [
    'My first note',
  ])
  const { rows } = database.execute<{ id: number; body: string }>(
    'SELECT id, body FROM notes',
  )
  console.log(rows._array)
} finally {
  database.close()
}
```

`execute()` blocks its JavaScript caller until SQLite finishes. `executeAsync()` returns a promise and lets JavaScript continue while the database work runs in the background. See [sync and async](https://sqlite.margelo.com/docs/11.0-alpha/guides/sync-and-async), [your first query](https://sqlite.margelo.com/docs/11.0-alpha/react-native/first-query), and the [API reference](https://sqlite.margelo.com/api/11.0-alpha).

## Companion packages

Optional companion packages connect an ORM, a query builder, or vector search. Install them from the `alpha` tag with exact versions, like this package. See the [ORM setup guide](https://sqlite.margelo.com/docs/11.0-alpha/integrations/orms).

| Integration                                                                            | Package                               |
| -------------------------------------------------------------------------------------- | ------------------------------------- |
| [Drizzle ORM](https://sqlite.margelo.com/docs/11.0-alpha/integrations/orms/drizzle)    | `react-native-nitro-sqlite-drizzle`   |
| [TypeORM](https://sqlite.margelo.com/docs/11.0-alpha/integrations/orms/typeorm)        | `react-native-nitro-sqlite-typeorm`   |
| [MikroORM](https://sqlite.margelo.com/docs/11.0-alpha/integrations/orms/mikro-orm)     | `react-native-nitro-sqlite-mikro-orm` |
| [Kysely](https://sqlite.margelo.com/docs/11.0-alpha/integrations/orms/kysely)          | `react-native-nitro-sqlite-kysely`    |
| [Vector search](https://sqlite.margelo.com/docs/11.0-alpha/integrations/vector-search) | `react-native-nitro-sqlite-vec`       |

## Documentation

The [alpha documentation](https://sqlite.margelo.com/docs/11.0-alpha) covers this package. The [stable documentation](https://sqlite.margelo.com/docs) covers the version on the `latest` npm tag. Apps on an earlier release can follow the [Nitro V1 migration guide](https://sqlite.margelo.com/docs/11.0-alpha/guides/migrate-to-nitro-v1). Apps on `react-native-quick-sqlite` can follow the [Quick SQLite migration guide](https://sqlite.margelo.com/docs/11.0-alpha/guides/migrate-from-quick-sqlite).

Report bugs in the [GitHub repository](https://github.com/margelo/nitro-sqlite/issues).

## License

[MIT](https://github.com/margelo/nitro-sqlite/blob/main/packages/react-native-nitro-sqlite/LICENSE)
