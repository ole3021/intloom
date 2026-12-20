function syntaxError(message, offset) {
  return Object.assign(new SyntaxError(`${message} at offset ${offset}`), {
    code: "SQL_PARSE_ERROR",
  });
}

function stringEnd(query, offset) {
  let quote = query.indexOf("'", offset + 1);
  while (quote !== -1 && query[quote + 1] === "'") {
    quote = query.indexOf("'", quote + 2);
  }
  if (quote === -1) throw syntaxError("Unterminated string", offset);
  return quote + 1;
}

function* tokenize(query) {
  // Sticky matching prevents unrecognized characters from being skipped.
  const pattern = /\s+|[A-Za-z_][A-Za-z0-9_]*|[+-]?(?:\d+(?:\.\d*)?|\.\d+)|!=|[<>]=?|[=*,();]/y;
  while (pattern.lastIndex < query.length) {
    const offset = pattern.lastIndex;
    if (query[offset] === "'") {
      pattern.lastIndex = stringEnd(query, offset);
      yield { text: query.slice(offset, pattern.lastIndex), offset };
      continue;
    }
    const match = pattern.exec(query);
    if (!match) throw syntaxError("Unexpected character", offset);
    const text = match[0];
    if (!/^\s/.test(text)) yield { text, offset };
  }
  yield { text: "", offset: query.length };
}

const comparisons = new Set(["=", "!=", ">", ">=", "<", "<="]);

export function parse(query) {
  if (typeof query !== "string") {
    throw Object.assign(new TypeError("Query must be a string"), { code: "QUERY_TYPE_ERROR" });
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
    if (!/^[A-Za-z_]/.test(token.text)) throw syntaxError("Expected an identifier", token.offset);
    return advance();
  }

  function projection() {
    if (accept("*")) return [{ kind: "star" }];
    const first = identifier();
    const name = first.toUpperCase();
    if ((name === "SUM" || name === "COUNT") && accept("(")) {
      let aggregate;
      if (name === "COUNT") {
        expect("*");
        aggregate = { kind: "count" };
      } else {
        aggregate = { kind: "sum", name: identifier() };
      }
      expect(")");
      return [aggregate];
    }
    const columns = [{ kind: "column", name: first }];
    while (accept(",")) columns.push({ kind: "column", name: identifier() });
    return columns;
  }

  function literal() {
    if (token.text.startsWith("'")) return advance().slice(1, -1).replaceAll("''", "'");
    if (/^[+\-.\d]/.test(token.text)) {
      const value = Number(token.text);
      if (!Number.isFinite(value)) throw syntaxError("Expected a finite number", token.offset);
      advance();
      return value;
    }
    if (accept("TRUE")) return true;
    if (accept("FALSE")) return false;
    if (accept("NULL")) return null;
    throw syntaxError("Expected a literal", token.offset);
  }

  expect("SELECT");
  const select = projection();
  expect("FROM");
  if (token.text !== "data") throw syntaxError("Expected table data", token.offset);
  const table = advance();

  const where = [];
  if (accept("WHERE")) {
    do {
      const column = identifier();
      if (!comparisons.has(token.text)) throw syntaxError("Expected a comparison operator", token.offset);
      const op = advance();
      where.push({ column, op, value: literal() });
    } while (accept("AND"));
  }

  let orderBy = null;
  if (accept("ORDER")) {
    if (select[0].kind === "count" || select[0].kind === "sum") {
      throw syntaxError("Aggregate queries cannot use ORDER BY", token.offset);
    }
    expect("BY");
    const column = identifier();
    let direction = "ASC";
    if (token.text.toUpperCase() === "ASC" || token.text.toUpperCase() === "DESC") {
      direction = advance().toUpperCase();
    }
    orderBy = { column, direction };
  }

  let limit = null;
  if (accept("LIMIT")) {
    if (!/^\d+$/.test(token.text) || !Number.isFinite(Number(token.text))) {
      throw syntaxError("Expected a nonnegative integer LIMIT", token.offset);
    }
    limit = Number(advance());
  }

  accept(";");
  if (token.text !== "") throw syntaxError("Unexpected trailing token", token.offset);
  return { select, table, where, orderBy, limit };
}
