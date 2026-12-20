import { parse } from './parser.mjs';

function typeError(message) {
  return Object.assign(new TypeError(message), { code: 'QUERY_TYPE_ERROR' });
}

function isRecord(value) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  if (prototype === null || prototype === Object.prototype) return true;
  // Each JS realm has its own Object.prototype. Recognize the native Object
  // constructor there while still rejecting class instances and custom prototypes.
  if (Object.getPrototypeOf(prototype) !== null) return false;
  const ctor = Object.getOwnPropertyDescriptor(prototype, 'constructor')?.value;
  return typeof ctor === 'function' && ctor.prototype === prototype &&
    Function.prototype.toString.call(ctor) === Function.prototype.toString.call(Object);
}

// An object shared by two fields is valid JSON. Only a cycle on the current
// path makes the value invalid.
function isJsonValue(value, ancestors) {
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return true;
  if (typeof value === 'number') return Number.isFinite(value);
  const array = Array.isArray(value);
  if ((!array && !isRecord(value)) || ancestors.has(value)) return false;

  const keys = Reflect.ownKeys(value);
  if (array && keys.length !== value.length + 1) return false;
  ancestors.add(value);
  const valid = keys.every((key, index) => {
    // Dense arrays have consecutive index keys followed by their length.
    if (array && index === value.length) return key === 'length';
    if (array && key !== String(index)) return false;
    if (typeof key !== 'string') return false;
    const field = Object.getOwnPropertyDescriptor(value, key);
    return field.enumerable && Object.hasOwn(field, 'value') && isJsonValue(field.value, ancestors);
  });
  ancestors.delete(value);
  return valid;
}

function filterRows(rows, { select, where, orderBy }) {
  if (!Array.isArray(rows)) throw typeError('Expected an array of records');
  if (rows.length === 0) return [];

  const filtered = [];
  const columns = new Set();
  const ancestors = new Set();
  for (let index = 0; index < rows.length; index++) {
    const row = rows[index];
    if (!isRecord(row) || !isJsonValue(row, ancestors)) {
      throw typeError(`Row ${index} must be a plain JSON record`);
    }
    for (const key of Object.keys(row)) columns.add(key);
    if (where.every(predicate => matches(row, predicate))) filtered.push(row);
  }
  const required = select.filter(item => Object.hasOwn(item, 'name')).map(item => item.name);
  for (const predicate of where) required.push(predicate.column);
  if (orderBy) required.push(orderBy.column);
  for (const name of required) {
    if (!columns.has(name)) {
      throw Object.assign(new Error(`Unknown column: ${name}`), { code: 'UNKNOWN_COLUMN' });
    }
  }
  return filtered;
}

function field(row, column) {
  return Object.hasOwn(row, column) ? row[column] : null;
}

function matches(row, { column, op, value }) {
  const actual = field(row, column);
  if (op === '=') return actual === value;
  if (op === '!=') return actual !== value;
  if (typeof actual !== typeof value || (typeof actual !== 'number' && typeof actual !== 'string')) {
    return false;
  }
  switch (op) {
    case '<': return actual < value;
    case '<=': return actual <= value;
    case '>': return actual > value;
    case '>=': return actual >= value;
  }
}

function sortRows(rows, { column, direction }) {
  let keyType;
  for (const row of rows) {
    const value = field(row, column);
    if (value === null) continue;
    const type = typeof value;
    if ((type !== 'number' && type !== 'string') || (keyType && type !== keyType)) {
      throw typeError(`ORDER BY ${column} requires all non-null values to be numbers or all to be strings`);
    }
    keyType = type;
  }
  const sign = direction === 'DESC' ? -1 : 1;
  rows.sort((left, right) => {
    const a = field(left, column);
    const b = field(right, column);
    if (a === b) return 0;
    if (a === null) return 1;
    if (b === null) return -1;
    return a < b ? -sign : sign;
  });
}

function sum(rows, column) {
  let total = 0;
  for (const row of rows) {
    const value = field(row, column);
    if (value === null) continue;
    if (typeof value !== 'number') throw typeError(`SUM(${column}) requires numeric values`);
    total += value;
  }
  if (!Number.isFinite(total)) throw typeError(`SUM(${column}) exceeded the numeric range`);
  return total;
}

export function execute(query, rows) {
  const statement = parse(query);
  const { orderBy, select, limit } = statement;
  const filtered = filterRows(rows, statement);
  if (orderBy) sortRows(filtered, orderBy);

  const [first] = select;
  let result;
  if (first.kind === 'count') {
    result = [{ count: filtered.length }];
  } else if (first.kind === 'sum') {
    result = [{ sum: sum(filtered, first.name) }];
  } else if (first.kind === 'star') {
    result = filtered.map(row => ({ ...row }));
  } else {
    result = filtered.map(row =>
      Object.fromEntries(select.map(({ name }) => [name, field(row, name)]))
    );
  }
  return limit === null ? result : result.slice(0, limit);
}
