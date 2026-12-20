import { parse } from './parser.mjs';

function queryError(code, message) {
  return Object.assign(new Error(message), { code });
}

function isPlainRecord(row) {
  if (row === null || typeof row !== 'object') return false;
  const prototype = Object.getPrototypeOf(row);
  if (prototype === Object.prototype || prototype === null) return true;

  // Another realm has its own Object.prototype and native Object constructor.
  if (Object.getPrototypeOf(prototype) !== null) return false;
  const ctor = Object.getOwnPropertyDescriptor(prototype, 'constructor')?.value;
  return typeof ctor === 'function' && ctor.prototype === prototype &&
    Function.prototype.toString.call(ctor) === Function.prototype.toString.call(Object);
}

function validateRows(rows) {
  if (!Array.isArray(rows)) {
    throw queryError('QUERY_TYPE_ERROR', 'Expected an array of records.');
  }

  const columns = new Set();
  for (let index = 0; index < rows.length; index++) {
    const row = rows[index];
    if (!isPlainRecord(row)) {
      throw queryError('QUERY_TYPE_ERROR', `Row ${index} must be a plain record.`);
    }

    for (const key of Reflect.ownKeys(row)) {
      const field = Object.getOwnPropertyDescriptor(row, key);
      const value = field.value;
      const isScalar = value === null || typeof value === 'string' ||
        typeof value === 'boolean' || Number.isFinite(value);
      if (typeof key !== 'string' || !field.enumerable || !isScalar) {
        throw queryError('QUERY_TYPE_ERROR', `Row ${index} contains an invalid JSON field.`);
      }
      columns.add(key);
    }
  }
  return columns;
}

function checkColumns({ select, where, orderBy }, columns) {
  function requireColumn(name) {
    if (!columns.has(name)) {
      throw queryError('UNKNOWN_COLUMN', `Unknown column "${name}".`);
    }
  }

  for (const item of select) {
    if (item.kind === 'column' || item.kind === 'sum') requireColumn(item.name);
  }
  for (const predicate of where) requireColumn(predicate.column);
  if (orderBy) requireColumn(orderBy.column);
}

function fieldValue(row, column) {
  return Object.hasOwn(row, column) ? row[column] : null;
}

function matches(row, { column, op, value }) {
  const actual = fieldValue(row, column);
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

function orderRows(rows, { column, direction }) {
  let sortType;
  for (const row of rows) {
    const value = fieldValue(row, column);
    if (value === null) continue;
    sortType ??= typeof value;
    if ((sortType !== 'number' && sortType !== 'string') || typeof value !== sortType) {
      throw queryError('QUERY_TYPE_ERROR', `ORDER BY "${column}" requires all numbers or all strings.`);
    }
  }

  const sign = direction === 'DESC' ? -1 : 1;
  rows.sort((a, b) => {
    const left = fieldValue(a, column);
    const right = fieldValue(b, column);
    if (left === right) return 0;
    if (left === null) return 1;
    if (right === null) return -1;
    return left < right ? -sign : sign;
  });
}

function sumColumn(rows, column) {
  let total = 0;
  for (const row of rows) {
    const value = fieldValue(row, column);
    if (value === null) continue;
    if (typeof value !== 'number') {
      throw queryError('QUERY_TYPE_ERROR', `SUM("${column}") requires numeric values.`);
    }
    total += value;
  }
  if (!Number.isFinite(total)) {
    throw queryError('QUERY_TYPE_ERROR', `Sum of "${column}" exceeds the finite numeric range.`);
  }
  return total;
}

/** Run a StreamQL query against flat JSON records, returning fresh result rows. */
export function execute(query, rows) {
  const statement = parse(query);
  const columns = validateRows(rows);
  if (rows.length) checkColumns(statement, columns);

  const { select, where, orderBy, limit } = statement;
  const filtered = [];
  for (const row of rows) {
    if (where.every(predicate => matches(row, predicate))) filtered.push(row);
  }
  if (orderBy) orderRows(filtered, orderBy);

  const [first] = select;
  if (first.kind === 'count' || first.kind === 'sum') {
    const aggregate = first.kind === 'count'
      ? { count: filtered.length }
      : { sum: sumColumn(filtered, first.name) };
    return limit === 0 ? [] : [aggregate];
  }

  // Projection is total after validation, so only copy rows the caller will receive.
  const resultRows = limit === null ? filtered : filtered.slice(0, limit);
  if (first.kind === 'star') return resultRows.map(row => ({ ...row }));
  return resultRows.map(row =>
    Object.fromEntries(select.map(({ name }) => [name, fieldValue(row, name)]))
  );
}
