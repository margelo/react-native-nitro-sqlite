# Named parameter records

Query, prepared-statement, transaction and batch APIs now accept records keyed by exact SQLite placeholder names, including their prefixes. Existing calls with positional arrays continue to work.

The exported query function types accept `SQLiteQueryBindings`, which includes both arrays and records. Wrappers and test doubles that implement those types must accept both forms. Code that inspects recorded parameters must narrow with `Array.isArray(params)` before indexing them as an array.

Include this compatibility note in the versioned release announcement that ships named parameter records.
