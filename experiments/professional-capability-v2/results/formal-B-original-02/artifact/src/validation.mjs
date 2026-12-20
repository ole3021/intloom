export class LedgerError extends Error {
  constructor(code, message) {
    super(message)
    this.code = code
  }
}

export function requireInput(condition, message) {
  if (!condition) throw new LedgerError('INVALID_INPUT', message)
}

export function isObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

export function formatId(number) {
  return 'I' + String(number).padStart(4, '0')
}

export function idNumber(id) {
  requireInput(typeof id === 'string' && /^I[0-9]{4,}$/.test(id), 'Expected an issue ID such as I0001.')
  const number = BigInt(id.slice(1))
  requireInput(number > 0n && formatId(number) === id,
    'Expected an issue ID such as I0001.')
  return number
}

export function checkStatus(status) {
  requireInput(['open', 'in_progress', 'done'].includes(status), 'Invalid status.')
}

export function checkPriority(priority) {
  requireInput(['low', 'normal', 'high'].includes(priority), 'Invalid priority.')
}

export function issueFields({ title, status, priority, dependsOn }) {
  requireInput(typeof title === 'string', 'Expected a string title.')
  const trimmed = title.trim()
  requireInput(trimmed.length > 0 && [...trimmed].length <= 120, 'A title must contain 1 to 120 characters.')
  checkStatus(status)
  checkPriority(priority)
  requireInput(Array.isArray(dependsOn), 'Expected dependsOn to be an array.')
  for (const id of dependsOn) idNumber(id)
  requireInput(new Set(dependsOn).size === dependsOn.length, 'Dependency IDs must be unique.')
  return { title: trimmed, status, priority, dependsOn }
}
