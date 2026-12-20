export class LedgerError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

export function invalid(message) {
  throw new LedgerError('INVALID_INPUT', message);
}
