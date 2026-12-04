import { SQLiteError, SQLiteExceptionType } from '../errors'
import type BetterSqlite3 from 'better-sqlite3'
import type {
  NativeRawQueryResult,
  QueryColumnMetadata,
} from '../specs/NativeQueryResult'
import type {
  BatchQueryCommand,
  ColumnType,
  QueryResult,
  QueryResultRow,
  SQLiteQueryBindings,
  SQLiteValue,
} from '../types'

type Database = InstanceType<typeof BetterSqlite3>
type Statement = BetterSqlite3.Statement<unknown[], Record<string, unknown>>
type RawStatement = BetterSqlite3.Statement<unknown[], unknown[]>
type BoundValue = string | number | Buffer | null
type ExpandedBatchCommand = { query: string; params?: SQLiteQueryBindings }

// Keep Unicode ranges in strings: Babel rewrites regex literals before .source is read.
// Skip comments, quoted tokens, and identifiers before matching parameters.
const SQL_TOKENS = new RegExp(
  [
    /\uFEFF/.source,
    /--[^\n]*/.source,
    /\/\*[\s\S]*?(?:\*\/|$)/.source,
    /'(?:''|[^'])*'|"(?:""|[^"])*"|`(?:``|[^`])*`|\[[^\]]*\]/.source,
    String.raw`[A-Za-z_\u0080-\u{10FFFF}][\w$\u0080-\u{10FFFF}]*`,
    String.raw`(\?\d*|[:@$#](?:[\w$\u0080-\u{10FFFF}]|::)+(?:\([^\x09-\x0D\x20)]*\))?)`,
  ].join('|'),
  'gu',
)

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
  params?: SQLiteQueryBindings,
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
  params?: SQLiteQueryBindings,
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
  params?: SQLiteQueryBindings,
): NativeRawQueryResult {
  return executePreparedRaw(database, database.prepare(query), params)
}

/** @internal Execute one SQL statement and return Nitro-shaped data. */
export function executeQuery<Row extends QueryResultRow = QueryResultRow>(
  database: Database,
  query: string,
  params?: SQLiteQueryBindings,
): QueryResult<Row> {
  return executePrepared<Row>(database, database.prepare(query), params)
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

function getBindings(query: string, params: SQLiteQueryBindings = []) {
  const { names, namedIndices, parameterCount } = extractParameters(query)
  let values: BoundValue[]
  if (Array.isArray(params)) {
    if (params.length > parameterCount) {
      throw sqlBindingError('Too many parameter values were provided')
    }
    values = params.map(toBoundValue)
  } else {
    values = []
    for (const [name, value] of Object.entries(params)) {
      const index = names.get(name)
      if (index === undefined || name.startsWith('#')) {
        throw sqlBindingError(
          'Unknown SQL parameter name "' +
            (name.includes('\0') ? '<contains NUL>' : name) +
            '". Use the exact placeholder, including its prefix.',
        )
      }
      values[index - 1] = toBoundValue(value)
    }
  }

  const valuesByBareName = new Map<string, BoundValue[]>()
  // better-sqlite3 strips prefixes and reads one property per named slot, in
  // SQLite index order. A getter supplies distinct values for :id and @id.
  for (const [name, index] of [...names].sort((a, b) => a[1] - b[1])) {
    const bareName = name.slice(1)
    const value = values[index - 1] ?? null
    const group = valuesByBareName.get(bareName)
    if (group) group.push(value)
    else valuesByBareName.set(bareName, [value])
  }

  const named: Record<string, BoundValue> = {}
  for (const [name, group] of valuesByBareName) {
    let index = 0
    Object.defineProperty(named, name, {
      get: () => group[index++],
    })
  }
  // better-sqlite3 expects a value for anonymous slots, including gaps before ?NNN.
  const anonymous: BoundValue[] = []
  for (let index = 1; index <= parameterCount; index++) {
    if (!namedIndices.has(index)) anonymous.push(values[index - 1] ?? null)
  }
  return [named, anonymous]
}

function sqlBindingError(message: string): SQLiteError {
  return new SQLiteError(
    `[NativeNitroSQLiteException][${SQLiteExceptionType.SqlExecutionError}] ${message}`,
  )
}

/** @internal Scan SQLite parameter names and slot indices before mapping bindings. */
export function extractParameters(source: string) {
  const names = new Map<string, number>()
  const namedIndices = new Set<number>()
  let parameterCount = 0
  for (const [, name] of source.matchAll(SQL_TOKENS)) {
    if (name === undefined || names.has(name)) continue

    const index =
      name.startsWith('?') && name.length > 1
        ? Number(name.slice(1))
        : parameterCount + 1
    parameterCount = Math.max(parameterCount, index)
    // SQLite keeps the first name for a numbered slot. A plain ? leaves it unnamed.
    if (name !== '?' && !namedIndices.has(index)) {
      names.set(name, index)
      namedIndices.add(index)
    }
  }
  return { names, namedIndices, parameterCount }
}

function expandBatchCommands(
  commands: BatchQueryCommand[],
): ExpandedBatchCommand[] {
  const expanded: ExpandedBatchCommand[] = []
  for (const { query, params } of commands) {
    if (Array.isArray(params) && params.length === 0) continue
    if (isNestedParams(params)) {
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
  params: BatchQueryCommand['params'],
): params is SQLiteQueryBindings[] {
  return (
    Array.isArray(params) &&
    params.every(
      (value) =>
        value !== null &&
        typeof value === 'object' &&
        !(value instanceof ArrayBuffer),
    )
  )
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
