import { parse } from './parser.mjs';

function typeError(message) {
  return Object.assign(new TypeError(message), { code: 'QUERY_TYPE_ERROR' });
}

function isRecord(value) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  if (prototype === Object.prototype || prototype === null) return true;
  // A different realm has its own Object.prototype and native Object constructor.
  if (Object.getPrototypeOf(prototype) !== null) return false;
  const ctor = Object.getOwnPropertyDescriptor(prototype, 'constructor')?.value;
  return typeof ctor === 'function' && ctor.prototype === prototype &&
    Function.prototype.toString.call(ctor) === Function.prototype.toString.call(Object);
}

// Inspect data properties so input validation never invokes field getters.
function jsonField(object, key) {
  const property = Object.getOwnPropertyDescriptor(object, key);
  if (typeof key === 'symbol' || !property?.enumerable || !Object.hasOwn(property, 'value')) {
    throw typeError('Expected an enumerable JSON field');
  }
  return property.value;
}

function validateValue(value, ancestors) {
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return;
  if (Number.isFinite(value)) return;
  const array = Array.isArray(value);
  if (!array && !isRecord(value)) throw typeError('Expected a JSON value');
  if (ancestors.has(value)) throw typeError('JSON records cannot contain cycles');

  ancestors.add(value);
  const keys = Reflect.ownKeys(value);
  if (array) {
    if (keys.length !== value.length + 1) throw typeError('Expected a dense JSON array');
    for (let i = 0; i < value.length; i++) validateValue(jsonField(value, i), ancestors);
  } else {
    for (const key of keys) validateValue(jsonField(value, key), ancestors);
  }
  ancestors.delete(value);
}

function validateAndFilterRows(rows, { select, where, orderBy }) {
  if (!Array.isArray(rows)) throw typeError('Input must be an array of records');
  if (rows.length === 0) return [];

  const columns = new Set();
  const ancestors = new Set();
  const filtered = [];
  for (let i = 0; i < rows.length; i++) {
    const row = jsonField(rows, i);
    if (!isRecord(row)) throw typeError('Each row must be a plain JSON record');
    validateValue(row, ancestors);
    for (const column of Object.keys(row)) columns.add(column);
    if (where.every(predicate => matches(row, predicate))) filtered.push(row);
  }

  const referenced = where.map(predicate => predicate.column);
  for (const item of select) {
    if (item.kind === 'column' || item.kind === 'sum') referenced.push(item.name);
  }
  if (orderBy) referenced.push(orderBy.column);
  for (const name of referenced) {
    if (!columns.has(name)) {
      throw Object.assign(new Error(`Unknown column: ${name}`), { code: 'UNKNOWN_COLUMN' });
    }
  }
  return filtered;
}

function field(row, name) {
  return Object.hasOwn(row, name) ? row[name] : null;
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
    if ((type !== 'number' && type !== 'string') || (sortType && type !== sortType)) {
      throw typeError(`ORDER BY ${column} requires numbers or strings of a single type`);
    }
    sortType = type;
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

function sumColumn(rows, name) {
  let sum = 0;
  for (const row of rows) {
    const value = field(row, name);
    if (value === null) continue;
    if (typeof value !== 'number') throw typeError(`SUM(${name}) requires numeric values`);
    sum += value;
  }
  if (!Number.isFinite(sum)) throw typeError(`SUM(${name}) exceeds the finite number range`);
  return sum;
}

export function execute(query, rows) {
  const statement = parse(query);
  const { select, orderBy, limit } = statement;
  const filtered = validateAndFilterRows(rows, statement);
  if (orderBy) orderRows(filtered, orderBy);

  const [first] = select;
  if (first.kind === 'count' || first.kind === 'sum') {
    const aggregate = first.kind === 'count'
      ? { count: filtered.length }
      : { sum: sumColumn(filtered, first.name) };
    return limit === 0 ? [] : [aggregate];
  }
  const selected = limit === null ? filtered : filtered.slice(0, limit);
  if (first.kind === 'star') return selected.map(row => ({ ...row }));
  return selected.map(row => Object.fromEntries(select.map(({ name }) => [name, field(row, name)])));
}
