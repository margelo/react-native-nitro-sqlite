import type BetterSqlite3 from 'better-sqlite3'
import type {
  NativeRawQueryResult,
  QueryColumnMetadata,
} from '../specs/NativeQueryResult'
import type {
  BatchQueryCommand,
  ColumnType,

  LazyQueryResult,
  QueryResult,
  QueryResultRow,
  SQLiteQueryParams,
  SQLiteValue,
} from '../types'

type Database = InstanceType<typeof BetterSqlite3>
type Statement = BetterSqlite3.Statement<unknown[], Record<string, unknown>>
type RawStatement = BetterSqlite3.Statement<unknown[], unknown[]>
type BoundValue = string | number | Buffer | null
type ExpandedBatchCommand = { query: string; params?: SQLiteQueryParams }

// Keep the Node mock compatible with strip-only runtimes that cannot evaluate enums.
const columnTypes = {
  BOOLEAN: 0,
  NUMBER: 1,
  INT64: 2,
  TEXT: 3,
  ARRAY_BUFFER: 4,
  NULL_VALUE: 5,
} satisfies { [Type in keyof typeof ColumnType]: (typeof ColumnType)[Type] }

/** @internal Execute an already prepared statement with fresh parameter bindings. */
export function executePrepared<Row extends QueryResultRow = QueryResultRow>(
  database: Database,
  statement: Statement,
  params?: SQLiteQueryParams,
): QueryResult<Row> {
  // better-sqlite3 assigns object row columns, so a "__proto__" alias would replace the row's prototype.
  const { rowsAffected, insertId, columnNames, rows } = executePreparedRaw(
    database,
    statement,
    params,
  )
  // Object.fromEntries defines own properties, matching native rows. A repeated alias keeps its last value.
  const results: QueryResultRow[] = rows.map((row) =>
    Object.fromEntries(columnNames.map((name, index) => [name, row[index]])),
  )
  // Native results are HybridObjects. The mock supplies their public data only.
  return {
    results,
    rowsAffected,
    insertId,
    metadata: readColumnMetadata(statement),
    rows: {
      _array: results,
      length: results.length,
      item: (index: number) => results[index],
    },
  } as QueryResult<Row>
}

/** @internal Execute an already prepared statement, returning rows as arrays of column values. */
export function executePreparedRaw(
  database: Database,
  statement: Statement,
  params?: SQLiteQueryParams,
): NativeRawQueryResult {
  const bindings = getBindings(statement.source, params)
  let columnNames: string[] = []
  let rows: SQLiteValue[][] = []
  if (statement.reader) {
    try {
      // better-sqlite3's types keep the object row type after raw(true).
      const rawStatement = statement.raw(true) as unknown as RawStatement
      const rawRows = rawStatement.all(...bindings)
      // Execution may reprepare the statement after a schema change.
      columnNames = statement.columns().map((column) => column.name)
      rows = rawRows.map((row) =>
        row.map((value, index) =>
          normalizeValue(value, columnNames[index] ?? String(index)),
        ),
      )
    } finally {
      // Raw mode stays on the statement, and prepared statements also serve execute().
      statement.raw(false)
    }
  } else statement.run(...bindings)
  const { rowsAffected, insertId } = getDatabaseChanges(database)
  return {
    rowsAffected,
    insertId,
    columnNames,
    rows,
  } as NativeRawQueryResult
}

/** @internal Execute one SQL statement and return rows as arrays of column values. */
export function executeRawQuery(
  database: Database,
  query: string,
  params?: SQLiteQueryParams,
): NativeRawQueryResult {
  return executePreparedRaw(database, database.prepare(query), params)
}

/** @internal Execute one SQL statement and return Nitro-shaped data. */
export function executeQuery<Row extends QueryResultRow = QueryResultRow>(
  database: Database,
  query: string,
  params?: SQLiteQueryParams,
): QueryResult<Row> {
  return executePrepared<Row>(database, database.prepare(query), params)
}

/** @internal Expose the lazy row API over the Node mock's already decoded rows. */
export function asLazyQueryResult<Row extends QueryResultRow>({
  rowsAffected,
  insertId,
  metadata,
  rows,
}: QueryResult<Row>): LazyQueryResult<Row> {
  return {
    rowsAffected,
    insertId,
    metadata,
    rows: {
      length: rows.length,
      item: (index) =>
        Number.isInteger(index) && index >= 0 && index < rows.length
          ? rows.item(index)
          : undefined,
      toArray: () => rows._array.slice(),
    },
  }
}

