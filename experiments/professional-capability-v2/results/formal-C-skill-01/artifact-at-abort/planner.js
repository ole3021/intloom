export const DEFAULT_WEEK = '2026-W50';
export const ROSTER = Object.freeze({ Alex: 24, Mei: 20, Sam: 16 });
export const STATUSES = Object.freeze(['planned', 'active', 'done']);
export const STORAGE_KEY = 'weekcraft.tasks.v1';
const DAY = 86_400_000;

function januaryFourth(year) {
  const date = new Date(0);
  date.setUTCFullYear(year, 0, 4);
  return date;
}

function firstMonday(year) {
  const fourth = januaryFourth(year);
  return fourth.getTime() - ((fourth.getUTCDay() + 6) % 7) * DAY;
}

export function weekStart(week) {
  if (typeof week !== 'string') return null;
  const match = /^(\d{4})-W(\d{2})$/.exec(week);
  if (!match) return null;
  const year = Number(match[1]);
  const number = Number(match[2]);
  const start = firstMonday(year) + (number - 1) * 7 * DAY;
  if (year === 0 || number < 1 || start >= firstMonday(year + 1)) return null;
  return new Date(start);
}

export function shiftWeek(week, step) {
  const start = weekStart(week);
  if (!start) return week;
  const monday = start.getTime() + step * 7 * DAY;
  const year = new Date(monday + 3 * DAY).getUTCFullYear();
  if (year < 1 || year > 9999) return week;
  const number = 1 + Math.round((monday - firstMonday(year)) / (7 * DAY));
  return String(year).padStart(4, '0') + '-W' + String(number).padStart(2, '0');
}

export function weekRange(week) {
  const start = weekStart(week);
  const end = new Date(start.getTime() + 6 * DAY);
  const format = new Intl.DateTimeFormat('en-US', {
    month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC',
  });
  return format.formatRange(start, end);
}

export class FieldError extends Error {
  constructor(field, message) {
    super(message);
    this.field = field;
  }
}

export function validateTask(input) {
  const title = typeof input.title === 'string' ? input.title.trim() : '';
  if (!title) throw new FieldError('title', 'Enter a task title.');
  if ([...title].length > 120) throw new FieldError('title', 'Use 120 characters or fewer for the title.');
  if (typeof input.assignee !== 'string' || !Object.hasOwn(ROSTER, input.assignee)) throw new FieldError('assignee', 'Choose a team member.');
  if (!weekStart(input.week)) throw new FieldError('week', 'Choose a valid task week.');
  const raw = typeof input.estimate === 'string' ? input.estimate.trim() : input.estimate;
  const estimate = typeof raw === 'number' || (typeof raw === 'string' && /^\+?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(raw))
    ? Number(raw) : NaN;
  if (!Number.isFinite(estimate) || estimate <= 0 || estimate > 80) {
    throw new FieldError('estimate', 'Enter an estimate greater than 0 and up to 80 hours.');
  }
  if (!STATUSES.includes(input.status)) throw new FieldError('status', 'Choose a task status.');
  return { title, assignee: input.assignee, week: input.week, estimate, status: input.status };
}

export function forWeek(tasks, week) {
  return tasks.filter(task => task.week === week);
}

export function filterTasks(weekly, { search = '', assignee = 'all', status = 'all' } = {}) {
  const query = search.trim().toLowerCase();
  return weekly.filter(task =>
    task.title.toLowerCase().includes(query) &&
    (assignee === 'all' || task.assignee === assignee) &&
    (status === 'all' || task.status === status)
  );
}

// Add decimal hours at a common scale so e.g. 23.9 + 0.1 is exactly at capacity.
function decimalSum(values) {
  const parts = values.map(value => {
    const [mantissa, exp = '0'] = String(value).split('e');
    const [integer, fraction = ''] = mantissa.split('.');
    return { digits: BigInt(integer + fraction), scale: fraction.length - Number(exp) };
  });
  const scale = parts.reduce((max, part) => Math.max(max, part.scale), 0);
  const total = parts.reduce((sum, part) => sum + part.digits * 10n ** BigInt(scale - part.scale), 0n);
  const digits = String(total < 0n ? -total : total).padStart(scale + 1, '0');
  if (!scale) return String(total);
  const fractional = digits.slice(-scale).replace(/0+$/, '');
  return (total < 0n ? '-' : '') + digits.slice(0, -scale) + (fractional ? '.' + fractional : '');
}

export function weeklyCapacity(weekly) {
  const people = Object.entries(ROSTER).map(([name, capacity]) => {
    const hours = weekly.filter(task => task.assignee === name && task.status !== 'done').map(task => task.estimate);
    const load = decimalSum(hours);
    const balance = decimalSum([capacity, '-' + load]);
    return { name, capacity, load, balance, overloaded: balance.startsWith('-') };
  });
  const load = decimalSum(people.map(person => person.load));
  const capacity = people.reduce((sum, person) => sum + person.capacity, 0);
  return { people, load, capacity };
}

const CSV_FIELDS = ['id', 'title', 'assignee', 'week', 'estimate', 'status'];

export function weeklyCSV(tasks, week) {
  const records = forWeek(tasks, week).map(task => CSV_FIELDS.map(key => {
    const field = String(task[key]);
    return /[",\r\n]/.test(field) ? '"' + field.replaceAll('"', '""') + '"' : field;
  }).join(','));
  return [CSV_FIELDS.join(','), ...records].join('\r\n');
}

export function readTasks(storage) {
  const data = storage.getItem(STORAGE_KEY);
  if (data === null) return [];
  try {
    const array = JSON.parse(data);
    if (!Array.isArray(array)) throw new Error();
    const seen = new Set();
    return array.map(record => {
      if (typeof record.id !== 'string' || !record.id || seen.has(record.id)) throw new Error();
      seen.add(record.id);
      return { id: record.id, ...validateTask(record) };
    });
  } catch {
    throw new Error('Saved task data could not be read. Restore a valid browser storage backup and retry.');
  }
}

export function newId() {
  if (typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), n => n.toString(16).padStart(2, '0')).join('');
}

// Always start from the latest collection and return only after storage accepts the write.
export function changeTask(storage, { action, id, input }) {
  const tasks = readTasks(storage);
  const index = tasks.findIndex(task => task.id === id);
  if (action === 'add') {
    const fields = validateTask(input);
    tasks.push({ id: newId(), ...fields });
  } else {
    if (index < 0) throw new Error('This task has already been deleted. Refresh the view and try again.');
    if (action === 'delete') tasks.splice(index, 1);
    else if (action === 'edit') tasks[index] = { id, ...validateTask(input) };
    else throw new Error('Unknown task action.');
  }
  storage.setItem(STORAGE_KEY, JSON.stringify(tasks));
  return tasks;
}
