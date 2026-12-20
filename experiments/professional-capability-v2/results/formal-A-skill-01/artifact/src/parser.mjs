function syntaxError(message, offset) {
  return Object.assign(new SyntaxError(`${message} at offset ${offset}`), {
    code: 'SQL_PARSE_ERROR',
  });
}

function* tokenize(query) {
  const pattern = /(?<word>[A-Za-z_][A-Za-z0-9_]*)|(?<number>[+-]?(?:[0-9]+(?:\.[0-9]*)?|\.[0-9]+))|(?<string>'(?:[^']|'')*')|(?<operator>!=|<=|>=|[=<>])|(?<symbol>[*,();])|\s+|(?<invalid>[\s\S])/g;
  for (const match of query.matchAll(pattern)) {
    const kind = Object.keys(match.groups).find(key => match.groups[key] !== undefined);
    if (kind === 'invalid') {
      const message = match[0] === "'" ? 'Unterminated string' : 'Unexpected character';
      throw syntaxError(message, match.index);
    }
    if (kind) yield { kind, text: match[0], offset: match.index };
  }
  yield { kind: 'end', text: '', offset: query.length };
}

class TokenStream {
  constructor(query) {
    this.tokens = tokenize(query);
    this.advance();
  }

  advance() {
    const previous = this.current;
    this.current = this.tokens.next().value;
    return previous;
  }

  accept(text) {
    if (this.current.text.toUpperCase() !== text) return false;
    this.advance();
    return true;
  }

  expect(text) {
    if (!this.accept(text)) throw syntaxError(`Expected ${text}`, this.current.offset);
  }

  read(kind) {
    if (this.current.kind !== kind) {
      throw syntaxError(`Expected ${kind}`, this.current.offset);
    }
    return this.advance();
  }
}

function projection(stream) {
  if (stream.accept('*')) return [{ kind: 'star' }];

  const first = stream.read('word').text;
  const functionName = first.toUpperCase();
  if ((functionName === 'COUNT' || functionName === 'SUM') && stream.accept('(')) {
    let aggregate;
    if (functionName === 'COUNT') {
      stream.expect('*');
      aggregate = { kind: 'count' };
    } else {
      aggregate = { kind: 'sum', name: stream.read('word').text };
    }
    stream.expect(')');
    return [aggregate];
  }

  const columns = [{ kind: 'column', name: first }];
  while (stream.accept(',')) columns.push({ kind: 'column', name: stream.read('word').text });
  return columns;
}

function finiteNumber(token) {
  const value = Number(token.text);
  if (!Number.isFinite(value)) throw syntaxError('Number must be finite', token.offset);
  return value;
}

function literal(stream) {
  if (stream.current.kind === 'string') {
    return stream.advance().text.slice(1, -1).replaceAll("''", "'");
  }
  if (stream.current.kind === 'number') return finiteNumber(stream.advance());
  if (stream.accept('TRUE')) return true;
  if (stream.accept('FALSE')) return false;
  if (stream.accept('NULL')) return null;
  throw syntaxError('Expected literal', stream.current.offset);
}

/** Parse one StreamQL SELECT statement into its projection, source and clauses. */
export function parse(query) {
  if (typeof query !== 'string') {
    throw Object.assign(new TypeError('Query must be a string'), { code: 'QUERY_TYPE_ERROR' });
  }

  const stream = new TokenStream(query);
  stream.expect('SELECT');
  const select = projection(stream);
  stream.expect('FROM');
  const table = stream.read('word');
  if (table.text !== 'data') throw syntaxError('Expected table data', table.offset);

  const where = [];
  if (stream.accept('WHERE')) {
    do {
      const column = stream.read('word').text;
      const op = stream.read('operator').text;
      where.push({ column, op, value: literal(stream) });
    } while (stream.accept('AND'));
  }

  let orderBy = null;
  if (stream.accept('ORDER')) {
    if (select[0].kind === 'count' || select[0].kind === 'sum') {
      throw syntaxError('ORDER BY cannot be used with an aggregate', stream.current.offset);
    }
    stream.expect('BY');
    const column = stream.read('word').text;
    let direction = 'ASC';
    if (stream.accept('DESC')) direction = 'DESC';
    else stream.accept('ASC');
    orderBy = { column, direction };
  }

  let limit = null;
  if (stream.accept('LIMIT')) {
    const token = stream.read('number');
    if (!/^[0-9]+$/.test(token.text)) {
      throw syntaxError('LIMIT must be a nonnegative integer', token.offset);
    }
    limit = finiteNumber(token);
  }

  stream.accept(';');
  if (stream.current.kind !== 'end') throw syntaxError('Unexpected token', stream.current.offset);
  return { select, table: table.text, where, orderBy, limit };
}