/** @internal Execute a batch atomically and count affected rows. */
export function executeBatch(
  database: Database,
  commands: BatchQueryCommand[],
) {
  const expanded = expandBatchCommands(commands)
  if (expanded.length === 0) throw new Error('No SQL batch commands provided')
  let rowsAffected = 0
  database
    .transaction(() => {
      for (const { query, params } of expanded) {
        const statement = database.prepare<unknown[], Record<string, unknown>>(
          query,
        )
        executePrepared(database, statement, params)
        if (!statement.readonly) rowsAffected += getChangeCount(database)
      }
    })
    .exclusive()
  return { rowsAffected }
}

function getBindings(query: string, params?: SQLiteQueryParams) {
  const { names, positionalCount } = extractParameters(query)
  if (names.length === 0) {
    const values = params?.map(toBoundValue) ?? []
    while (values.length < positionalCount) values.push(null)
    return values
  }
  const values: Record<string, BoundValue> = {}
  for (const [index, name] of names.entries()) {
    values[name] = toBoundValue(params?.[index] ?? null)
  }
  return [values]
}

function extractParameters(query: string) {
  const names = new Set<string>()
  let positionalCount = 0
  let quote: string | undefined
  let lineComment = false
  let blockComment = false

  for (let index = 0; index < query.length; index++) {
    const char = query[index]
    const next = query[index + 1]

    if (lineComment) {
      if (char === '\n') lineComment = false
      continue
    }
    if (blockComment) {
      if (char === '*' && next === '/') {
        blockComment = false
        index++
      }
      continue
    }
    if (quote) {
      if (char === quote) {
        if (next === quote) index++
        else quote = undefined
      }
      continue
    }
    if (char === '-' && next === '-') {
      lineComment = true
      index++
      continue
    }
    if (char === '/' && next === '*') {
      blockComment = true
      index++
      continue
    }
    if (char === "'" || char === '"' || char === '`' || char === '[') {
      quote = char === '[' ? ']' : char
      continue
    }
    if (char === '?') positionalCount++
    if (!char || !':@$'.includes(char) || !/[A-Za-z_]/.test(next ?? '')) {
      continue
    }

    const start = index + 1
    index = start
    while (/[A-Za-z0-9_]/.test(query[index + 1] ?? '')) {
      index++
    }
    names.add(query.slice(start, index + 1))
  }
  return { names: [...names], positionalCount }
}

function expandBatchCommands(
  commands: BatchQueryCommand[],
): ExpandedBatchCommand[] {
  const expanded: ExpandedBatchCommand[] = []
  for (const { query, params } of commands) {
    if (params && isNestedParams(params)) {
      for (const rowParams of params) {
        expanded.push({ query, params: rowParams })
      }
    } else {
      expanded.push({ query, params })
    }
  }
  return expanded
}

function isNestedParams(
  params: SQLiteQueryParams | SQLiteQueryParams[],
): params is SQLiteQueryParams[] {
  return params.length > 0 && params.every(Array.isArray)
}

function toBoundValue(value: SQLiteValue): BoundValue {
  if (value === undefined) {
    return null
  }
  if (typeof value === 'boolean') {
    return Number(value)
  }
  if (value instanceof ArrayBuffer) {
    return Buffer.from(value)
  }
  return value
}

function normalizeValue(value: unknown, column: string): SQLiteValue {
  if (Buffer.isBuffer(value)) {
    const bytes = new ArrayBuffer(value.byteLength)
    new Uint8Array(bytes).set(value)
    return bytes
  }
  if (
    value === null ||
    typeof value === 'string' ||
    typeof value === 'number' ||
    typeof value === 'boolean'
  ) {
    return value
  }
  throw new Error(`Unsupported SQLite value in column ${column}.`)
}

function readColumnMetadata(
  statement: Statement,
): Record<string, QueryColumnMetadata> | undefined {
  if (!statement.reader) return undefined
  const types = new Map<string | null, ColumnType>([
    ['BOOLEAN', columnTypes.BOOLEAN],
    ['FLOAT', columnTypes.NUMBER],
    ['INTEGER', columnTypes.INT64],
    ['TEXT', columnTypes.TEXT],
    ['BLOB', columnTypes.ARRAY_BUFFER],
  ])
  const metadata = new Map<string, QueryColumnMetadata>()
  for (const [index, column] of statement.columns().entries()) {
    // Native metadata keeps the first declaration when result names repeat.
    if (metadata.has(column.name)) continue
    metadata.set(column.name, {
      name: column.name,
      type: types.get(column.type) ?? columnTypes.NULL_VALUE,
      index,
    })
  }
  return Object.fromEntries(metadata)
}

function getChangeCount(database: Database): number {
  return getDatabaseChanges(database).rowsAffected
}

function getDatabaseChanges(database: Database): {
  rowsAffected: number
  insertId: number
} {
  const statement = database.prepare<
    [],
    { rowsAffected: number; insertId: number }
  >('SELECT changes() AS rowsAffected, last_insert_rowid() AS insertId')
  return statement.get() ?? { rowsAffected: 0, insertId: 0 }
}
