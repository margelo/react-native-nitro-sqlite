# react-native-nitro-sqlite-typeorm

TypeORM maps entities to SQLite tables. This package connects TypeORM's `react-native` DataSource to Nitro SQLite's callback adapter.

Install the adapter and its peers in your React Native app:

```sh
npm install react-native-nitro-sqlite-typeorm react-native-nitro-sqlite typeorm@^1.1.2
```

The adapter requires Nitro SQLite 10.4.0 or later and TypeORM 1.1.2 or a compatible 1.x version. Configure TypeORM's browser build and module resolution as described in the [TypeORM integration guide](https://sqlite.margelo.com/docs/integrations/orms/typeorm).

```ts
import { DataSource } from 'typeorm'
import { typeORMDriver } from 'react-native-nitro-sqlite-typeorm'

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

`typeORMDriver.openDatabase(options, ok, fail)` opens a database by `name`, optional relative `location`, and optional SEE `encryptionKey`. It returns a `TypeOrmNitroSQLiteConnection` after calling `ok`, or `null` after calling `fail` when opening fails. The connection supports asynchronous query callbacks, managed transactions, synchronous attachment and detachment, and callback-based close. TypeORM handles those methods for you. The guide documents their errors and lifecycle.

Core's `typeORMDriver` and `TypeOrmNitroSQLiteConnection` imports remain available but are deprecated. This package forwards to that single dependency-free implementation. Core does not depend on this package or on TypeORM, so installing core alone does not install either package. Existing apps that keep the legacy import must install TypeORM explicitly.

For Jest, mock `react-native-nitro-sqlite` before importing this adapter and provide its `typeORMDriver` export. The Node-only `react-native-nitro-sqlite/mock` entry point does not provide the callback adapter.
