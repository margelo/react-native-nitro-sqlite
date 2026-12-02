# nitro-sqlite-vec

Opt-in [sqlite-vec](https://github.com/asg017/sqlite-vec) vector search for `nitro-sqlite` on NitroUI iOS and Android. The extension links to the adapter's single SQLite engine. It does not load native extensions at runtime or bundle another SQLite engine.

For this unpublished 11.0.0 pre-release, build and install local archives for the adapter and companion. See the [companion installation guide](../../../../docs/content/docs/integrations/orms/index.mdx) for packing steps and peer dependencies.

## Installation

Install the local archives for `nitro-sqlite` and `nitro-sqlite-vec` as direct app dependencies, then prepare and rebuild the native app with the NitroUI CLI. Both packages must be direct dependencies because the pinned CLI discovers app modules from direct dependencies.

```sh
bun add /path/to/nitro-sqlite-11.0.0.tgz /path/to/nitro-sqlite-vec-11.0.0.tgz
```

This pre-release package targets NitroUI SDK 0.2.0 and its matching Nitro Core runtime. It is separate from `react-native-nitro-sqlite-vec`, which remains the React Native companion.

## Register before opening connections

SQLite extensions add functions and virtual table modules to database connections. This package registers sqlite-vec as an automatic extension for future connections. Register once during app startup before opening databases. Repeated registration is safe; existing connections are unchanged.

```ts
import { open } from 'nitro-sqlite'
import {
  registerVectorExtensions,
  vecVersion,
  createVectorTable,
  knnSearch,
} from 'nitro-sqlite-vec'

registerVectorExtensions()
const db = open({ name: 'vectors.sqlite' })
try {
  console.log(vecVersion(db))
  createVectorTable(db, 'embeddings', { dimensions: 3 })
  db.execute('INSERT INTO embeddings (rowid, embedding) VALUES (?, ?)', [1, '[0.1,0.2,0.3]'])
  const matches = knnSearch(db, 'embeddings', [0.1, 0.2, 0.25], 10)
  console.log(matches)
} finally {
  db.close()
}
```

The companion also exports `isVecAvailable`, `VectorColumnType`, `VectorDistanceMetric`, `CreateVectorTableOptions`, `KnnSearchOptions`, and `KnnMatch`. Its query helpers share the React Native companion's implementation. Table and column names are trusted SQL identifiers, so do not pass user input as identifiers. Query values use parameters.

## Package contents

Package builds copy the shared sqlite-vec source, query helpers, and matching core SQLite headers into the archive and generate Nitro bindings. Installed archives include these inputs and do not need this repository or an example app. The iOS manifest uses the native package aliases supplied by the NitroUI CLI; Android links the discovered `NitroSQLite` target. The included privacy manifest declares no tracking or data collection by this extension. See `THIRD_PARTY_NOTICES.md` for bundled source licenses.
