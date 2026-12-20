function syntaxError(message, offset) {
  const error = new SyntaxError(`${message} at offset ${offset}`);
  error.code = 'SQL_PARSE_ERROR';
  return error;
}

function* tokenize(query) {
  // Sticky matching keeps an unrecognized character from being skipped.
  const pattern = /\s+|[A-Za-z_]\w*|[+-]?(?:\d+(?:\.\d*)?|\.\d+)|'[^']*(?:''[^']*)*'|!=|[<>]=?|[=*,();]/y;
  while (pattern.lastIndex < query.length) {
    const offset = pattern.lastIndex;
    const match = pattern.exec(query);
    if (!match) {
      const message = query[offset] === "'" ? 'Unterminated string' : 'Unexpected character';
      throw syntaxError(message, offset);
    }
    if (!/^\s/.test(match[0])) yield { text: match[0], offset };
  }
  yield { text: '', offset: query.length };
}

const comparisonOperators = new Set(['=', '!=', '>', '>=', '<', '<=']);

export function parse(query) {
  if (typeof query !== 'string') {
    const error = new TypeError('Query must be a string');
    error.code = 'QUERY_TYPE_ERROR';
    throw error;
  }

  const tokens = tokenize(query);
  let token = tokens.next().value;

  function advance() {
    const text = token.text;
    token = tokens.next().value;
    return text;
  }

  function accept(expected) {
    if (token.text.toUpperCase() !== expected) return false;
    advance();
    return true;
  }

  function expect(expected) {
    if (!accept(expected)) throw syntaxError(`Expected ${expected}`, token.offset);
  }

  function identifier() {
    if (!/^[A-Za-z_]/.test(token.text)) throw syntaxError('Expected identifier', token.offset);
    return advance();
  }

  function selection() {
    if (accept('*')) return [{ kind: 'star' }];
    const first = identifier();
    if (accept('(')) {
      let item;
      switch (first.toUpperCase()) {
        case 'COUNT':
          expect('*');
          item = { kind: 'count' };
          break;
        case 'SUM':
          item = { kind: 'sum', name: identifier() };
          break;
        default:
          throw syntaxError('Expected COUNT or SUM', token.offset);
      }
      expect(')');
      return [item];
    }
    const columns = [{ kind: 'column', name: first }];
    while (accept(',')) columns.push({ kind: 'column', name: identifier() });
    return columns;
  }

  function literal() {
    if (token.text.startsWith("'")) return advance().slice(1, -1).replaceAll("''", "'");
    if (accept('TRUE')) return true;
    if (accept('FALSE')) return false;
    if (accept('NULL')) return null;
    if (/^[+.\d-]/.test(token.text) && Number.isFinite(Number(token.text))) {
      return Number(advance());
    }
    throw syntaxError('Expected a finite number, boolean, null, or quoted string', token.offset);
  }

  expect('SELECT');
  const select = selection();
  expect('FROM');
  if (token.text !== 'data') throw syntaxError('Expected table data', token.offset);
  advance();

  const where = [];
  if (accept('WHERE')) {
    do {
      const column = identifier();
      if (!comparisonOperators.has(token.text)) throw syntaxError('Expected comparison operator', token.offset);
      const op = advance();
      where.push({ column, op, value: literal() });
    } while (accept('AND'));
  }

  let orderBy = null;
  if (accept('ORDER')) {
    if (select[0].kind === 'count' || select[0].kind === 'sum') {
      throw syntaxError('Aggregates do not support ORDER BY', token.offset);
    }
    expect('BY');
    const column = identifier();
    let direction = 'ASC';
    if (accept('DESC')) direction = 'DESC';
    else accept('ASC');
    orderBy = { column, direction };
  }

  let limit = null;
  if (accept('LIMIT')) {
    if (!/^\d+$/.test(token.text) || !Number.isFinite(Number(token.text))) {
      throw syntaxError('Expected a nonnegative integer limit', token.offset);
    }
    limit = Number(advance());
  }

  accept(';');
  if (token.text !== '') throw syntaxError('Unexpected trailing token', token.offset);
  return { select, table: 'data', where, orderBy, limit };
}
