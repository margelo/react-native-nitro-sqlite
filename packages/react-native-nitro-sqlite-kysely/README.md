# Nitro SQLite for Kysely

Use Kysely's typed SQL builder with a local Nitro SQLite database on React Native. Install `react-native-nitro-sqlite-kysely`, `kysely@^0.29.9`, and the [Nitro SQLite native dependencies](https://sqlite.margelo.com/docs).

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

The first query opens an independent native handle. Await your queries and transactions before closing it with `await db.destroy()`. See the [Kysely quick start](https://sqlite.margelo.com/docs/integrations/orms#kysely) for table creation and queries, and the [Kysely guide](https://sqlite.margelo.com/docs/integrations/orms/kysely) for transactions and migrations.
