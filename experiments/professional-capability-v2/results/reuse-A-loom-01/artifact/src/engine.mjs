import { parse } from './parser.mjs';

function typeError(message) {
  return Object.assign(new Error(message), { code: 'QUERY_TYPE_ERROR' });
}

function isRecord(value) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === null || proto === Object.prototype;
}

function validateValue(value, ancestors, columns) {
  if (value === null || typeof value === 'string' || typeof value === 'boolean' ||
      Number.isFinite(value)) return;
  if ((!Array.isArray(value) && !isRecord(value)) || ancestors.has(value)) {
    throw typeError('Rows must contain JSON values');
  }
  ancestors.add(value);
  if (Array.isArray(value)) {
    for (const child of value) validateValue(child, ancestors);
  } else {
    for (const name of Reflect.ownKeys(value)) {
      const property = Object.getOwnPropertyDescriptor(value, name);
      if (typeof name !== 'string' || !property.enumerable || !Object.hasOwn(property, 'value')) {
        throw typeError('Records must have enumerable string keys with JSON values');
      }
      columns?.add(name);
      validateValue(property.value, ancestors);
    }
  }
  ancestors.delete(value);
}

function validateInput(rows, { select, where, orderBy }) {
  if (!Array.isArray(rows)) throw typeError('Expected an array of records');
  const columns = new Set();
  const ancestors = new Set();
  for (const row of rows) {
    if (!isRecord(row)) throw typeError('Each row must be a plain JSON record');
    validateValue(row, ancestors, columns);
  }
  if (rows.length === 0) return;
  const referenced = [
    ...select.map(item => item.name),
    ...where.map(predicate => predicate.column),
    orderBy?.column,
  ];
  for (const name of referenced) {
    if (name !== undefined && !columns.has(name)) {
      throw Object.assign(new Error(`Unknown column: ${name}`), { code: 'UNKNOWN_COLUMN' });
    }
  }
}

function field(row, name) {
  return Object.hasOwn(row, name) ? row[name] : null;
}

function matches(row, { column, op, value }) {
  const left = field(row, column);
  if (op === '=') return left === value;
  if (op === '!=') return left !== value;
  if (typeof left !== typeof value ||
      (typeof left !== 'number' && typeof left !== 'string')) return false;
  switch (op) {
    case '<': return left < value;
    case '<=': return left <= value;
    case '>': return left > value;
    case '>=': return left >= value;
  }
}

function sortRows(rows, { column, direction }) {
  let type;
  for (const row of rows) {
    const value = field(row, column);
    if (value === null) continue;
    const current = typeof value;
    if ((current !== 'string' && current !== 'number') || (type && type !== current)) {
      throw typeError(`ORDER BY ${column} requires all numbers or all strings`);
    }
    type = current;
  }
  const sign = direction === 'DESC' ? -1 : 1;
  rows.sort((a, b) => {
    const left = field(a, column);
    const right = field(b, column);
    if (left === right) return 0;
    if (left === null) return 1;
    if (right === null) return -1;
    return left < right ? -sign : sign;
  });
}

function sum(rows, column) {
  let total = 0;
  for (const row of rows) {
    const value = field(row, column);
    if (value === null) continue;
    if (typeof value !== 'number') throw typeError(`SUM(${column}) requires numbers`);
    total += value;
  }
  if (!Number.isFinite(total)) throw typeError(`SUM(${column}) exceeds the finite numeric range`);
  return total;
}

export function execute(query, rows) {
  const ast = parse(query);
  validateInput(rows, ast);
  const filtered = rows.filter(row => ast.where.every(predicate => matches(row, predicate)));
  if (ast.orderBy) sortRows(filtered, ast.orderBy);

  const [first] = ast.select;
  if (first.kind === 'count' || first.kind === 'sum') {
    const result = first.kind === 'count' ? { count: filtered.length } : { sum: sum(filtered, first.name) };
    return ast.limit === 0 ? [] : [result];
  }

  // Projection does not affect ordering. Only allocate records that LIMIT will return.
  const selected = ast.limit === null ? filtered : filtered.slice(0, ast.limit);
  if (first.kind === 'star') return selected.map(row => ({ ...row }));
  return selected.map(row => Object.fromEntries(
    ast.select.map(({ name }) => [name, field(row, name)]),
  ));
}
