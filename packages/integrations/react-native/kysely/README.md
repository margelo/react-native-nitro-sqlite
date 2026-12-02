# Nitro SQLite for Kysely

Use Kysely's typed SQL builder with a local Nitro SQLite database on React Native. Install `react-native-nitro-sqlite-kysely`, `kysely@^0.29.9`, and the [Nitro SQLite native dependencies](https://sqlite.margelo.com/docs/11.0-alpha/react-native).

Install the 11.0.0 alpha from the `alpha` tag. Save exact versions: npm otherwise saves `^11.0.0-alpha.0`, which also matches the older `11.0.0-nitro-v1.x` builds.

```sh
npm install --save-exact react-native-nitro-sqlite@alpha react-native-nitro-sqlite-kysely@alpha
npm install 'kysely@^0.29.9'
```

See the [companion installation guide](https://sqlite.margelo.com/docs/11.0-alpha/integrations/orms) for peer dependencies.

```ts
import { Kysely } from 'kysely'
import { createNitroSQLiteDialect } from 'react-native-nitro-sqlite-kysely'

interface Database {
  notes: { id: number; title: string }
}

const db = new Kysely<Database>({
  dialect: createNitroSQLiteDialect({ name: 'notes.sqlite' }),
})
```

The first query opens an independent native handle. Await your queries and transactions before closing it with `await db.destroy()`. See the [Kysely quick start](https://sqlite.margelo.com/docs/11.0-alpha/integrations/orms/kysely#create-a-table-and-query-it) for table creation and queries, and the [Kysely guide](https://sqlite.margelo.com/docs/11.0-alpha/integrations/orms/kysely) for transactions and migrations.
