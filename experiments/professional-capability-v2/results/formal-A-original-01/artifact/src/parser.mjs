function queryError(code, message) {
  return Object.assign(new Error(message), { code });
}

const comparisons = new Set(["=", "!=", ">", ">=", "<", "<="]);

class Parser {
  // Sticky matching prevents the scanner from skipping unrecognized input.
  tokenPattern = /\s+|[A-Za-z_]\w*|[+-]?(?:\d+(?:\.\d*)?|\.\d+)|'(?:[^']|'')*'|!=|>=|<=|[,*()=<>;]/y;

  constructor(query) {
    this.query = query;
    this.advance();
  }

  syntaxError(message) {
    return queryError("SQL_PARSE_ERROR", `${message} at offset ${this.offset}`);
  }

  advance() {
    const previous = this.token;
    do {
      this.offset = this.tokenPattern.lastIndex;
      if (this.offset === this.query.length) {
        this.token = "";
        break;
      }
      const match = this.tokenPattern.exec(this.query);
      if (!match) {
        const message = this.query[this.offset] === "'" ? "Unterminated string" : "Unexpected character";
        throw this.syntaxError(message);
      }
      this.token = match[0];
    } while (/^\s/.test(this.token));
    return previous;
  }

  take(expected) {
    if (this.token.toUpperCase() !== expected) return false;
    this.advance();
    return true;
  }

  expect(expected) {
    if (!this.take(expected)) throw this.syntaxError(`Expected ${expected}`);
  }

  identifier() {
    if (!/^[A-Za-z_]/.test(this.token)) throw this.syntaxError("Expected column name");
    return this.advance();
  }

  projection() {
    if (this.take("*")) return [{ kind: "star" }];
    const name = this.identifier();
    if (this.take("(")) {
      let aggregate;
      switch (name.toUpperCase()) {
        case "COUNT":
          this.expect("*");
          aggregate = { kind: "count" };
          break;
        case "SUM":
          aggregate = { kind: "sum", name: this.identifier() };
          break;
        default:
          throw this.syntaxError(`Unknown aggregate ${name}`);
      }
      this.expect(")");
      return [aggregate];
    }
    const columns = [{ kind: "column", name }];
    while (this.take(",")) columns.push({ kind: "column", name: this.identifier() });
    return columns;
  }

  literal() {
    if (this.token.startsWith("'")) return this.advance().slice(1, -1).replaceAll("''", "'");
    if (this.take("TRUE")) return true;
    if (this.take("FALSE")) return false;
    if (this.take("NULL")) return null;
    if (/^[+\-.\d]/.test(this.token)) {
      const value = Number(this.token);
      if (!Number.isFinite(value)) throw this.syntaxError("Expected finite number");
      this.advance();
      return value;
    }
    throw this.syntaxError("Expected literal");
  }

  predicate() {
    const column = this.identifier();
    if (!comparisons.has(this.token)) throw this.syntaxError("Expected comparison operator");
    const op = this.advance();
    return { column, op, value: this.literal() };
  }

  parse() {
    this.expect("SELECT");
    const select = this.projection();
    this.expect("FROM");
    if (this.token !== "data") throw this.syntaxError("Expected table data");
    const table = this.advance();

    const where = [];
    if (this.take("WHERE")) {
      do {
        where.push(this.predicate());
      } while (this.take("AND"));
    }

    let orderBy = null;
    if (this.take("ORDER")) {
      if (select[0].kind === "count" || select[0].kind === "sum") {
        throw this.syntaxError("ORDER BY is invalid with an aggregate");
      }
      this.expect("BY");
      const column = this.identifier();
      const direction = /^(ASC|DESC)$/i.test(this.token) ? this.advance().toUpperCase() : "ASC";
      orderBy = { column, direction };
    }

    let limit = null;
    if (this.take("LIMIT")) {
      if (!/^\+?\d+$/.test(this.token) || !Number.isFinite(Number(this.token))) {
        throw this.syntaxError("Expected nonnegative integer LIMIT");
      }
      limit = Number(this.advance());
    }
    this.take(";");
    if (this.token !== "") throw this.syntaxError("Unexpected trailing token");
    return { select, table, where, orderBy, limit };
  }
}

export function parse(query) {
  if (typeof query !== "string") throw queryError("QUERY_TYPE_ERROR", "Query must be a string");
  return new Parser(query).parse();
}
