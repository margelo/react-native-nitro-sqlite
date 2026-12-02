# react-native-nitro-sqlite-vec

Opt-in [sqlite-vec](https://github.com/asg017/sqlite-vec) support for [`react-native-nitro-sqlite`](https://github.com/margelo/nitro-sqlite). sqlite-vec is statically linked into the core package's SQLite build, so it does not load an extension at runtime.

## Installation

Install both this package and `react-native-nitro-sqlite` from the `alpha` tag, then enable it in the native build. Save exact versions: npm otherwise saves `^11.0.0-alpha.0`, which also matches the older `11.0.0-nitro-v1.x` builds.

```bash
npm install --save-exact react-native-nitro-sqlite@alpha react-native-nitro-sqlite-vec@alpha
```

- **iOS:** refresh the Swift packages from your app directory:
  ```bash
  npx react-native spm
  ```
- **macOS:** the 11.0.0 alpha doesn't support macOS yet, so macOS apps stay on 10.x. Install `react-native-nitro-sqlite@10 react-native-nitro-sqlite-vec@10 react-native-nitro-modules@0.37.2` instead, then run `NITRO_SQLITE_VEC=1 pod install` from `macos/`. See the [macOS guide](https://sqlite.margelo.com/docs/10.5.x/configuration/macos).
- **Android:** add this to `android/gradle.properties` and rebuild:
  ```properties
  nitroSqliteVec=true
  ```

`isVecAvailable()` returns `false` when the native flag was not enabled.

## API

```ts
import { open } from 'react-native-nitro-sqlite'
import {
  createVectorTable,
  isVecAvailable,
  knnSearch,
  vecVersion,
} from 'react-native-nitro-sqlite-vec'

const db = open({ name: 'vectors.sqlite' })

if (!isVecAvailable(db)) {
  throw new Error('Enable sqlite-vec in the native build first')
}

console.log(vecVersion(db))
createVectorTable(db, 'embeddings', {
  dimensions: 3,
  type: 'float', // 'float' (default), 'int8', or 'bit'
  distanceMetric: 'L2', // 'L2' (default), 'cosine', or 'L1'
  column: 'embedding', // default
})

db.execute('INSERT INTO embeddings (rowid, embedding) VALUES (?, ?)', [
  1,
  '[0.1, 0.2, 0.3]',
])

const matches = knnSearch(db, 'embeddings', [0.1, 0.2, 0.25], 10)
// [{ rowid: 1, distance: 0.05... }]
```

`knnSearch()` accepts a JSON vector string or a `number[]` and returns rows containing `rowid`, `distance`, and any selected columns. `createVectorTable()` and `knnSearch()` interpolate table and column identifiers into SQL, so only pass trusted identifiers.

For the core SQLite API, see the [React Native API reference](https://sqlite.margelo.com/api/11.0-alpha/react-native-nitro-sqlite).
