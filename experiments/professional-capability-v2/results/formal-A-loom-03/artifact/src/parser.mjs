/** Parse a single StreamQL SELECT statement. */
export function parse(query) {
  if (typeof query !== "string") {
    throw Object.assign(new TypeError("Query must be a string"), {
      code: "QUERY_TYPE_ERROR",
    });
  }

  // Sticky matching ensures an unrecognized character can never be skipped.
  const lexer = /\s*(?:([A-Za-z_][A-Za-z_0-9]*|'(?:''|[^'])*'|[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?![\w.])|!=|>=|<=|[=<>*,();])|$)/y;
  let token;
  let offset;

  function fail(message) {
    throw Object.assign(new SyntaxError(`${message} at offset ${offset}`), {
      code: "SQL_PARSE_ERROR",
    });
  }

  function advance() {
    offset = lexer.lastIndex;
    const match = lexer.exec(query);
    if (!match) fail("Invalid token");
    token = match[1] ?? "";
    offset = lexer.lastIndex - token.length;
  }

  function take(expected) {
    if (token.toUpperCase() !== expected) return false;
    advance();
    return true;
  }

  function expect(expected) {
    if (!take(expected)) fail(`Expected ${expected}`);
  }

  function identifier() {
    if (!/^[A-Za-z_]/.test(token)) fail("Expected a column name");
    const name = token;
    advance();
    return name;
  }

  function projection() {
    if (take("*")) return [{ kind: "star" }];
    const name = identifier();
    const fn = name.toUpperCase();
    if ((fn === "COUNT" || fn === "SUM") && take("(")) {
      let aggregate;
      if (fn === "COUNT") {
        expect("*");
        aggregate = { kind: "count" };
      } else {
        aggregate = { kind: "sum", name: identifier() };
      }
      expect(")");
      return [aggregate];
    }
    const columns = [{ kind: "column", name }];
    while (take(",")) columns.push({ kind: "column", name: identifier() });
    return columns;
  }

  function literal() {
    if (take("TRUE")) return true;
    if (take("FALSE")) return false;
    if (take("NULL")) return null;
    let value;
    if (token.startsWith("'")) {
      value = token.slice(1, -1).replaceAll("''", "'");
    } else {
      if (!/^[+\-.\d]/.test(token)) fail("Expected a literal");
      value = Number(token);
      if (!Number.isFinite(value)) fail("Expected a finite number");
    }
    advance();
    return value;
  }

  advance();
  expect("SELECT");
  const select = projection();
  expect("FROM");
  if (token !== "data") fail("Expected table data");
  advance();

  const where = [];
  if (take("WHERE")) {
    do {
      const column = identifier();
      const op = token;
      if (!["=", "!=", ">", ">=", "<", "<="].includes(op)) {
        fail("Expected a comparison operator");
      }
      advance();
      where.push({ column, op, value: literal() });
    } while (take("AND"));
  }

  let orderBy = null;
  if (take("ORDER")) {
    if (select[0].kind === "count" || select[0].kind === "sum") {
      fail("ORDER BY is invalid with an aggregate");
    }
    expect("BY");
    const column = identifier();
    let direction = "ASC";
    if (take("DESC")) direction = "DESC";
    else take("ASC");
    orderBy = { column, direction };
  }

  let limit = null;
  if (take("LIMIT")) {
    if (!/^\d+$/.test(token)) fail("Expected a nonnegative integer limit");
    limit = Number(token);
    if (!Number.isFinite(limit)) fail("Limit exceeds numeric range");
    advance();
  }
  take(";");
  if (token !== "") fail("Unexpected trailing token");
  return { select, table: "data", where, orderBy, limit };
}
