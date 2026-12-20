import { parse } from './parser.mjs'

function queryError(code, message) {
  return Object.assign(new Error(message), { code })
}

function isPlainRecord(value) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false
  const prototype = Object.getPrototypeOf(value)
  return prototype === Object.prototype || prototype === null
}

function forEachJsonElement(array, visit) {
  // A JSON array has an own data element at every index, plus its length.
  if (Reflect.ownKeys(array).length !== array.length + 1) {
    throw queryError('QUERY_TYPE_ERROR', 'Expected a dense JSON array with only indexed elements')
  }
  for (let index = 0; index < array.length; index++) {
    const element = Object.getOwnPropertyDescriptor(array, index)
    if (!element || !Object.hasOwn(element, 'value')) {
      throw queryError('QUERY_TYPE_ERROR', `Expected a JSON data element at index ${index}`)
    }
    visit(element.value)
  }
}

function validateValue(value, ancestors) {
  if (value === null || typeof value === 'string' || typeof value === 'boolean' ||
      Number.isFinite(value)) return

  if (!Array.isArray(value) && !isPlainRecord(value)) {
    throw queryError('QUERY_TYPE_ERROR', 'Record fields must contain JSON values')
  }
  if (ancestors.has(value)) {
    throw queryError('QUERY_TYPE_ERROR', 'Record fields must not contain cycles')
  }
  ancestors.add(value)
  if (Array.isArray(value)) {
    forEachJsonElement(value, item => validateValue(item, ancestors))
  } else {
    for (const key of Reflect.ownKeys(value)) {
      const field = Object.getOwnPropertyDescriptor(value, key)
      if (typeof key !== 'string' || !field.enumerable || !Object.hasOwn(field, 'value')) {
        throw queryError('QUERY_TYPE_ERROR', 'Expected an enumerable JSON data field')
      }
      validateValue(field.value, ancestors)
    }
  }
  ancestors.delete(value)
}

function validateRows(rows) {
  if (!Array.isArray(rows)) throw queryError('QUERY_TYPE_ERROR', 'Expected an array of records')
  const ancestors = new Set()
  forEachJsonElement(rows, row => {
    if (!isPlainRecord(row)) throw queryError('QUERY_TYPE_ERROR', 'Expected a plain JSON record')
    validateValue(row, ancestors)
  })
}

function validateColumns({ select, where, orderBy }, rows) {
  if (rows.length === 0) return
  const columns = new Set(where.map(predicate => predicate.column))
  for (const item of select) {
    if (item.kind === 'column' || item.kind === 'sum') columns.add(item.name)
  }
  if (orderBy) columns.add(orderBy.column)
  for (const column of columns) {
    if (!rows.some(row => Object.hasOwn(row, column))) {
      throw queryError('UNKNOWN_COLUMN', `Unknown column "${column}"`)
    }
  }
}

function fieldValue(row, column) {
  return Object.hasOwn(row, column) ? row[column] : null
}

function matches(row, { column, op, value }) {
  const field = fieldValue(row, column)
  if (op === '=') return field === value
  if (op === '!=') return field !== value
  if (typeof field !== typeof value || (typeof field !== 'number' && typeof field !== 'string')) {
    return false
  }
  switch (op) {
    case '>': return field > value
    case '>=': return field >= value
    case '<': return field < value
    case '<=': return field <= value
  }
}

function orderRows(rows, { column, direction }) {
  let columnType
  // A comparator alone may never see a singleton or compare two non-null values.
  for (const row of rows) {
    const value = fieldValue(row, column)
    if (value === null) continue
    const type = typeof value
    if ((type !== 'number' && type !== 'string') || (columnType && columnType !== type)) {
      throw queryError('QUERY_TYPE_ERROR', `ORDER BY "${column}" requires all numbers or all strings`)
    }
    columnType = type
  }
  const sign = direction === 'DESC' ? -1 : 1
  rows.sort((a, b) => {
    const left = fieldValue(a, column)
    const right = fieldValue(b, column)
    if (left === right) return 0
    if (left === null) return 1
    if (right === null) return -1
    return left < right ? -sign : sign
  })
}

function sumColumn(rows, column) {
  let sum = 0
  for (const row of rows) {
    const value = fieldValue(row, column)
    if (value === null) continue
    if (typeof value !== 'number') {
      throw queryError('QUERY_TYPE_ERROR', `SUM("${column}") requires numeric values`)
    }
    sum += value
  }
  if (!Number.isFinite(sum)) throw queryError('QUERY_TYPE_ERROR', 'SUM exceeds the finite number range')
  return sum
}

export function execute(query, rows) {
  const ast = parse(query)
  validateRows(rows)
  validateColumns(ast, rows)

  const filtered = rows.filter(row => ast.where.every(predicate => matches(row, predicate)))
  if (ast.orderBy) orderRows(filtered, ast.orderBy)

  const [first] = ast.select
  if (first.kind === 'count' || first.kind === 'sum') {
    const value = first.kind === 'count' ? filtered.length : sumColumn(filtered, first.name)
    return ast.limit === 0 ? [] : [{ [first.kind]: value }]
  }
  const output = ast.limit === null ? filtered : filtered.slice(0, ast.limit)
  if (first.kind === 'star') return output.map(row => ({ ...row }))
  return output.map(row => Object.fromEntries(
    ast.select.map(({ name }) => [name, fieldValue(row, name)])
  ))
}
