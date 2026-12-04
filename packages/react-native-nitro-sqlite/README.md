# react-native-nitro-sqlite

SQLite for React Native on iOS, macOS, visionOS, and Android, built with [Nitro Modules](https://nitro.margelo.com/). It provides synchronous and asynchronous queries, transactions, and batch operations.

SQLite stores a database in a local file. Opening a connection creates the file when needed. Closing the connection releases its resources and keeps the data for the next connection.

The bundled SQLite build enables [R\*Tree indexes](https://sqlite.margelo.com/docs/10.5.x/concepts/queries-and-indexes#query-spatial-ranges) by default on Apple platforms and Android. Set `nitroSQLite.enableRTree` to `false` in your app's `package.json` to omit it from the native build.

## Installation

Requires React Native 0.75 or newer and `react-native-nitro-modules` 0.37.1 or newer.

```sh
npm install react-native-nitro-sqlite react-native-nitro-modules
```

Rebuild the native app after installing. Expo projects need a development build, because Expo Go cannot load this native module. See the [React Native installation guide](https://sqlite.margelo.com/docs/10.5.x/react-native).

Expo projects can set up FTS5, App Groups, and system SQLite during prebuild or EAS Build by adding `react-native-nitro-sqlite` to the app config's plugins. See the [Expo configuration](https://sqlite.margelo.com/docs/10.5.x/configuration/expo). Manual [iOS](https://sqlite.margelo.com/docs/10.5.x/configuration/ios) and [Android](https://sqlite.margelo.com/docs/10.5.x/configuration/android) configuration remains supported. Native setting changes require a rebuild.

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

`execute()` blocks its JavaScript caller until SQLite finishes. `executeAsync()` returns a promise and lets JavaScript continue while the database work runs in the background. See [sync and async](https://sqlite.margelo.com/docs/10.5.x/guides/sync-and-async), [your first query](https://sqlite.margelo.com/docs/10.5.x/react-native/first-query), and the [API reference](https://sqlite.margelo.com/api/10.5.x).

## Companion packages

Optional companion packages connect an ORM, a query builder, or vector search. See the [ORM setup guide](https://sqlite.margelo.com/docs/10.5.x/integrations/orms).

| Integration                                                                           | Package                               |
| ------------------------------------------------------------------------------------- | ------------------------------------- |
| [Drizzle ORM](https://sqlite.margelo.com/docs/10.5.x/integrations/orms/drizzle)       | `react-native-nitro-sqlite-drizzle`   |
| [TypeORM](https://sqlite.margelo.com/docs/10.5.x/integrations/orms/typeorm)           | `react-native-nitro-sqlite-typeorm`   |
| [MikroORM](https://sqlite.margelo.com/docs/10.5.x/integrations/orms/mikro-orm)        | `react-native-nitro-sqlite-mikro-orm` |
| [Kysely](https://sqlite.margelo.com/docs/10.5.x/integrations/orms/kysely)             | `react-native-nitro-sqlite-kysely`    |
| [Vector search](https://sqlite.margelo.com/docs/10.5.x/integrations/vector-search)    | `react-native-nitro-sqlite-vec`       |

## Documentation

The [10.5 documentation](https://sqlite.margelo.com/docs/10.5.x) covers setup, guides, integrations, and the API reference. Apps on `react-native-quick-sqlite` can follow the [Quick SQLite migration guide](https://sqlite.margelo.com/docs/10.5.x/guides/migrate-from-quick-sqlite) before updating an app with existing database files.

If you use a coding agent, give it the [NitroSQLite skill](https://github.com/margelo/react-native-skills/blob/main/skills/react-native-nitro-sqlite/SKILL.md). See the [AI agent guide](https://sqlite.margelo.com/docs/10.5.x/guides/ai-agents) for what to check in generated code.

Report bugs in the [GitHub repository](https://github.com/margelo/nitro-sqlite/issues). Join the [Margelo Community Discord](https://discord.gg/6CSHz2qAvA) for questions.

## License

MIT
