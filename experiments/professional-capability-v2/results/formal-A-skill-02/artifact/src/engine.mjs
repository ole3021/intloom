import { parse } from './parser.mjs';

function queryError(code, message) {
  return Object.assign(new Error(message), { code });
}

function isRecord(value) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  if (prototype === null || prototype === Object.prototype) return true;
  if (Object.getPrototypeOf(prototype) !== null) return false;

  // JSON.parse in another realm uses that realm's native Object.prototype.
  const ctor = Object.getOwnPropertyDescriptor(prototype, 'constructor')?.value;
  return typeof ctor === 'function' && ctor.prototype === prototype &&
    Function.prototype.toString.call(ctor) === Function.prototype.toString.call(Object);
}

function validateRows(rows, { select, where, orderBy }) {
  if (!Array.isArray(rows)) {
    throw queryError('QUERY_TYPE_ERROR', 'Expected an array of records.');
  }
  if (rows.length === 0) return;

  const unknown = new Set(where.map(predicate => predicate.column));
  for (const item of select) {
    if (item.name !== undefined) unknown.add(item.name);
  }
  if (orderBy) unknown.add(orderBy.column);

  for (const [index, row] of rows.entries()) {
    if (!isRecord(row)) {
      throw queryError('QUERY_TYPE_ERROR', `Row ${index} must be a plain JSON record.`);
    }
    for (const key of Reflect.ownKeys(row)) {
      const field = Object.getOwnPropertyDescriptor(row, key);
      if (typeof key !== 'string' || !field.enumerable || !Object.hasOwn(field, 'value')) {
        throw queryError('QUERY_TYPE_ERROR', `Row ${index} must contain only JSON fields.`);
      }
      const value = field.value;
      if (value !== null && typeof value !== 'string' && typeof value !== 'boolean' &&
          !Number.isFinite(value)) {
        throw queryError('QUERY_TYPE_ERROR', `Row ${index}, column "${key}" must contain a flat JSON value.`);
      }
      unknown.delete(key);
    }
  }

  if (unknown.size > 0) {
    throw queryError('UNKNOWN_COLUMN', `Unknown column "${unknown.values().next().value}".`);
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
    if ((current !== 'number' && current !== 'string') || (type && type !== current)) {
      throw queryError('QUERY_TYPE_ERROR', `ORDER BY "${column}" requires all non-null values to be numbers or all to be strings.`);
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
    throw queryError('QUERY_TYPE_ERROR', `SUM("${column}") exceeds the finite number range.`);
  }
  return total;
}

/** Evaluate a StreamQL query against flat records without modifying the input. */
export function execute(query, rows) {
  const ast = parse(query);
  const { select, where, orderBy, limit } = ast;
  const first = select[0];
  const aggregate = first.kind === 'count' || first.kind === 'sum';
  validateRows(rows, ast);
  const filtered = rows.filter(row => where.every(predicate => matches(row, predicate)));
  if (orderBy) orderRows(filtered, orderBy);

  if (aggregate) {
    const record = first.kind === 'count'
      ? { count: filtered.length }
      : { sum: sumColumn(filtered, first.name) };
    return limit === 0 ? [] : [record];
  }

  // With flat, validated fields, only the records surviving LIMIT need copying.
  const selected = limit === null ? filtered : filtered.slice(0, limit);
  if (first.kind === 'star') return selected.map(row => ({ ...row }));
  return selected.map(row =>
    Object.fromEntries(select.map(({ name }) => [name, fieldValue(row, name)]))
  );
}
