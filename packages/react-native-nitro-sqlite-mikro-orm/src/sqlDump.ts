// Adapted from public-domain SQLite complete.c. The start and empty states
// coincide here because empty statements are skipped.
const transitions = [
  // ;  other explain create temp trigger end
  [0, 1, 2, 3, 1, 1, 1], // Start
  [0, 1, 1, 1, 1, 1, 1], // Normal
  [0, 2, 1, 3, 1, 1, 1], // EXPLAIN
  [0, 1, 1, 1, 3, 4, 1], // CREATE
  [5, 4, 4, 4, 4, 4, 4], // Trigger body
  [5, 4, 4, 4, 4, 4, 6], // Trigger body followed by ;
  [0, 4, 4, 4, 4, 4, 4], // Trigger body followed by ; END
] as const

type State = (typeof transitions)[number][number]
type KeywordToken = 2 | 3 | 4 | 5 | 6
type TransactionStart = 'begin' | 'savepoint'
const keywords: ReadonlyMap<string, KeywordToken> = new Map([
  ['explain', 2],
  ['create', 3],
  ['temp', 4],
  ['temporary', 4],
  ['trigger', 5],
  ['end', 6],
])

/** @internal Yield original SQL and identify statements that can open a transaction. */
export function* readDumpStatements(
  dump: string,
): Generator<{ sql: string; transactionStart?: TransactionStart }> {
  const terminator = dump.indexOf('\0')
  const sql = terminator === -1 ? dump : dump.slice(0, terminator)
  let state: State = 0
  let start = 0
  let offset = 0
  let parenthesisDepth = 0
  let transactionStart: TransactionStart | undefined

  while (offset < sql.length) {
    const character = sql.charAt(offset++)
    if (isSqlWhitespace(character) || character === '\uFEFF') continue

    if (character === '-' && sql.charAt(offset) === '-') {
      const newline = sql.indexOf('\n', offset + 1)
      offset = newline === -1 ? sql.length : newline + 1
      continue
    }

    if (
      character === '/' &&
      sql.charAt(offset) === '*' &&
      offset + 1 < sql.length
    ) {
      const end = sql.indexOf('*/', offset + 1)
      offset = end === -1 ? sql.length : end + 2
      continue
    }

    // Virtual-table module arguments can contain semicolon tokens.
    if (character === ';' && parenthesisDepth === 0) {
      const hasStatement = state !== 0
      state = transitions[state][0]
      if (state === 0) {
        if (hasStatement)
          yield { sql: sql.slice(start, offset), transactionStart }
        start = offset
        transactionStart = undefined
      }
      continue
    }

    if (character === '(') {
      parenthesisDepth++
    } else if (character === ')' && parenthesisDepth > 0) {
      parenthesisDepth--
    } else if (character === "'" || character === '"' || character === '`') {
      offset = findQuotedEnd(sql, offset, character)
    } else if (character === '[') {
      const end = sql.indexOf(']', offset)
      offset = end === -1 ? sql.length : end + 1
    } else if ('$:@#'.includes(character)) {
      // SQLite's tokenizer also accepts Tcl-style parameter suffixes.
      offset = findParameterEnd(sql, offset)
    } else if (isIdentifierCharacter(sql, offset - 1)) {
      const identifierStart = offset - 1
      while (isIdentifierCharacter(sql, offset)) offset++
      const word = sql.slice(identifierStart, offset).toLowerCase()
      if (state === 0 && (word === 'begin' || word === 'savepoint')) {
        transactionStart = word
      }
      state = transitions[state][keywords.get(word) ?? 1]
      continue
    }

    state = transitions[state][1]
  }

  // SQLite accepts a final statement without a semicolon and reports incomplete SQL itself.
  if (state !== 0) yield { sql: sql.slice(start), transactionStart }
}

function findQuotedEnd(sql: string, offset: number, quote: string): number {
  let end = sql.indexOf(quote, offset)
  while (end !== -1 && sql.charAt(end + 1) === quote) {
    end = sql.indexOf(quote, end + 2)
  }
  return end === -1 ? sql.length : end + 1
}

function findParameterEnd(sql: string, offset: number): number {
  let hasName = false
  while (offset < sql.length) {
    if (isIdentifierCharacter(sql, offset)) {
      hasName = true
      offset++
    } else if (sql.startsWith('::', offset)) {
      offset += 2
    } else {
      break
    }
  }
  if (!hasName || sql.charAt(offset) !== '(') return offset

  offset++
  while (offset < sql.length) {
    const character = sql.charAt(offset)
    if (character === ')') return offset + 1
    if (isSqlWhitespace(character)) break
    offset++
  }
  return offset
}

function isSqlWhitespace(character: string): boolean {
  return ' \t\r\n\f\v'.includes(character)
}

function isIdentifierCharacter(sql: string, offset: number): boolean {
  const character = sql.charCodeAt(offset)
  return (
    (character >= 48 && character <= 57) ||
    (character >= 65 && character <= 90) ||
    (character >= 97 && character <= 122) ||
    character === 95 ||
    character === 36 ||
    character >= 128
  )
}
