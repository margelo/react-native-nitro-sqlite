<a href="https://sqlite.margelo.com/docs">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="./assets/img/banner-dark.png" />
    <source media="(prefers-color-scheme: light)" srcset="./assets/img/banner-light.png" />
    <img alt="Nitro SQLite" src="./assets/img/banner-light.png" />
  </picture>
</a>

<br />

Nitro SQLite is a SQLite library built with [Nitro Modules](https://nitro.margelo.com/). It shares its database implementation and TypeScript API across React Native and NitroUI. It provides synchronous and asynchronous queries, transactions, prepared statements, and batch operations.

The stable release is 10.5.0 for React Native. [NitroUI support](https://sqlite.margelo.com/docs/nitro-ui) starts in the 11.0.0 alpha.

| Runtime | Package | Setup |
| --- | --- | --- |
| React Native | `react-native-nitro-sqlite` | [10.5.x stable](https://sqlite.margelo.com/docs/react-native) · [11.0.0 alpha](https://sqlite.margelo.com/docs/11.0-alpha/react-native) |
| NitroUI | `nitro-sqlite` | [11.0.0 alpha](https://sqlite.margelo.com/docs/11.0-alpha/nitro-ui) |

Both runtimes support [Drizzle ORM](https://sqlite.margelo.com/docs/11.0-alpha/integrations/orms/drizzle), [TypeORM](https://sqlite.margelo.com/docs/11.0-alpha/integrations/orms/typeorm), [MikroORM](https://sqlite.margelo.com/docs/11.0-alpha/integrations/orms/mikro-orm), [Kysely](https://sqlite.margelo.com/docs/11.0-alpha/integrations/orms/kysely), and [vector search](https://sqlite.margelo.com/docs/11.0-alpha/integrations/vector-search) through optional companion packages.

| Integration | React Native | NitroUI |
| --- | --- | --- |
| Drizzle | `react-native-nitro-sqlite-drizzle` | `nitro-sqlite-drizzle` |
| TypeORM | `react-native-nitro-sqlite-typeorm` | `nitro-sqlite-typeorm` |
| MikroORM | `react-native-nitro-sqlite-mikro-orm` | `nitro-sqlite-mikro-orm` |
| Kysely | `react-native-nitro-sqlite-kysely` | `nitro-sqlite-kysely` |
| Vector search | `react-native-nitro-sqlite-vec` | `nitro-sqlite-vec` |

Each companion uses the SQLite adapter for the same host. Install it from the `alpha` tag with an exact version, like the adapter. See the [ORM setup guide](https://sqlite.margelo.com/docs/11.0-alpha/integrations/orms). The TypeORM export in each SQLite adapter remains available for compatibility and is deprecated in favor of its companion package.

Read [Supported platforms](https://sqlite.margelo.com/docs/11.0-alpha/supported-platforms) for platform status, runtime versions, and integration limits.

The [AI agent guide](https://sqlite.margelo.com/docs/guides/ai-agents) explains how to install the NitroSQLite skill and check generated database code.

## React Native installation

The 11.0.0 alpha installs from the `alpha` tag and requires React Native 0.88 or newer. iOS requires a deployment target of 16.0 or later, Swift Package Manager, and Xcode with Swift 6.4 or newer. Stable 10.x stays on the `latest` tag.

Save an exact version. npm otherwise saves `^11.0.0-alpha.0`, and that range also matches the older `11.0.0-nitro-v1.x` builds:

```sh
npm install --save-exact react-native-nitro-sqlite@alpha react-native-nitro-modules@1.0.0-alpha.nightly.138.g43e09c161101
```

For iOS, follow the [React Native SwiftPM setup](https://sqlite.margelo.com/docs/11.0-alpha/configuration/ios#set-up-swift-package-manager), including the steps for [keeping other CocoaPods](https://sqlite.margelo.com/docs/11.0-alpha/configuration/ios#keep-other-cocoapods), or the [Expo prebuild setup](https://sqlite.margelo.com/docs/11.0-alpha/configuration/expo#generate-and-rebuild).

For macOS and visionOS, use Nitro SQLite 10.x with Nitro Modules 0.37.2. See the [macOS setup](https://sqlite.margelo.com/docs/10.5.x/configuration/macos) for the macOS example and build options.

Packaged x64 Windows apps use React Native Windows 0.85 with React Native 0.85.3. Follow the [Windows setup](https://sqlite.margelo.com/docs/11.0-alpha/configuration/windows) for the Nitro pin and build limits.

Rebuild the native app after installing. Expo projects need a development build; Expo Go cannot load this native module. See the [React Native guide](https://sqlite.margelo.com/docs/11.0-alpha/react-native) for details. NitroUI uses its own [setup guide](https://sqlite.margelo.com/docs/11.0-alpha/nitro-ui) and Nitro version.

The React Native SQLite build enables [R\*Tree indexes](https://sqlite.margelo.com/docs/11.0-alpha/concepts/queries-and-indexes#query-spatial-ranges) by default on Apple platforms and Android. Set `nitroSQLite.enableRTree` to `false` in your app's `package.json` to omit it from the native build.

Expo projects can set up FTS5, App Groups, and system SQLite during prebuild or EAS Build by adding `react-native-nitro-sqlite` to the app config's plugins. For vector search, add `react-native-nitro-sqlite-vec` too. See [Expo configuration](https://sqlite.margelo.com/docs/11.0-alpha/configuration/expo). Existing manual [iOS](https://sqlite.margelo.com/docs/11.0-alpha/configuration/ios) and [Android](https://sqlite.margelo.com/docs/11.0-alpha/configuration/android) configuration remains supported. Native setting changes require a rebuild.

Use the [ORM and query builder guide](https://sqlite.margelo.com/docs/11.0-alpha/integrations/orms) to connect Drizzle ORM, TypeORM, MikroORM, or Kysely.

## Example

```ts
import { open } from 'react-native-nitro-sqlite'

const db = open({ name: 'app.sqlite' })
db.execute('CREATE TABLE IF NOT EXISTS notes (id INTEGER PRIMARY KEY, body TEXT)')
db.execute('INSERT INTO notes (body) VALUES (?)', ['Hello'])

const { rows } = db.execute<{ id: number; body: string }>(
  'SELECT id, body FROM notes',
)
console.log(rows._array)

db.close()
```

## Migrating from Quick SQLite

`react-native-quick-sqlite` 8.x was succeeded by `react-native-nitro-sqlite` 9.x. Follow the [migration guide](https://sqlite.margelo.com/docs/guides/migrate-from-quick-sqlite) before updating an app with existing database files.

## Community and contributing

Join the [Margelo Community Discord](https://discord.gg/6CSHz2qAvA). Contributions are welcome through [issues](https://github.com/margelo/nitro-sqlite/issues) and pull requests.

## License

MIT.
