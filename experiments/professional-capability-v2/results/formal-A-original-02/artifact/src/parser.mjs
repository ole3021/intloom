// The sticky expression must start at the cursor so an invalid character
// between valid tokens can never be skipped.
class Tokens {
  constructor(query) {
    this.query = query;
    this.pattern = /\s+|[A-Za-z_][A-Za-z0-9_]*|[+-]?(?:\d+(?:\.\d*)?|\.\d+)|'(?:''|[^'])*'|!=|[<>]=?|[=*,();]/y;
    this.advance();
  }

  advance() {
    const previous = this.text;
    do {
      this.offset = this.pattern.lastIndex;
      if (this.offset === this.query.length) {
        this.text = '';
        break;
      }
      const match = this.pattern.exec(this.query);
      if (!match) {
        this.fail(this.query[this.offset] === "'" ? 'Unterminated string' : 'Unexpected character');
      }
      this.text = match[0];
    } while (/^\s/.test(this.text));
    return previous;
  }

  fail(message) {
    const error = new Error(`${message} at offset ${this.offset}`);
    error.code = 'SQL_PARSE_ERROR';
    throw error;
  }

  accept(expected) {
    if (this.text.toUpperCase() !== expected) return false;
    this.advance();
    return true;
  }

  expect(expected) {
    if (!this.accept(expected)) this.fail(`Expected ${expected}`);
  }

  identifier() {
    if (!/^[A-Za-z_]/.test(this.text)) this.fail('Expected a column name');
    return this.advance();
  }
}

function projection(tokens) {
  if (tokens.accept('*')) return [{ kind: 'star' }];

  const first = tokens.identifier();
  if (tokens.accept('(')) {
    let aggregate;
    switch (first.toUpperCase()) {
      case 'COUNT':
        tokens.expect('*');
        aggregate = { kind: 'count' };
        break;
      case 'SUM':
        aggregate = { kind: 'sum', name: tokens.identifier() };
        break;
      default:
        tokens.fail('Unknown aggregate function');
    }
    tokens.expect(')');
    return [aggregate];
  }

  const columns = [{ kind: 'column', name: first }];
  while (tokens.accept(',')) columns.push({ kind: 'column', name: tokens.identifier() });
  return columns;
}

function literal(tokens) {
  const raw = tokens.text;
  if (raw.startsWith("'")) return tokens.advance().slice(1, -1).replaceAll("''", "'");
  if (tokens.accept('TRUE')) return true;
  if (tokens.accept('FALSE')) return false;
  if (tokens.accept('NULL')) return null;
  if (/^[+.\d-]/.test(raw) && Number.isFinite(Number(raw))) {
    tokens.advance();
    return Number(raw);
  }
  tokens.fail('Expected a finite number, string, boolean or null');
}

const comparisons = new Set(['=', '!=', '>', '>=', '<', '<=']);

/** Parse one StreamQL statement and return its projection, source and clauses. */
export function parse(query) {
  if (typeof query !== 'string') {
    const error = new TypeError('Query must be a string');
    error.code = 'QUERY_TYPE_ERROR';
    throw error;
  }
  const tokens = new Tokens(query);
  tokens.expect('SELECT');
  const select = projection(tokens);
  tokens.expect('FROM');
  if (tokens.text !== 'data') tokens.fail('Expected table data');
  const table = tokens.advance();

  const where = [];
  if (tokens.accept('WHERE')) {
    do {
      const column = tokens.identifier();
      if (!comparisons.has(tokens.text)) tokens.fail('Expected a comparison operator');
      const op = tokens.advance();
      where.push({ column, op, value: literal(tokens) });
    } while (tokens.accept('AND'));
  }

  let orderBy = null;
  if (tokens.accept('ORDER')) {
    if (select[0].kind === 'count' || select[0].kind === 'sum') {
      tokens.fail('ORDER BY is invalid with an aggregate');
    }
    tokens.expect('BY');
    const column = tokens.identifier();
    let direction = 'ASC';
    if (['ASC', 'DESC'].includes(tokens.text.toUpperCase())) {
      direction = tokens.advance().toUpperCase();
    }
    orderBy = { column, direction };
  }

  let limit = null;
  if (tokens.accept('LIMIT')) {
    if (!/^\d+$/.test(tokens.text) || !Number.isFinite(Number(tokens.text))) {
      tokens.fail('Expected a nonnegative integer limit');
    }
    limit = Number(tokens.advance());
  }
  tokens.accept(';');
  if (tokens.text !== '') tokens.fail('Unexpected trailing token');
  return { select, table, where, orderBy, limit };
}
