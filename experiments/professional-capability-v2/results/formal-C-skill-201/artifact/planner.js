export const DEFAULT_WEEK = '2026-W50'
export const ROSTER = Object.freeze({ Alex: 24, Mei: 20, Sam: 16 })
export const STATUSES = ['planned', 'active', 'done']
export const STORAGE_KEY = 'weekcraft.tasks.v1'
const CSV_COLUMNS = ['id', 'title', 'assignee', 'week', 'estimate', 'status']
const DAY = 86_400_000

function utcDay(year, month, day) {
  const result = new Date(0)
  result.setUTCFullYear(year, month, day)
  return result
}

export function weekMonday(week) {
  const match = /^(\d{4,})-W(\d{2})$/.exec(week)
  if (!match) return null
  const year = Number(match[1])
  const number = Number(match[2])
  if (year < 1 || number < 1 || number > 53) return null
  const jan4 = utcDay(year, 0, 4)
  const monday = jan4.getTime() + ((number - 1) * 7 - (jan4.getUTCDay() + 6) % 7) * DAY
  // The Thursday of an ISO week always belongs to its numbered year.
  if (new Date(monday + 3 * DAY).getUTCFullYear() !== year) return null
  return new Date(monday)
}

export function adjacentWeek(week, direction) {
  const nextThursday = new Date(weekMonday(week).getTime() + (7 * direction + 3) * DAY)
  const year = nextThursday.getUTCFullYear()
  if (year < 1 || !Number.isFinite(year)) return week
  const number = Math.floor((nextThursday - utcDay(year, 0, 1)) / (7 * DAY)) + 1
  return String(year).padStart(4, '0') + '-W' + String(number).padStart(2, '0')
}

export function weekDateRange(week) {
  const monday = weekMonday(week)
  const formatter = new Intl.DateTimeFormat('en-US', {
    month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC',
  })
  return formatter.formatRange(monday, new Date(monday.getTime() + 6 * DAY))
}

export class FieldError extends Error {
  constructor(field, message) {
    super(message)
    this.field = field
  }
}

export function validateTask(draft) {
  const title = typeof draft.title === 'string' ? draft.title.trim() : ''
  if (!title) throw new FieldError('title', 'Enter a title for this task.')
  if (Array.from(title).length > 120) throw new FieldError('title', 'Shorten the title to 120 characters or fewer.')
  if (typeof draft.assignee !== 'string' || !Object.hasOwn(ROSTER, draft.assignee)) {
    throw new FieldError('assignee', 'Choose a team member for this task.')
  }
  const estimate = typeof draft.estimate === 'string' ? Number(draft.estimate) : draft.estimate
  if (!Number.isFinite(estimate) || estimate <= 0 || estimate > 80) {
    throw new FieldError('estimate', 'Enter an estimate greater than 0 and up to 80 hours.')
  }
  if (typeof draft.week !== 'string' || !weekMonday(draft.week)) throw new FieldError('week', 'Choose a valid ISO week for this task.')
  if (!STATUSES.includes(draft.status)) throw new FieldError('status', 'Choose a task status.')
  return { title, assignee: draft.assignee, week: draft.week, estimate, status: draft.status }
}

export function generateId() {
  if (globalThis.crypto.randomUUID) return globalThis.crypto.randomUUID()
  // getRandomValues also works on a static server outside a secure context.
  return Array.from(globalThis.crypto.getRandomValues(new Uint8Array(16)), byte => byte.toString(16).padStart(2, '0')).join('')
}

export function createRepository(storage) {
  function read() {
    const source = storage.getItem(STORAGE_KEY)
    if (source === null) return []
    try {
      const records = JSON.parse(source)
      if (!Array.isArray(records)) throw new Error()
      const ids = new Set()
      return records.map(record => {
        if (typeof record.id !== 'string' || !record.id || ids.has(record.id)) throw new Error()
        ids.add(record.id)
        return { id: record.id, ...validateTask(record) }
      })
    } catch {
      throw new Error('Saved tasks could not be read. Your stored copy has been kept.')
    }
  }

  function commit(records) {
    storage.setItem(STORAGE_KEY, JSON.stringify(records))
    return records
  }

  function findIndex(records, id) {
    const index = records.findIndex(record => record.id === id)
    if (index === -1) throw new Error('This task was removed in another tab.')
    return index
  }

  return {
    read,
    save(draft, id = null) {
      const values = validateTask(draft)
      const records = read()
      if (id === null) records.push({ id: generateId(), ...values })
      else records[findIndex(records, id)] = { id, ...values }
      return commit(records)
    },
    remove(id) {
      const records = read()
      records.splice(findIndex(records, id), 1)
      return commit(records)
    },
  }
}

export function weekTasks(tasks, week) {
  return tasks.filter(task => task.week === week)
}

export function filterTasks(tasks, { query = '', assignee = 'all', status = 'all' } = {}) {
  const needle = query.trim().toLowerCase()
  return tasks.filter(task => task.title.toLowerCase().includes(needle) &&
    (assignee === 'all' || task.assignee === assignee) &&
    (status === 'all' || task.status === status))
}

// Format unsigned units at the week's common decimal scale, dropping trailing zeros.
function decimalHours(units, scale) {
  if (scale === 0) return units.toString()
  const digits = units.toString().padStart(scale + 1, '0')
  const fraction = digits.slice(-scale).replace(/0+$/, '')
  return digits.slice(0, -scale) + (fraction ? '.' + fraction : '')
}

export function capacityForWeek(tasks, week) {
  const booked = weekTasks(tasks, week).filter(task => task.status !== 'done').map(task => {
    const [mantissa, exponent = '0'] = String(task.estimate).split('e')
    const [whole, fraction = ''] = mantissa.split('.')
    return { assignee: task.assignee, digits: BigInt(whole + fraction), scale: fraction.length - Number(exponent) }
  })
  // Use one unit small enough for every estimate, including scientific notation.
  const scale = booked.reduce((max, entry) => Math.max(max, entry.scale), 0)
  const unitsPerHour = 10n ** BigInt(scale)
  const bookedUnits = new Map()
  let teamUnits = 0n
  for (const entry of booked) {
    const units = entry.digits * 10n ** BigInt(scale - entry.scale)
    bookedUnits.set(entry.assignee, (bookedUnits.get(entry.assignee) ?? 0n) + units)
    teamUnits += units
  }
  const people = Object.entries(ROSTER).map(([name, capacity]) => {
    const units = bookedUnits.get(name) ?? 0n
    const remaining = BigInt(capacity) * unitsPerHour - units
    const overloaded = remaining < 0n
    const loadText = decimalHours(units, scale)
    const magnitude = decimalHours(overloaded ? -remaining : remaining, scale)
    const balanceLabel = remaining === 0n ? 'At capacity' : magnitude + (overloaded ? ' h over capacity' : ' h available')
    return {
      name, capacity, overloaded, loadText, balanceLabel,
      load: Number(loadText), balance: Number(magnitude) * (overloaded ? -1 : 1),
    }
  })
  const loadText = decimalHours(teamUnits, scale)
  return {
    people, loadText, load: Number(loadText),
    capacity: people.reduce((total, person) => total + person.capacity, 0),
  }
}

export function weekCsv(tasks, week) {
  const escape = value => {
    const text = String(value)
    return /[",\r\n]/.test(text) ? '"' + text.replaceAll('"', '""') + '"' : text
  }
  const rows = weekTasks(tasks, week).map(task => CSV_COLUMNS.map(key => escape(task[key])).join(','))
  return [CSV_COLUMNS.join(','), ...rows].join('\r\n')
}
