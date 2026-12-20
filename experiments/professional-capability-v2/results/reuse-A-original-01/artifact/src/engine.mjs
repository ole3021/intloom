import { parse } from './parser.mjs';

function typeError(message) {
  return Object.assign(new TypeError(message), { code: 'QUERY_TYPE_ERROR' });
}

function validateRows(rows) {
  if (!Array.isArray(rows)) throw typeError('Expected an array of records');

  const columns = new Set();
  for (const row of rows) {
    if (row === null || typeof row !== 'object' || Array.isArray(row)) {
      throw typeError('Each row must be a plain JSON record');
    }
    const prototype = Object.getPrototypeOf(row);
    if (prototype !== Object.prototype && prototype !== null) {
      throw typeError('Each row must be a plain JSON record');
    }
    for (const [name, value] of Object.entries(row)) {
      if (value !== null && typeof value !== 'string' &&
          typeof value !== 'boolean' && !Number.isFinite(value)) {
        throw typeError(`Column "${name}" must contain a flat JSON value`);
      }
      columns.add(name);
    }
  }
  return columns;
}

function validateColumns({ select, where, orderBy }, columns) {
  function requireColumn(name) {
    if (!columns.has(name)) {
      throw Object.assign(new Error(`Unknown column "${name}"`), { code: 'UNKNOWN_COLUMN' });
    }
  }
  for (const item of select) {
    if (item.kind === 'column' || item.kind === 'sum') requireColumn(item.name);
  }
  for (const { column } of where) requireColumn(column);
  if (orderBy) requireColumn(orderBy.column);
}

function field(row, column) {
  return Object.prototype.propertyIsEnumerable.call(row, column) ? row[column] : null;
}

function matches(row, { column, op, value }) {
  const actual = field(row, column);
  if (op === '=') return actual === value;
  if (op === '!=') return actual !== value;
  if (typeof actual !== typeof value ||
      (typeof actual !== 'number' && typeof actual !== 'string')) return false;
  switch (op) {
    case '>': return actual > value;
    case '>=': return actual >= value;
    case '<': return actual < value;
    case '<=': return actual <= value;
  }
}

function sortRows(rows, { column, direction }) {
  let columnType;
  for (const row of rows) {
    const value = field(row, column);
    if (value === null) continue;
    const type = typeof value;
    if ((type !== 'number' && type !== 'string') || (columnType && columnType !== type)) {
      throw typeError(`ORDER BY "${column}" requires only numbers or only strings among non-null values`);
    }
    columnType = type;
  }

  const sign = direction === 'DESC' ? -1 : 1;
  rows.sort((first, second) => {
    const a = field(first, column);
    const b = field(second, column);
    if (a === b) return 0;
    if (a === null) return 1;
    if (b === null) return -1;
    return a < b ? -sign : sign;
  });
}

function project(rows, select) {
  const [{ kind, name }] = select;
  if (kind === 'count') return [{ count: rows.length }];
  if (kind === 'sum') {
    let sum = 0;
    for (const row of rows) {
      const value = field(row, name);
      if (value === null) continue;
      if (typeof value !== 'number') throw typeError(`SUM("${name}") requires numeric values`);
      sum += value;
    }
    if (!Number.isFinite(sum)) throw typeError(`SUM("${name}") exceeds the finite number range`);
    return [{ sum }];
  }
  if (kind === 'star') return rows.map(row => ({ ...row }));
  return rows.map(row =>
    Object.fromEntries(select.map(({ name }) => [name, field(row, name)]))
  );
}

export function execute(query, rows) {
  const ast = parse(query);
  const columns = validateRows(rows);
  if (rows.length) validateColumns(ast, columns);
  const filtered = rows.filter(row => ast.where.every(predicate => matches(row, predicate)));
  if (ast.orderBy) sortRows(filtered, ast.orderBy);
  const result = project(filtered, ast.select);
  return ast.limit === null ? result : result.slice(0, ast.limit);
}
