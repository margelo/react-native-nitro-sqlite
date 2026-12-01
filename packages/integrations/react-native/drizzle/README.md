# react-native-nitro-sqlite-drizzle

[Drizzle ORM](https://orm.drizzle.team) driver for [`react-native-nitro-sqlite`](https://github.com/margelo/react-native-nitro-sqlite).

To try the source in this checkout, build and install local archives for the SQLite adapter and this companion. Use each archive name printed by the packing step. Its version comes from the package manifest and may differ from the latest published release. See the [companion installation guide](../../../../docs/content/docs/integrations/orms/index.mdx) for packing steps and peer dependencies.

## Installation

Replace `VERSION` with the version printed when packing each package.

```bash
npm install /path/to/react-native-nitro-sqlite-VERSION.tgz /path/to/react-native-nitro-sqlite-drizzle-VERSION.tgz drizzle-orm@0.45.4
```

## Usage

```ts
import { sqliteTable, integer, text } from 'drizzle-orm/sqlite-core'
import { open } from 'react-native-nitro-sqlite'
import { drizzle } from 'react-native-nitro-sqlite-drizzle'

const users = sqliteTable('users', {
  id: integer('id').primaryKey(),
  name: text('name').notNull(),
})

const db = drizzle(open({ name: 'app.sqlite' }))

await db.insert(users).values({ id: 1, name: 'Ada' })
const rows = await db.select().from(users)
```

Every query is asynchronous. Inside `db.transaction()`, run queries through `tx`: a query awaited through `db` waits for the transaction and never completes.

See the [Drizzle ORM guide](https://sqlite.margelo.com/docs/integrations/orms/drizzle) for migrations with Drizzle Kit, `useMigrations`, and transactions.


## Migrations

SQLite schema changes are SQL statements. Drizzle Kit bundles them with an ordered
journal, and the driver records each completed migration in `__drizzle_migrations`.
Pending migrations run in one transaction. A failure rolls them back together.

Generate a bundled `migrations.js` module with Drizzle Kit, then pass that module
to the driver. Configure your app's bundler to import its `.sql` files as strings.

```ts
import { migrate } from 'react-native-nitro-sqlite-drizzle'
import migrations from './drizzle/migrations'

await migrate(db, migrations)
```

In a React component, `useMigrations(db, migrations)` returns `{ success, error }`.
Wait for `success` before rendering components that query the migrated schema.
Changing the database or migration bundle resets the hook's state. Migrations
already queued still finish after a component unmounts.

```tsx
import { useMigrations } from 'react-native-nitro-sqlite-drizzle'

function DatabaseGate() {
  const { success, error } = useMigrations(db, migrations)
  if (error) throw error
  if (!success) return null
  return <AppContent />
}
```

Calls to `migrate` and `useMigrations` sharing a connection run in sequence.
Closing the connection remains the caller's responsibility. Close it only after
all queries, transactions, and migrations finish.

## Transactions and results

Use the callback's `tx` handle for every query inside a transaction, and await
nested transactions before using their parent again. Nested transactions use
SQLite savepoints. An escaped callback error rolls back its changes. Transaction
handles and their prepared queries reject after their callback ends.

Drizzle selected fields decode positional SQLite rows, so joins preserve columns
with repeated names. Queries without selected fields return objects keyed by
column name. `run()` returns the native raw result with `rowsAffected`, optional
`insertId`, `columnNames`, and positional `rows`. Binary views used as parameters
bind only their own bytes, rather than the entire backing buffer.

This driver supports Drizzle ORM 0.45.x. It uses asynchronous queries and does not
own or close the supplied SQLite connection. Its prepared-query wrappers do not
retain native statements and need no disposal.
