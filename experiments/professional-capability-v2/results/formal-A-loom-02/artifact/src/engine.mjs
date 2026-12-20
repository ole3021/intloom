import { parse } from './parser.mjs';

function queryError(code, message) {
  return Object.assign(new Error(message), { code });
}

function isRecord(value) {
  if (value === null || typeof value !== 'object') return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

// Read data slots directly so holes and getters cannot supply JSON values.
function* arrayItems(array) {
  for (let index = 0; index < array.length; index++) {
    const field = Object.getOwnPropertyDescriptor(array, index);
    if (!field || !Object.hasOwn(field, 'value')) {
      throw queryError('QUERY_TYPE_ERROR', 'Expected a JSON value at each array index.');
    }
    yield field.value;
  }
}

// Only the top-level fields of a row contribute to the table's column names.
function validateValue(value, ancestors, columns) {
  if (value === null || typeof value === 'string' || typeof value === 'boolean' ||
      Number.isFinite(value)) return;

  if (!Array.isArray(value) && !isRecord(value)) {
    throw queryError('QUERY_TYPE_ERROR', 'Record fields must contain JSON values.');
  }
  if (ancestors.has(value)) {
    throw queryError('QUERY_TYPE_ERROR', 'Record fields cannot contain circular references.');
  }

  ancestors.add(value);
  if (Array.isArray(value)) {
    for (const item of arrayItems(value)) validateValue(item, ancestors);
  } else {
    for (const key of Reflect.ownKeys(value)) {
      const field = Object.getOwnPropertyDescriptor(value, key);
      if (typeof key !== 'string' || !field.enumerable || !Object.hasOwn(field, 'value')) {
        throw queryError('QUERY_TYPE_ERROR', 'Expected a record of JSON data fields.');
      }
      columns?.add(key);
      validateValue(field.value, ancestors);
    }
  }
  ancestors.delete(value);
}

function filterRows(rows, { select, where, orderBy }) {
  if (!Array.isArray(rows)) {
    throw queryError('QUERY_TYPE_ERROR', 'Input must be an array of records.');
  }
  if (rows.length === 0) return [];

  const columns = new Set();
  const ancestors = new Set();
  const filtered = [];
  for (const row of arrayItems(rows)) {
    if (!isRecord(row) || Array.isArray(row)) {
      throw queryError('QUERY_TYPE_ERROR', 'Each row must be a plain JSON record.');
    }
    validateValue(row, ancestors, columns);
    if (where.every(predicate => matches(row, predicate))) filtered.push(row);
  }

  const referenced = [
    ...select.filter(item => item.kind === 'column' || item.kind === 'sum').map(item => item.name),
    ...where.map(predicate => predicate.column),
  ];
  if (orderBy) referenced.push(orderBy.column);
  for (const name of referenced) {
    if (!columns.has(name)) throw queryError('UNKNOWN_COLUMN', `Unknown column "${name}".`);
  }
  return filtered;
}

function fieldValue(row, name) {
  return Object.hasOwn(row, name) ? row[name] : null;
}

function matches(row, { column, op, value }) {
  const actual = fieldValue(row, column);
  if (op === '=') return actual === value;
  if (op === '!=') return actual !== value;
  if (typeof actual !== typeof value || (typeof actual !== 'number' && typeof actual !== 'string')) {
    return false;
  }
  switch (op) {
    case '>': return actual > value;
    case '>=': return actual >= value;
    case '<': return actual < value;
    case '<=': return actual <= value;
  }
}

// The caller owns this filtered array. Array.sort is stable on Node.js.
function sortRows(rows, { column, direction }) {
  let sortType;
  for (const row of rows) {
    const value = fieldValue(row, column);
    if (value === null) continue;
    const type = typeof value;
    if ((type !== 'number' && type !== 'string') || (sortType && sortType !== type)) {
      throw queryError('QUERY_TYPE_ERROR', `ORDER BY "${column}" requires numbers or strings of one type.`);
    }
    sortType = type;
  }

  const sign = direction === 'DESC' ? -1 : 1;
  rows.sort((left, right) => {
    const a = fieldValue(left, column);
    const b = fieldValue(right, column);
    if (a === b) return 0;
    if (a === null) return 1;
    if (b === null) return -1;
    return a < b ? -sign : sign;
  });
}

function sumColumn(rows, column) {
  let sum = 0;
  for (const row of rows) {
    const value = fieldValue(row, column);
    if (value === null) continue;
    if (typeof value !== 'number') {
      throw queryError('QUERY_TYPE_ERROR', `SUM("${column}") requires numeric values.`);
    }
    sum += value;
  }
  if (!Number.isFinite(sum)) throw queryError('QUERY_TYPE_ERROR', 'SUM exceeds the finite numeric range.');
  return sum;
}

export function execute(query, rows) {
  const statement = parse(query);
  const { select, orderBy, limit } = statement;
  const first = select[0];
  const filtered = filterRows(rows, statement);
  if (first.kind === 'count' || first.kind === 'sum') {
    const value = first.kind === 'count' ? filtered.length : sumColumn(filtered, first.name);
    return limit === 0 ? [] : [{ [first.kind]: value }];
  }

  if (orderBy) sortRows(filtered, orderBy);
  const resultRows = limit === null ? filtered : filtered.slice(0, limit);
  if (first.kind === 'star') return resultRows.map(row => ({ ...row }));
  return resultRows.map(row => Object.fromEntries(select.map(({ name }) => [name, fieldValue(row, name)])));
}
