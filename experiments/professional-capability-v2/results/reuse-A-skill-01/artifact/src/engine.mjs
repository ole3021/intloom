import { parse } from './parser.mjs';

function typeError(message) {
  return Object.assign(new Error(message), { code: 'QUERY_TYPE_ERROR' });
}

function isRecord(value) {
  if (value === null || typeof value !== 'object') return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

function validateValue(value, ancestors) {
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return;
  if (Number.isFinite(value)) return;

  const array = Array.isArray(value);
  if (!array && !isRecord(value)) throw typeError('Expected a JSON value in the input');
  if (ancestors.has(value)) throw typeError('Input records cannot contain circular references');
  ancestors.add(value);
  for (const child of array ? value : Object.values(value)) validateValue(child, ancestors);
  ancestors.delete(value);
}

function validateColumns(rows, { select, where, orderBy }) {
  if (!Array.isArray(rows)) throw typeError('Input must be an array of records');
  const columns = new Set();
  const ancestors = new Set();
  for (const row of rows) {
    if (!isRecord(row)) throw typeError('Each input row must be a plain JSON record');
    for (const [column, value] of Object.entries(row)) {
      validateValue(value, ancestors);
      columns.add(column);
    }
  }
  if (rows.length === 0) return;

  const referenced = where.map(predicate => predicate.column);
  if (orderBy) referenced.push(orderBy.column);
  for (const item of select) {
    if (item.kind === 'column' || item.kind === 'sum') referenced.push(item.name);
  }
  for (const name of referenced) {
    if (!columns.has(name)) {
      throw Object.assign(new Error(`Unknown column "${name}"`), { code: 'UNKNOWN_COLUMN' });
    }
  }
}

function field(row, column) {
  return Object.prototype.propertyIsEnumerable.call(row, column) ? row[column] : null;
}

function matches(row, { column, op, value }) {
  const actual = field(row, column);
  if (op === '=') return actual === value;
  if (op === '!=') return actual !== value;
  if (typeof actual !== typeof value) return false;
  if (typeof actual !== 'number' && typeof actual !== 'string') return false;
  switch (op) {
    case '<': return actual < value;
    case '<=': return actual <= value;
    case '>': return actual > value;
    case '>=': return actual >= value;
  }
}

function orderRows(rows, { column, direction }) {
  let columnType;
  for (const row of rows) {
    const value = field(row, column);
    if (value === null) continue;
    const type = typeof value;
    if ((type !== 'number' && type !== 'string') || (columnType && columnType !== type)) {
      throw typeError(`ORDER BY "${column}" requires all non-null values to be numbers or all to be strings`);
    }
    columnType = type;
  }

  const ascending = direction === 'ASC' ? 1 : -1;
  rows.sort((left, right) => {
    const a = field(left, column);
    const b = field(right, column);
    if (a === b) return 0;
    if (a === null) return 1;
    if (b === null) return -1;
    return a < b ? -ascending : ascending;
  });
}

function project(rows, select) {
  const [first] = select;
  if (first.kind === 'count') return [{ count: rows.length }];
  if (first.kind === 'sum') {
    let sum = 0;
    for (const row of rows) {
      const value = field(row, first.name);
      if (value === null) continue;
      if (typeof value !== 'number') throw typeError(`SUM("${first.name}") requires numeric values`);
      sum += value;
    }
    if (!Number.isFinite(sum)) throw typeError('SUM result is outside the finite number range');
    return [{ sum }];
  }
  if (first.kind === 'star') return rows.map(row => ({ ...row }));
  return rows.map(row => Object.fromEntries(select.map(({ name }) => [name, field(row, name)])));
}

export function execute(query, rows) {
  const statement = parse(query);
  validateColumns(rows, statement);
  const filtered = rows.filter(row => statement.where.every(predicate => matches(row, predicate)));
  if (statement.orderBy) orderRows(filtered, statement.orderBy);
  const result = project(filtered, statement.select);
  return statement.limit === null ? result : result.slice(0, statement.limit);
}
