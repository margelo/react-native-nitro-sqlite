# Nitro SQLite for MikroORM

`NitroSQLiteDriver` runs MikroORM 7.2 queries against a local Nitro SQLite database in React Native.

See the [MikroORM setup guide](https://github.com/margelo/react-native-nitro-sqlite/blob/2b3154ea828bc236c5bf2f6180715c0f2a26f53e/docs/content/docs/integrations/mikro-orm.mdx) for Metro setup, entity discovery, and transactions.

Use MikroORM's `onCreateConnection` to configure the new Kysely connection before its first query. The hook runs again after reconnecting.

Pass SQL dumps to `orm.em.getConnection().executeDump(sql)`. SQLite runs the statements in order on one connection and stops on the first error. Include any transaction commands in the dump or run them explicitly on the connection. If an error leaves a transaction open, finish it explicitly.

Await outstanding queries, dumps, and transactions before calling `orm.close()`. If close reports a busy connection, await the work and retry.
