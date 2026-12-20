export const DEFAULT_WEEK = '2026-W50'
export const ROSTER = Object.freeze({ Alex: 24, Mei: 20, Sam: 16 })
export const STATUSES = Object.freeze(['planned', 'active', 'done'])
export const STORAGE_KEY = 'weekcraft.tasks.v1'

export class FieldError extends Error {
  constructor(field, message) {
    super(message)
    this.field = field
  }
}

// January 4 always falls in ISO week one. Its Monday anchors the ISO year.
export function weekStart(week) {
  if (typeof week !== 'string') return null
  const match = /^(\d{4,})-W(\d{2})$/.exec(week)
  if (!match) return null
  const year = Number(match[1])
  const number = Number(match[2])
  if (year < 1 || number < 1 || number > 53) return null
  const monday = new Date(0)
  monday.setUTCFullYear(year, 0, 4)
  monday.setUTCDate(4 - (monday.getUTCDay() + 6) % 7 + (number - 1) * 7)
  const thursday = new Date(monday)
  thursday.setUTCDate(monday.getUTCDate() + 3)
  return thursday.getUTCFullYear() === year ? monday : null
}

export function validateTask(draft) {
  const title = typeof draft.title === 'string' ? draft.title.trim() : ''
  if (!title) throw new FieldError('title', 'Give this task a title.')
  if ([...title].length > 120) throw new FieldError('title', 'Shorten the task title to 120 characters or fewer.')
  if (typeof draft.assignee !== 'string' || !Object.hasOwn(ROSTER, draft.assignee)) {
    throw new FieldError('assignee', 'Choose Alex, Mei or Sam as the assignee.')
  }
  const estimate = ['string', 'number'].includes(typeof draft.estimate) ? Number(draft.estimate) : NaN
  if (!Number.isFinite(estimate) || estimate <= 0 || estimate > 80) {
    throw new FieldError('estimate', 'Enter an estimate greater than 0 and up to 80 hours.')
  }
  if (!weekStart(draft.week)) throw new FieldError('week', 'Choose a valid task week.')
  if (!STATUSES.includes(draft.status)) throw new FieldError('status', 'Choose Planned, Active or Done as the status.')
  return { title, assignee: draft.assignee, week: draft.week, estimate, status: draft.status }
}

export function loadTasks(storage) {
  const raw = storage.getItem(STORAGE_KEY)
  if (raw === null) return []
  try {
    const records = JSON.parse(raw)
    if (!Array.isArray(records)) throw new Error()
    const ids = new Set()
    return records.map(record => {
      if (typeof record.id !== 'string' || !record.id || ids.has(record.id)) throw new Error()
      ids.add(record.id)
      return { id: record.id, ...validateTask(record) }
    })
  } catch {
    throw new Error('The saved task collection could not be read. Check your browser’s site storage before trying again.')
  }
}

function newId() {
  // getRandomValues also works on static servers outside secure contexts.
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), byte => byte.toString(16).padStart(2, '0')).join('')
}

export function saveTask(storage, draft, editingId = null) {
  const values = validateTask(draft)
  const tasks = loadTasks(storage)
  const task = { id: editingId ?? newId(), ...values }
  if (editingId === null) {
    tasks.push(task)
  } else {
    const index = tasks.findIndex(record => record.id === editingId)
    if (index < 0) throw new Error('This task was removed in another tab. Cancel the edit to start a new task.')
    tasks[index] = task
  }
  storage.setItem(STORAGE_KEY, JSON.stringify(tasks))
  return { tasks, task }
}

export function deleteTask(storage, id) {
  const tasks = loadTasks(storage).filter(task => task.id !== id)
  storage.setItem(STORAGE_KEY, JSON.stringify(tasks))
  return tasks
}

export function tasksInWeek(tasks, week) {
  return tasks.filter(task => task.week === week)
}

export function filterTasks(weekTasks, { search = '', assignee = 'all', status = 'all' } = {}) {
  const query = search.trim().toLowerCase()
  return weekTasks.filter(task =>
    task.title.toLowerCase().includes(query) &&
    (assignee === 'all' || task.assignee === assignee) &&
    (status === 'all' || task.status === status)
  )
}

function decimalParts(value) {
  const [mantissa, exponent = '0'] = String(value).split('e')
  const [whole, fraction = ''] = mantissa.split('.')
  return { units: BigInt(whole + fraction), places: fraction.length - Number(exponent) }
}

// Keep the usual numeric result when its decimal representation is exact.
// Larger sums can require more significant digits than a Number can carry.
export function sumHours(hours) {
  let sum = 0n
  let scale = 0
  for (const hoursValue of hours) {
    const { units, places } = decimalParts(hoursValue)
    if (places > scale) {
      sum *= 10n ** BigInt(places - scale)
      scale = places
    }
    sum += units * 10n ** BigInt(scale - places)
  }
  const number = Number(`${sum}e-${scale}`)
  const { units, places } = decimalParts(number)
  if (places <= scale && units * 10n ** BigInt(scale - places) === sum) return number

  const digits = String(sum < 0n ? -sum : sum).padStart(scale + 1, '0')
  const point = digits.length - scale
  const fraction = digits.slice(point).replace(/0+$/, '')
  return (sum < 0n ? '-' : '') + digits.slice(0, point) + (fraction ? '.' + fraction : '')
}

function capacitySummary(load, capacity) {
  const remaining = sumHours([capacity, `-${load}`])
  return { load, capacity, remaining, overloaded: String(remaining).startsWith('-') }
}

export function capacityForWeek(weekTasks) {
  const committed = weekTasks.filter(task => task.status !== 'done')
  const people = Object.entries(ROSTER).map(([name, capacity]) => {
    const load = sumHours(committed.filter(task => task.assignee === name).map(task => task.estimate))
    return { name, ...capacitySummary(load, capacity) }
  })
  const teamLoad = sumHours(people.map(person => person.load))
  const teamCapacity = people.reduce((total, person) => total + person.capacity, 0)
  return { people, ...capacitySummary(teamLoad, teamCapacity) }
}

const CSV_COLUMNS = ['id', 'title', 'assignee', 'week', 'estimate', 'status']

function csvField(value) {
  const field = String(value)
  return /[",\r\n]/.test(field) ? '"' + field.replaceAll('"', '""') + '"' : field
}

export function exportWeekCsv(tasks, week) {
  const rows = tasksInWeek(tasks, week).map(task => CSV_COLUMNS.map(key => csvField(task[key])).join(','))
  return [CSV_COLUMNS.join(','), ...rows].join('\r\n') + '\r\n'
}
