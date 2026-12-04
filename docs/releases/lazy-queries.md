Lazy queries let you convert completed result rows to JavaScript when you read them. Use `executeLazy()` or `executeLazyAsync()` on connections, transactions and prepared statements. `rows.item(index)` caches each row, and `rows.toArray()` converts the full result.

Lazy rows expose `length`, `item()` and `toArray()`. They have no `_array`, numeric index access or iterator. Convert them with `toArray()` before serializing row values as JSON. SQLite reads the entire result before returning it, so use SQL filters or pagination to bound native storage.

## Type compatibility

`NitroSQLiteConnection`, `Transaction` and `PreparedStatement` require `executeLazy` and `executeLazyAsync`. Custom implementations and test doubles must provide these methods when upgrading. Existing eager query methods keep their result shape.
