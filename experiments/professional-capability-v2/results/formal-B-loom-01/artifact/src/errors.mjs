export class TrackerError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

export function requireInput(condition, message) {
  if (!condition) throw new TrackerError('INVALID_INPUT', message);
}

export function isObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}
