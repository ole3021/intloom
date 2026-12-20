import { parse } from './parser.mjs';

function fail(code, message) {
  throw Object.assign(new Error(message), { code });
}

function isRecord(value) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

function dataField(object, key) {
  const descriptor = Object.getOwnPropertyDescriptor(object, key);
  if (typeof key === 'symbol' || !descriptor?.enumerable || !Object.hasOwn(descriptor, 'value')) {
    fail('QUERY_TYPE_ERROR', 'Expected an enumerable JSON data field.');
  }
  return descriptor.value;
}

function* arrayItems(array) {
  // JSON arrays have one own data field per index, plus the length property.
  if (Reflect.ownKeys(array).length !== array.length + 1) {
    fail('QUERY_TYPE_ERROR', 'Expected a dense JSON array containing only indexed items.');
  }
  for (let index = 0; index < array.length; index++) yield dataField(array, index);
}

function validateValue(value, ancestors) {
  if (value === null || typeof value === 'string' || typeof value === 'boolean'
      || Number.isFinite(value)) return;

  if ((!isRecord(value) && !Array.isArray(value)) || ancestors.has(value)) {
    fail('QUERY_TYPE_ERROR', 'Record fields must contain JSON values.');
  }
  ancestors.add(value);
  if (Array.isArray(value)) {
    for (const item of arrayItems(value)) validateValue(item, ancestors);
  } else {
    validateFields(value, ancestors);
  }
  ancestors.delete(value);
}

function validateFields(row, ancestors, columns) {
  for (const key of Reflect.ownKeys(row)) {
    const value = dataField(row, key);
    columns?.add(key);
    validateValue(value, ancestors);
  }
}

function filterRows(rows, statement) {
  if (!Array.isArray(rows)) fail('QUERY_TYPE_ERROR', 'Expected an array of records.');
  const filtered = [];
  const columns = new Set();
  const ancestors = new Set();
  for (const row of arrayItems(rows)) {
    if (!isRecord(row)) fail('QUERY_TYPE_ERROR', 'Each row must be a plain JSON record.');
    ancestors.add(row);
    validateFields(row, ancestors, columns);
    ancestors.delete(row);
    if (statement.where.every(predicate => matches(row, predicate))) filtered.push(row);
  }
  if (rows.length === 0) return filtered;

  const referenced = [
    ...statement.select.map(item => item.name),
    ...statement.where.map(predicate => predicate.column),
    statement.orderBy?.column,
  ];
  for (const name of referenced) {
    if (name !== undefined && !columns.has(name)) {
      fail('UNKNOWN_COLUMN', `Unknown column '${name}'.`);
    }
  }
  return filtered;
}

function fieldValue(row, name) {
  return Object.hasOwn(row, name) ? row[name] : null;
}

function matches(row, { column, op, value }) {
  const field = fieldValue(row, column);
  if (op === '=') return field === value;
  if (op === '!=') return field !== value;
  if (typeof field !== typeof value || (typeof field !== 'number' && typeof field !== 'string')) {
    return false;
  }
  switch (op) {
    case '>': return field > value;
    case '>=': return field >= value;
    case '<': return field < value;
    case '<=': return field <= value;
  }
}

function orderRows(rows, { column, direction }) {
  let type;
  for (const row of rows) {
    const value = fieldValue(row, column);
    if (value === null) continue;
    const current = typeof value;
    if ((current !== 'string' && current !== 'number') || (type && current !== type)) {
      fail('QUERY_TYPE_ERROR', `ORDER BY '${column}' requires all numbers or all strings.`);
    }
    type = current;
  }

  const ascending = direction === 'ASC' ? 1 : -1;
  rows.sort((left, right) => {
    const a = fieldValue(left, column);
    const b = fieldValue(right, column);
    if (a === b) return 0;
    if (a === null) return 1;
    if (b === null) return -1;
    return a < b ? -ascending : ascending;
  });
}

function sum(rows, column) {
  let total = 0;
  for (const row of rows) {
    const value = fieldValue(row, column);
    if (value === null) continue;
    if (typeof value !== 'number') fail('QUERY_TYPE_ERROR', `SUM('${column}') requires numbers.`);
    total += value;
  }
  if (!Number.isFinite(total)) fail('QUERY_TYPE_ERROR', 'SUM exceeds the finite numeric range.');
  return total;
}

export function execute(query, rows) {
  const statement = parse(query);
  const { select, orderBy, limit } = statement;
  let result = filterRows(rows, statement);
  if (orderBy) orderRows(result, orderBy);

  const first = select[0];
  if (first.kind === 'count') {
    result = [{ count: result.length }];
  } else if (first.kind === 'sum') {
    result = [{ sum: sum(result, first.name) }];
  } else if (first.kind === 'star') {
    result = result.map(row => ({ ...row }));
  } else {
    result = result.map(row => Object.fromEntries(
      select.map(({ name }) => [name, fieldValue(row, name)]),
    ));
  }
  return limit === null ? result : result.slice(0, limit);
}
