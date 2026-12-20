const whitespace = /\s*/y;
const identifier = /[A-Za-z_][A-Za-z0-9_]*/y;
const comparison = /!=|>=|<=|[=<>]/y;
const number = /[+-]?(?:\d+(?:\.\d*)?|\.\d+)/y;
const string = /'(?:''|[^'])*'/y;
const unsignedInteger = /\d+/y;

class Parser {
  constructor(query) {
    this.query = query;
    this.advanceTo(0);
  }

  advanceTo(end) {
    whitespace.lastIndex = end;
    whitespace.exec(this.query);
    this.offset = whitespace.lastIndex;
  }

  // Sticky patterns only match at the cursor. Every read skips following space.
  read(pattern) {
    pattern.lastIndex = this.offset;
    const match = pattern.exec(this.query);
    if (!match) return null;
    this.advanceTo(pattern.lastIndex);
    return match[0];
  }

  fail(message) {
    const error = new SyntaxError(`${message} at offset ${this.offset}`);
    error.code = "SQL_PARSE_ERROR";
    throw error;
  }

  take(symbol) {
    if (!this.query.startsWith(symbol, this.offset)) return false;
    this.advanceTo(this.offset + symbol.length);
    return true;
  }

  takeKeyword(keyword) {
    identifier.lastIndex = this.offset;
    const match = identifier.exec(this.query);
    if (match?.[0].toUpperCase() !== keyword) return false;
    this.advanceTo(identifier.lastIndex);
    return true;
  }

  expectKeyword(keyword) {
    if (!this.takeKeyword(keyword)) this.fail(`Expected ${keyword}`);
  }

  column() {
    return this.read(identifier) ?? this.fail("Expected a column name");
  }

  projection() {
    if (this.take("*")) return [{ kind: "star" }];
    const name = this.column();
    if (this.take("(")) {
      let aggregate;
      switch (name.toUpperCase()) {
        case "COUNT":
          if (!this.take("*")) this.fail("Expected * in COUNT");
          aggregate = { kind: "count" };
          break;
        case "SUM":
          aggregate = { kind: "sum", name: this.column() };
          break;
        default:
          this.fail(`Unknown aggregate ${name}`);
      }
      if (!this.take(")")) this.fail("Expected closing parenthesis");
      return [aggregate];
    }
    const columns = [{ kind: "column", name }];
    while (this.take(",")) columns.push({ kind: "column", name: this.column() });
    return columns;
  }

  literal() {
    const quoted = this.read(string);
    if (quoted !== null) return quoted.slice(1, -1).replaceAll("''", "'");
    const numeric = this.read(number);
    if (numeric !== null) {
      const value = Number(numeric);
      if (!Number.isFinite(value)) this.fail("Expected a finite number");
      return value;
    }
    if (this.takeKeyword("TRUE")) return true;
    if (this.takeKeyword("FALSE")) return false;
    if (this.takeKeyword("NULL")) return null;
    this.fail("Expected a literal");
  }

  predicates() {
    const where = [];
    if (this.takeKeyword("WHERE")) {
      do {
        const column = this.column();
        const op = this.read(comparison) ?? this.fail("Expected a comparison operator");
        where.push({ column, op, value: this.literal() });
      } while (this.takeKeyword("AND"));
    }
    return where;
  }

  parse() {
    this.expectKeyword("SELECT");
    const select = this.projection();
    this.expectKeyword("FROM");
    if (this.read(identifier) !== "data") this.fail("Expected table data");
    const where = this.predicates();

    let orderBy = null;
    if (this.takeKeyword("ORDER")) {
      if (select[0].kind === "count" || select[0].kind === "sum") {
        this.fail("ORDER BY is invalid with an aggregate");
      }
      this.expectKeyword("BY");
      const column = this.column();
      let direction = "ASC";
      if (this.takeKeyword("DESC")) direction = "DESC";
      else this.takeKeyword("ASC");
      orderBy = { column, direction };
    }

    let limit = null;
    if (this.takeKeyword("LIMIT")) {
      const digits = this.read(unsignedInteger) ?? this.fail("Expected a nonnegative integer");
      limit = Number(digits);
      if (!Number.isFinite(limit)) this.fail("LIMIT exceeds the finite number range");
    }
    this.take(";");
    if (this.offset !== this.query.length) this.fail("Unexpected trailing input");
    return { select, table: "data", where, orderBy, limit };
  }
}

export function parse(query) {
  if (typeof query !== "string") {
    const error = new TypeError("Query must be a string");
    error.code = "QUERY_TYPE_ERROR";
    throw error;
  }
  return new Parser(query).parse();
}
