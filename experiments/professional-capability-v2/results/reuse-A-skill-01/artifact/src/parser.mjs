const identifier = /^[A-Za-z_][A-Za-z0-9_]*$/;
const comparisons = new Set(['=', '!=', '>', '>=', '<', '<=']);

function parseError(message, offset) {
  return Object.assign(new Error(`${message} at offset ${offset}`), {
    code: 'SQL_PARSE_ERROR',
  });
}

// Sticky matching consumes the entire input, including whitespace between tokens.
// Each parser has its own cursor, and only needs one token of lookahead.
function* tokens(query) {
  const pattern = /\s+|[A-Za-z_][A-Za-z0-9_]*|'(?:''|[^'])*'|[+-]?(?:\d+(?:\.\d*)?|\.\d+)|!=|>=|<=|[=><*,();]/y;
  while (pattern.lastIndex < query.length) {
    const offset = pattern.lastIndex;
    const match = pattern.exec(query);
    if (!match) {
      const message = query[offset] === "'" ? 'Unterminated string' : 'Unexpected character';
      throw parseError(message, offset);
    }
    if (!/^\s/.test(match[0])) yield { text: match[0], offset };
  }
  yield { text: '', offset: query.length };
}

export function parse(query) {
  if (typeof query !== 'string') {
    throw Object.assign(new TypeError('Query must be a string'), { code: 'QUERY_TYPE_ERROR' });
  }
  const stream = tokens(query);
  let token = stream.next().value;

  function take() {
    const { text } = token;
    token = stream.next().value;
    return text;
  }

  function accept(word) {
    if (token.text.toUpperCase() !== word) return false;
    take();
    return true;
  }

  function expect(word) {
    if (!accept(word)) throw parseError(`Expected ${word}`, token.offset);
  }

  function column() {
    if (!identifier.test(token.text)) throw parseError('Expected column name', token.offset);
    return take();
  }

  function projection() {
    if (accept('*')) return [{ kind: 'star' }];
    const name = column();
    const functionName = name.toUpperCase();
    if ((functionName === 'COUNT' || functionName === 'SUM') && accept('(')) {
      let item;
      if (functionName === 'COUNT') {
        expect('*');
        item = { kind: 'count' };
      } else {
        item = { kind: 'sum', name: column() };
      }
      expect(')');
      return [item];
    }
    const items = [{ kind: 'column', name }];
    while (accept(',')) items.push({ kind: 'column', name: column() });
    return items;
  }

  function literal() {
    const { text, offset } = token;
    if (text.startsWith("'")) return take().slice(1, -1).replaceAll("''", "'");
    if (accept('NULL')) return null;
    if (accept('TRUE')) return true;
    if (accept('FALSE')) return false;
    const value = Number(text);
    if (text !== '' && Number.isFinite(value)) {
      take();
      return value;
    }
    throw parseError('Expected a finite number, string, boolean or null', offset);
  }

  expect('SELECT');
  const select = projection();
  expect('FROM');
  if (token.text !== 'data') throw parseError('Expected table data', token.offset);
  take();

  const where = [];
  if (accept('WHERE')) {
    do {
      const name = column();
      if (!comparisons.has(token.text)) throw parseError('Expected comparison operator', token.offset);
      const op = take();
      where.push({ column: name, op, value: literal() });
    } while (accept('AND'));
  }

  let orderBy = null;
  if (accept('ORDER')) {
    if (select[0].kind === 'count' || select[0].kind === 'sum') {
      throw parseError('ORDER BY is invalid for aggregates', token.offset);
    }
    expect('BY');
    const name = column();
    const direction = /^(ASC|DESC)$/i.test(token.text) ? take().toUpperCase() : 'ASC';
    orderBy = { column: name, direction };
  }

  let limit = null;
  if (accept('LIMIT')) {
    if (!/^\d+$/.test(token.text) || !Number.isFinite(Number(token.text))) {
      throw parseError('Expected a nonnegative integer LIMIT', token.offset);
    }
    limit = Number(take());
  }

  accept(';');
  if (token.text !== '') throw parseError('Unexpected trailing token', token.offset);
  return { select, table: 'data', where, orderBy, limit };
}
