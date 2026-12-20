function syntaxError(message, offset) {
  return Object.assign(new SyntaxError(`${message} at offset ${offset}`), {
    code: 'SQL_PARSE_ERROR',
  });
}

class Parser {
  constructor(query) {
    this.query = query;
    // The sticky flag requires each token to begin where the previous one ended.
    this.scanner = /\s+|[A-Za-z_]\w*|[+-]?(?:\d+(?:\.\d*)?|\.\d+)|'(?:[^']|'')*'|!=|<=|>=|[<>=(),*;]/y;
    this.advance();
  }

  advance() {
    const previous = this.token;
    do {
      this.offset = this.scanner.lastIndex;
      if (this.offset === this.query.length) {
        this.token = '';
        break;
      }
      const match = this.scanner.exec(this.query);
      if (!match) throw syntaxError('Unexpected character or unterminated string', this.offset);
      this.token = match[0];
    } while (/^\s/.test(this.token));
    return previous;
  }

  accept(expected) {
    if (this.token.toUpperCase() !== expected) return false;
    this.advance();
    return true;
  }

  expect(expected) {
    if (!this.accept(expected)) throw syntaxError(`Expected ${expected}`, this.offset);
  }

  identifier() {
    if (!/^[A-Za-z_]/.test(this.token)) throw syntaxError('Expected an identifier', this.offset);
    return this.advance();
  }

  projection() {
    if (this.accept('*')) return [{ kind: 'star' }];

    const name = this.identifier();
    if (this.accept('(')) {
      let aggregate;
      switch (name.toUpperCase()) {
        case 'COUNT':
          this.expect('*');
          aggregate = { kind: 'count' };
          break;
        case 'SUM':
          aggregate = { kind: 'sum', name: this.identifier() };
          break;
        default:
          throw syntaxError('Expected COUNT or SUM', this.offset);
      }
      this.expect(')');
      return [aggregate];
    }

    const columns = [{ kind: 'column', name }];
    while (this.accept(',')) columns.push({ kind: 'column', name: this.identifier() });
    return columns;
  }

  literal() {
    if (this.token.startsWith("'")) return this.advance().slice(1, -1).replaceAll("''", "'");
    if (this.accept('TRUE')) return true;
    if (this.accept('FALSE')) return false;
    if (this.accept('NULL')) return null;
    if (/^[+\-.\d]/.test(this.token)) {
      const value = Number(this.token);
      if (!Number.isFinite(value)) throw syntaxError('Expected a finite number', this.offset);
      this.advance();
      return value;
    }
    throw syntaxError('Expected a literal', this.offset);
  }

  predicate() {
    const column = this.identifier();
    if (!['=', '!=', '>', '>=', '<', '<='].includes(this.token)) {
      throw syntaxError('Expected a comparison operator', this.offset);
    }
    const op = this.advance();
    return { column, op, value: this.literal() };
  }

  statement() {
    this.expect('SELECT');
    const select = this.projection();
    this.expect('FROM');
    if (this.token !== 'data') throw syntaxError('Expected table data', this.offset);
    const table = this.advance();

    const where = [];
    if (this.accept('WHERE')) {
      do {
        where.push(this.predicate());
      } while (this.accept('AND'));
    }

    let orderBy = null;
    if (this.accept('ORDER')) {
      if (['count', 'sum'].includes(select[0].kind)) {
        throw syntaxError('ORDER BY cannot be used with an aggregate', this.offset);
      }
      this.expect('BY');
      const column = this.identifier();
      const direction = ['ASC', 'DESC'].includes(this.token.toUpperCase())
        ? this.advance().toUpperCase()
        : 'ASC';
      orderBy = { column, direction };
    }

    let limit = null;
    if (this.accept('LIMIT')) {
      if (!/^\d+$/.test(this.token) || !Number.isFinite(Number(this.token))) {
        throw syntaxError('Expected a nonnegative integer', this.offset);
      }
      limit = Number(this.advance());
    }

    this.accept(';');
    if (this.token !== '') throw syntaxError('Unexpected trailing input', this.offset);
    return { select, table, where, orderBy, limit };
  }
}

export function parse(query) {
  if (typeof query !== 'string') {
    throw Object.assign(new TypeError('Query must be a string'), { code: 'QUERY_TYPE_ERROR' });
  }
  return new Parser(query).statement();
}
