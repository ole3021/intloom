function syntaxError(message, offset) {
  return Object.assign(new SyntaxError(`${message} at offset ${offset}`), {
    code: 'SQL_PARSE_ERROR',
  });
}

function* tokenize(query) {
  const pattern = /\s+|[A-Za-z_][A-Za-z0-9_]*|'(?:[^']|'')*'|[+-]?(?:\d+(?:\.\d*)?|\.\d+)|!=|<=|>=|[=<>(),*;]/y;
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

const comparisons = new Set(['=', '!=', '>', '>=', '<', '<=']);

/** Parse one StreamQL statement. Offsets in syntax errors are zero-based. */
export function parse(query) {
  if (typeof query !== 'string') {
    throw Object.assign(new TypeError('Query must be a string'), { code: 'QUERY_TYPE_ERROR' });
  }

  const tokens = tokenize(query);
  let current = tokens.next().value;

  function read() {
    const { text } = current;
    current = tokens.next().value;
    return text;
  }

  function take(token) {
    if (current.text.toUpperCase() !== token) return false;
    read();
    return true;
  }

  function expect(token) {
    if (!take(token)) throw syntaxError(`Expected ${token}`, current.offset);
  }

  function identifier() {
    if (!/^[A-Za-z_]/.test(current.text)) throw syntaxError('Expected identifier', current.offset);
    return read();
  }

  function projection() {
    if (take('*')) return [{ kind: 'star' }];
    const name = identifier();
    if (name.toUpperCase() === 'COUNT' && take('(')) {
      expect('*');
      expect(')');
      return [{ kind: 'count' }];
    }
    if (name.toUpperCase() === 'SUM' && take('(')) {
      const column = identifier();
      expect(')');
      return [{ kind: 'sum', name: column }];
    }
    const columns = [{ kind: 'column', name }];
    while (take(',')) columns.push({ kind: 'column', name: identifier() });
    return columns;
  }

  function finiteNumber() {
    const value = Number(current.text);
    if (!Number.isFinite(value)) throw syntaxError('Expected finite number', current.offset);
    read();
    return value;
  }

  function literal() {
    if (current.text.startsWith("'")) return read().slice(1, -1).replaceAll("''", "'");
    if (/^[+\d.-]/.test(current.text)) return finiteNumber();
    if (take('TRUE')) return true;
    if (take('FALSE')) return false;
    if (take('NULL')) return null;
    throw syntaxError('Expected literal', current.offset);
  }

  expect('SELECT');
  const select = projection();
  expect('FROM');
  if (current.text !== 'data') throw syntaxError('Expected table data', current.offset);
  const table = read();

  const where = [];
  if (take('WHERE')) {
    do {
      const column = identifier();
      if (!comparisons.has(current.text)) throw syntaxError('Expected comparison operator', current.offset);
      const op = read();
      where.push({ column, op, value: literal() });
    } while (take('AND'));
  }

  let orderBy = null;
  if (take('ORDER')) {
    if (select[0].kind === 'count' || select[0].kind === 'sum') {
      throw syntaxError('ORDER BY cannot be used with an aggregate', current.offset);
    }
    expect('BY');
    const column = identifier();
    let direction = 'ASC';
    if (take('DESC')) direction = 'DESC';
    else take('ASC');
    orderBy = { column, direction };
  }

  let limit = null;
  if (take('LIMIT')) {
    if (!/^\d+$/.test(current.text)) throw syntaxError('Expected nonnegative integer', current.offset);
    limit = finiteNumber();
  }
  take(';');
  if (current.text !== '') throw syntaxError('Unexpected trailing token', current.offset);
  return { select, table, where, orderBy, limit };
}
