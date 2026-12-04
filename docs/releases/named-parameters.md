# Named parameter records

Query, prepared-statement, transaction and batch APIs now accept records keyed by exact SQLite placeholder names, including their prefixes. Existing calls with positional arrays continue to work.

Named records require the matching native library in the installed app. Rebuild and distribute the native app before enabling record bindings in an over-the-air JavaScript update; older native binaries accept only positional arrays.

The exported query function types accept `SQLiteQueryBindings`, which includes both arrays and records. Wrappers and test doubles that implement those types must accept both forms. Code that inspects recorded parameters must narrow with `Array.isArray(params)` before indexing them as an array.

Include this compatibility note in the versioned release announcement that ships named parameter records.
