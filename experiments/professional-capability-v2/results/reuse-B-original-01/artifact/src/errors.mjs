export class LedgerError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

export function requireInput(condition, message) {
  if (!condition) throw new LedgerError('INVALID_INPUT', message);
}
