function syntaxError(message, offset) {
  return Object.assign(new SyntaxError(`${message} at offset ${offset}`), {
    code: 'SQL_PARSE_ERROR',
  });
}

function stringEnd(query, start) {
  let cursor = start + 1;
  while (cursor < query.length) {
    const quote = query.indexOf("'", cursor);
    if (quote === -1) break;
    if (query[quote + 1] !== "'") return quote + 1;
    cursor = quote + 2;
  }
  throw syntaxError('Unterminated string', start);
}

function* tokenize(query) {
  const pattern = /\s+|[A-Za-z_][A-Za-z0-9_]*|[+-]?(?:\d+(?:\.\d*)?|\.\d+)|'|!=|<=|>=|[=<>*,();]/y;
  while (pattern.lastIndex < query.length) {
    const offset = pattern.lastIndex;
    const match = pattern.exec(query);
    if (!match) throw syntaxError('Unexpected character', offset);
    let [raw] = match;
    if (/\s/.test(raw[0])) continue;
    if (raw === "'") {
      pattern.lastIndex = stringEnd(query, offset);
      raw = query.slice(offset, pattern.lastIndex);
    }
    yield { raw, offset };
  }
  yield { raw: '', offset: query.length };
}

/** Parse a StreamQL statement into its projection, table, predicates, order and limit. */
export function parse(query) {
  if (typeof query !== 'string') {
    throw Object.assign(new TypeError('Query must be a string'), { code: 'QUERY_TYPE_ERROR' });
  }

  const tokens = tokenize(query);
  let token = tokens.next().value;

  function take() {
    const { raw } = token;
    token = tokens.next().value;
    return raw;
  }

  function accept(expected) {
    if (token.raw.length !== expected.length || token.raw.toUpperCase() !== expected) return false;
    take();
    return true;
  }

  function expect(expected) {
    if (!accept(expected)) throw syntaxError(`Expected ${expected}`, token.offset);
  }

  function column() {
    if (!/^[A-Za-z_]/.test(token.raw)) throw syntaxError('Expected a column name', token.offset);
    return take();
  }

  function projection() {
    if (accept('*')) return [{ kind: 'star' }];
    const name = column();
    if (accept('(')) {
      switch (name.toUpperCase()) {
        case 'COUNT':
          expect('*');
          expect(')');
          return [{ kind: 'count' }];
        case 'SUM': {
          const argument = column();
          expect(')');
          return [{ kind: 'sum', name: argument }];
        }
        default:
          throw syntaxError('Expected COUNT or SUM', token.offset);
      }
    }
    const columns = [{ kind: 'column', name }];
    while (accept(',')) columns.push({ kind: 'column', name: column() });
    return columns;
  }

  function literal() {
    if (token.raw.startsWith("'")) return take().slice(1, -1).replaceAll("''", "'");
    if (accept('TRUE')) return true;
    if (accept('FALSE')) return false;
    if (accept('NULL')) return null;
    if (/^[+.\d-]/.test(token.raw)) {
      const value = Number(token.raw);
      if (!Number.isFinite(value)) throw syntaxError('Expected a finite number', token.offset);
      take();
      return value;
    }
    throw syntaxError('Expected a literal', token.offset);
  }

  expect('SELECT');
  const select = projection();
  expect('FROM');
  if (token.raw !== 'data') throw syntaxError('Expected table data', token.offset);
  const table = take();

  const where = [];
  if (accept('WHERE')) {
    do {
      const name = column();
      if (!['=', '!=', '>', '<', '>=', '<='].includes(token.raw)) {
        throw syntaxError('Expected a comparison operator', token.offset);
      }
      where.push({ column: name, op: take(), value: literal() });
    } while (accept('AND'));
  }

  let orderBy = null;
  if (accept('ORDER')) {
    if (select[0].kind === 'count' || select[0].kind === 'sum') {
      throw syntaxError('ORDER BY is invalid with an aggregate', token.offset);
    }
    expect('BY');
    const name = column();
    let direction = 'ASC';
    if (accept('DESC')) direction = 'DESC';
    else accept('ASC');
    orderBy = { column: name, direction };
  }

  let limit = null;
  if (accept('LIMIT')) {
    if (!/^\d+$/.test(token.raw) || !Number.isFinite(Number(token.raw))) {
      throw syntaxError('Expected a nonnegative integer limit', token.offset);
    }
    limit = Number(take());
  }

  accept(';');
  if (token.raw !== '') throw syntaxError('Unexpected trailing token', token.offset);
  return { select, table, where, orderBy, limit };
}
