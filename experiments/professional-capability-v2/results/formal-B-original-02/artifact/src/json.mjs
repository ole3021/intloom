import { constants } from 'node:buffer'

// The JSON reviver exposes the original number token even when Number rounded it.
function integerToken(source) {
  if (/^-?\d+$/.test(source)) return BigInt(source)
  const [mantissa, exponent = '0'] = source.split(/[eE]/)
  if (mantissa.startsWith('-')) return null
  const [whole, fraction = ''] = mantissa.split('.')
  const digits = whole + fraction
  const point = whole.length + Number(exponent)
  if (point <= 0 || /[1-9]/.test(digits.slice(point))) return null
  const extraZeros = Math.max(0, point - digits.length)
  // The expanded integer must fit in a string to be used as an issue ID.
  if (point >= constants.MAX_STRING_LENGTH) return null
  return BigInt(digits.slice(0, point) + '0'.repeat(extraZeros))
}

export function parseLedgerJson(text) {
  return JSON.parse(text, (key, value, context) => {
    if (typeof value === 'number') {
      if (key === 'nextId') return integerToken(context.source)
      if (key === 'version' && value === 1) return integerToken(context.source) === 1n ? 1 : null
    }
    return value
  })
}

export function stringifyLedgerJson(value) {
  return JSON.stringify(value, (_, field) => typeof field === 'bigint' ? JSON.rawJSON(String(field)) : field)
}
