export class LedgerError extends Error {
  constructor(code, message) {
    super(message)
    this.code = code
  }
}

export function invalid(message) {
  throw new LedgerError('INVALID_INPUT', message)
}

export function isObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}
