import { parse } from './parser.mjs';

function queryError(code, message) {
  return Object.assign(new Error(message), { code });
}

function isPlainRecord(value) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  if (prototype === Object.prototype || prototype === null) return true;

  // A different realm has its own Object.prototype and native Object constructor.
  const constructor = Object.getOwnPropertyDescriptor(prototype, 'constructor')?.value;
  return typeof constructor === 'function' && constructor.prototype === prototype &&
    Function.prototype.toString.call(constructor) === Function.prototype.toString.call(Object);
}

function collectColumns(rows) {
  if (!Array.isArray(rows)) {
    throw queryError('QUERY_TYPE_ERROR', 'Expected an array of records.');
  }

  const columns = new Set();
  for (const [index, row] of rows.entries()) {
    if (!isPlainRecord(row)) {
      throw queryError('QUERY_TYPE_ERROR', `Expected a plain record at row ${index}.`);
    }
    for (const key of Reflect.ownKeys(row)) {
      const { value, enumerable } = Object.getOwnPropertyDescriptor(row, key);
      const primitive = value === null || Number.isFinite(value) ||
        typeof value === 'boolean' || typeof value === 'string';
      if (typeof key !== 'string' || !enumerable || !primitive) {
        throw queryError('QUERY_TYPE_ERROR', `Expected a flat JSON field at row ${index}, key ${String(key)}.`);
      }
      columns.add(key);
    }
  }
  return columns;
}

function validateColumns({ select, where, orderBy }, columns) {
  const references = select.filter(item => item.kind === 'column' || item.kind === 'sum')
    .map(item => item.name);
  for (const predicate of where) references.push(predicate.column);
  if (orderBy) references.push(orderBy.column);

  for (const column of references) {
    if (!columns.has(column)) {
      throw queryError('UNKNOWN_COLUMN', `Unknown column "${column}".`);
    }
  }
}

function fieldValue(row, column) {
  return Object.hasOwn(row, column) ? row[column] : null;
}

function matches(row, { column, op, value }) {
  const field = fieldValue(row, column);
  if (op === '=') return field === value;
  if (op === '!=') return field !== value;
  if (typeof field !== typeof value || (typeof field !== 'number' && typeof field !== 'string')) {
    return false;
  }
  switch (op) {
    case '<': return field < value;
    case '<=': return field <= value;
    case '>': return field > value;
    case '>=': return field >= value;
  }
}

function sortRows(rows, { column, direction }) {
  let type;
  for (const row of rows) {
    const value = fieldValue(row, column);
    if (value === null) continue;
    const current = typeof value;
    if ((current !== 'number' && current !== 'string') || (type && type !== current)) {
      throw queryError('QUERY_TYPE_ERROR', `ORDER BY "${column}" requires only numbers or only strings.`);
    }
    type = current;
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
  if (!Number.isFinite(sum)) {
    throw queryError('QUERY_TYPE_ERROR', `SUM("${column}") exceeds the finite number range.`);
  }
  return sum;
}

export function execute(query, rows) {
  const ast = parse(query);
  const columns = collectColumns(rows);
  if (rows.length) validateColumns(ast, columns);

  const filtered = [];
  for (const row of rows) {
    if (ast.where.every(predicate => matches(row, predicate))) filtered.push(row);
  }
  if (ast.orderBy) sortRows(filtered, ast.orderBy);

  const [first] = ast.select;
  let result;
  switch (first.kind) {
    case 'count':
      result = [{ count: filtered.length }];
      break;
    case 'sum':
      result = [{ sum: sumColumn(filtered, first.name) }];
      break;
    case 'star':
      result = filtered.map(row => ({ ...row }));
      break;
    case 'column':
      result = filtered.map(row => Object.fromEntries(
        ast.select.map(({ name }) => [name, fieldValue(row, name)])
      ));
      break;
  }
  return ast.limit === null ? result : result.slice(0, ast.limit);
}
