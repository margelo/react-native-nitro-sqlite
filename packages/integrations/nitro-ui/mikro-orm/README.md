# Nitro SQLite for MikroORM

`NitroSQLiteDriver` runs MikroORM 7.2 queries against a local Nitro SQLite database in NitroUI.

Install the 11.0.0 alpha from the `alpha` tag with its Kysely companion. Save exact versions: npm otherwise saves `^11.0.0-alpha.0`, which also matches the older `11.0.0-nitro-v1.x` builds.

```sh
bun add --exact nitro-sqlite@alpha nitro-sqlite-mikro-orm@alpha nitro-sqlite-kysely@alpha
```

See the [companion installation guide](https://sqlite.margelo.com/docs/11.0-alpha/integrations/orms#install-on-nitroui) for peer dependencies.

Prepare MikroORM and the driver in one browser bundle, then import both from that bundle. Follow the [MikroORM guide](https://sqlite.margelo.com/docs/11.0-alpha/integrations/orms/mikro-orm#configure-nitroui) for the preparation script, environment shim, and import paths. Use explicit entities and a `dbName`. Filesystem entity discovery is unsupported on a device.

Initialize a `Buffer` implementation with `base64url` support before importing ORM code. Entity discovery must use explicit entity classes or schemas. Keep the ORM's entity metadata and database initialization outside render functions.

Use MikroORM's `onCreateConnection` to configure each SQLite handle before its first query. Set `PRAGMA busy_timeout` in the hook to configure how long SQLite waits for locks, in milliseconds. The hook runs again after reconnecting. A replica keeps its explicit `dbName`, `driverOptions`, and hook across reconnects. A replica uses the current ORM default for each omitted setting.

SQL dumps are trusted executable SQL, including their PRAGMA and transaction commands. Pass SQL dumps to `orm.em.getConnection().executeDump(sql)`. Run the import outside `em.transactional()` callbacks. The callback holds the connection that the dump waits for, so awaiting a dump inside the callback deadlocks.

SQLite runs the dump's statements and transaction commands in order on one connection. The driver rejects a dump containing NUL before running any SQL. If a statement fails or the dump leaves its own transaction or outermost savepoint open, the driver rejects the import and rolls back that scope before queued work can run. Earlier commits stay committed. If you issued `BEGIN` yourself, finish that transaction and keep other work off the connection until it ends. If dump rollback fails, reconnect before using the connection again.

A rejected dump restores the previous `foreign_keys` and `defer_foreign_keys` settings before queued work runs. A successful dump keeps its settings. Cleanup does not restore unrelated PRAGMAs. Before restoring deferral, the driver checks for foreign-key violations in every attached schema, including `temp`. If violations remain, it leaves deferral unchanged and blocks further queries on the handle. Cleanup never disables deferral while violations remain, and cannot recover violation tracking already cleared by the dump's own SQL. Reconnect if rollback or setting restoration fails. Reconnecting closes the old handle and rolls back any remaining caller-owned transaction.

The driver does not support MikroORM or Kysely query streaming. Use bounded queries with `limit` to read large result sets in pages. For raw Kysely binds, convert `Date` values to the format used by the target column. Pass a decimal string when you need to preserve a `bigint` exactly, and use a SQLite `TEXT` column if you need to store it as text.

Await outstanding queries, dumps, and transactions before calling `orm.close()`. If close reports a busy connection, await the work and retry.
