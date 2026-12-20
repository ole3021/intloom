function syntaxError(offset, message) {
  const error = new SyntaxError(`${message} at offset ${offset}`)
  error.code = 'SQL_PARSE_ERROR'
  return error
}

function* tokenize(query) {
  const pattern = /\s+|([A-Za-z_][A-Za-z0-9_]*)|([+-]?(?:\d+(?:\.\d*)?|\.\d+))|('(?:''|[^'])*')|(!=|<=|>=|[=<>*,();])|(.)/gy
  for (const match of query.matchAll(pattern)) {
    const [text, word, number, string, symbol, unexpected] = match
    const offset = match.index
    if (word !== undefined) yield { kind: 'word', text, offset }
    else if (number !== undefined) yield { kind: 'number', text, offset }
    else if (string !== undefined) yield { kind: 'string', text, offset }
    else if (symbol !== undefined) yield { kind: 'symbol', text, offset }
    else if (unexpected !== undefined) {
      throw syntaxError(offset, unexpected === "'" ? 'Unterminated string' : 'Unexpected character')
    }
  }
  yield { kind: 'end', text: '', offset: query.length }
}

const comparisons = new Set(['=', '!=', '>', '>=', '<', '<='])

export function parse(query) {
  if (typeof query !== 'string') {
    const error = new TypeError('Query must be a string')
    error.code = 'QUERY_TYPE_ERROR'
    throw error
  }

  const tokens = tokenize(query)
  let token = tokens.next().value

  function advance() {
    const previous = token
    token = tokens.next().value
    return previous.text
  }

  function consume(expected) {
    const spelling = token.kind === 'word' ? token.text.toUpperCase() : token.text
    if (spelling !== expected) return false
    advance()
    return true
  }

  function expect(expected) {
    if (!consume(expected)) throw syntaxError(token.offset, `Expected ${expected}`)
  }

  function identifier() {
    if (token.kind !== 'word') throw syntaxError(token.offset, 'Expected an identifier')
    return advance()
  }

  function projection() {
    if (consume('*')) return [{ kind: 'star' }]
    const name = identifier()
    if (consume('(')) {
      const fn = name.toUpperCase()
      let aggregate
      if (fn === 'COUNT') {
        expect('*')
        aggregate = { kind: 'count' }
      } else if (fn === 'SUM') {
        aggregate = { kind: 'sum', name: identifier() }
      } else {
        throw syntaxError(token.offset, `Unsupported function ${name}`)
      }
      expect(')')
      return [aggregate]
    }
    const columns = [{ kind: 'column', name }]
    while (consume(',')) columns.push({ kind: 'column', name: identifier() })
    return columns
  }

  function literal() {
    if (token.kind === 'string') return advance().slice(1, -1).replaceAll("''", "'")
    if (token.kind === 'number') {
      const value = Number(token.text)
      if (!Number.isFinite(value)) throw syntaxError(token.offset, 'Expected a finite number')
      advance()
      return value
    }
    if (consume('TRUE')) return true
    if (consume('FALSE')) return false
    if (consume('NULL')) return null
    throw syntaxError(token.offset, 'Expected a literal')
  }

  expect('SELECT')
  const select = projection()
  expect('FROM')
  if (token.text !== 'data') throw syntaxError(token.offset, 'Expected table data')
  const table = advance()

  const where = []
  if (consume('WHERE')) {
    do {
      const column = identifier()
      if (!comparisons.has(token.text)) throw syntaxError(token.offset, 'Expected a comparison operator')
      const op = advance()
      where.push({ column, op, value: literal() })
    } while (consume('AND'))
  }

  let orderBy = null
  if (consume('ORDER')) {
    if (select[0].kind === 'count' || select[0].kind === 'sum') {
      throw syntaxError(token.offset, 'ORDER BY is invalid with an aggregate')
    }
    expect('BY')
    const column = identifier()
    let direction = 'ASC'
    if (consume('DESC')) direction = 'DESC'
    else consume('ASC')
    orderBy = { column, direction }
  }

  let limit = null
  if (consume('LIMIT')) {
    if (token.kind !== 'number' || !/^\d+$/.test(token.text) || !Number.isFinite(Number(token.text))) {
      throw syntaxError(token.offset, 'Expected a nonnegative integer limit')
    }
    limit = Number(advance())
  }
  consume(';')
  if (token.kind !== 'end') throw syntaxError(token.offset, 'Unexpected trailing token')
  return { select, table, where, orderBy, limit }
}
