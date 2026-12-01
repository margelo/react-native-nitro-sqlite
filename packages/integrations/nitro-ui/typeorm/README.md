# nitro-sqlite-typeorm

TypeORM maps entities to SQLite tables. This package connects TypeORM's `react-native` DataSource to Nitro SQLite's callback adapter on NitroUI.

For this unpublished 11.0.0 pre-release, build and install local archives for the adapter and companion. See the [companion installation guide](../../../../docs/content/docs/integrations/orms/index.mdx) for packing steps and peer dependencies.

Install the adapter and its peers in your NitroUI app:

```sh
npm install /path/to/nitro-sqlite-typeorm-11.0.0.tgz /path/to/nitro-sqlite-11.0.0.tgz typeorm@1.1.2
```

The adapter requires Nitro SQLite 11.0.0 or a compatible prerelease and TypeORM 1.1.2 or a compatible 1.x version. Configure TypeORM's browser build and module resolution as described in the [TypeORM integration guide](https://sqlite.margelo.com/docs/integrations/orms/typeorm).

```ts
import { DataSource } from 'typeorm'
import { typeORMDriver } from 'nitro-sqlite-typeorm'

const dataSource = new DataSource({
  type: 'react-native',
  database: 'app.sqlite',
  location: '.',
  driver: typeORMDriver,
  entities: [],
})

await dataSource.initialize()
// Use repositories and migrations through this DataSource.
await dataSource.destroy()
```

`typeORMDriver.openDatabase(options, ok, fail)` opens a database by `name`, optional relative `location`, and optional SEE `encryptionKey`. It calls `ok` and returns a `TypeOrmConnection` on success, or calls `fail` and returns `null` when opening fails. `TypeOrmNitroSQLiteConnection` names the same connection type for existing apps.

Queries use asynchronous callbacks. Transactions use Nitro SQLite's managed transaction queue. Attach and detach run synchronously and throw on failure. Close reports failures through its callback. Opening and query failure callbacks preserve the caught error value, despite their legacy string type. A supplied encryption key requires a licensed SQLite SEE build. Without SEE, opening fails with `EncryptionNotEnabled`.

Core's `typeORMDriver`, `TypeOrmConnection`, and `TypeOrmNitroSQLiteConnection` imports remain available but are deprecated. This package forwards to that single dependency-free implementation. Installing core alone does not install this package or TypeORM. Existing apps that keep the legacy import must install TypeORM explicitly.

For Jest, mock `nitro-sqlite` before importing this adapter and provide its `typeORMDriver` export. The Node-only `nitro-sqlite/mock` entry point does not provide the callback adapter.
