import { parse } from './parser.mjs';

function queryError(code, message) {
  return Object.assign(new Error(message), { code });
}

function isRecord(value) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

function validateProperty(container, key, ancestors) {
  const property = Object.getOwnPropertyDescriptor(container, key);
  if (typeof key === 'symbol' || !property?.enumerable || !Object.hasOwn(property, 'value')) {
    throw queryError('QUERY_TYPE_ERROR', 'Expected an enumerable JSON data property');
  }
  validateJson(property.value, ancestors);
}

function validateJson(value, ancestors) {
  if (value === null || typeof value === 'string' ||
      typeof value === 'boolean' || Number.isFinite(value)) return;

  const array = Array.isArray(value);
  if (!array && !isRecord(value)) {
    throw queryError('QUERY_TYPE_ERROR', 'Rows may contain only JSON values');
  }
  if (ancestors.has(value)) {
    throw queryError('QUERY_TYPE_ERROR', 'Rows may not contain cyclic values');
  }

  ancestors.add(value);
  const keys = Reflect.ownKeys(value);
  if (array) {
    // JSON arrays have one own property for each index, plus length.
    if (keys.length !== value.length + 1) {
      throw queryError('QUERY_TYPE_ERROR', 'Expected a dense JSON array');
    }
    for (let index = 0; index < value.length; index++) {
      validateProperty(value, index, ancestors);
    }
  } else {
    for (const key of keys) validateProperty(value, key, ancestors);
  }
  ancestors.delete(value);
}

function filterRows(rows, { select, where, orderBy }) {
  if (!Array.isArray(rows)) {
    throw queryError('QUERY_TYPE_ERROR', 'Input must be an array of records');
  }
  if (rows.length === 0) return [];

  const required = new Set();
  for (const item of select) {
    if (item.kind === 'column' || item.kind === 'sum') required.add(item.name);
  }
  for (const predicate of where) required.add(predicate.column);
  if (orderBy) required.add(orderBy.column);

  const ancestors = new Set();
  const filtered = [];
  for (let index = 0; index < rows.length; index++) {
    // Inspect the slot so holes and accessors receive the same data error as other invalid rows.
    const row = Object.getOwnPropertyDescriptor(rows, index)?.value;
    if (!isRecord(row)) {
      throw queryError('QUERY_TYPE_ERROR', 'Each input row must be a plain JSON record');
    }
    validateJson(row, ancestors);
    for (const name of required) {
      if (Object.hasOwn(row, name)) required.delete(name);
    }
    if (where.every(predicate => matches(row, predicate))) filtered.push(row);
  }
  if (required.size > 0) {
    throw queryError('UNKNOWN_COLUMN', `Unknown column "${required.values().next().value}"`);
  }
  return filtered;
}

function field(row, column) {
  return Object.hasOwn(row, column) ? row[column] : null;
}

function matches(row, { column, op, value }) {
  const left = field(row, column);
  if (op === '=') return left === value;
  if (op === '!=') return left !== value;
  if (typeof left !== typeof value || (typeof left !== 'number' && typeof left !== 'string')) {
    return false;
  }
  switch (op) {
    case '<': return left < value;
    case '<=': return left <= value;
    case '>': return left > value;
    case '>=': return left >= value;
  }
}

function orderRows(rows, { column, direction }) {
  let sortType;
  for (const row of rows) {
    const value = field(row, column);
    if (value === null) continue;
    const type = typeof value;
    if ((type !== 'number' && type !== 'string') || (sortType && sortType !== type)) {
      throw queryError('QUERY_TYPE_ERROR', `ORDER BY "${column}" requires all numbers or all strings`);
    }
    sortType = type;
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

function sumColumn(rows, column) {
  let sum = 0;
  for (const row of rows) {
    const value = field(row, column);
    if (value === null) continue;
    if (typeof value !== 'number') {
      throw queryError('QUERY_TYPE_ERROR', `SUM(${column}) requires numeric values`);
    }
    sum += value;
  }
  if (!Number.isFinite(sum)) throw queryError('QUERY_TYPE_ERROR', 'SUM exceeds the finite number range');
  return sum;
}

export function execute(query, rows) {
  const ast = parse(query);
  const filtered = filterRows(rows, ast);
  if (ast.orderBy) orderRows(filtered, ast.orderBy);

  const [first] = ast.select;
  if (first.kind === 'count' || first.kind === 'sum') {
    const aggregate = first.kind === 'count'
      ? { count: filtered.length }
      : { sum: sumColumn(filtered, first.name) };
    return ast.limit === 0 ? [] : [aggregate];
  }

  const page = ast.limit === null ? filtered : filtered.slice(0, ast.limit);
  if (first.kind === 'star') return page.map(row => ({ ...row }));
  return page.map(row => Object.fromEntries(ast.select.map(({ name }) => [name, field(row, name)])));
}
