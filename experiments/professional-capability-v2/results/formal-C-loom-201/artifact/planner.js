export const DEFAULT_WEEK = '2026-W50';
export const ROSTER = Object.freeze({ Alex: 24, Mei: 20, Sam: 16 });
export const STATUSES = Object.freeze(['planned', 'active', 'done']);
export const STORAGE_KEY = 'weekcraft.ledger.v1';

export class FieldError extends Error {
  constructor(field, message) {
    super(message);
    this.field = field;
  }
}

function firstMonday(year) {
  const date = new Date(0);
  date.setUTCFullYear(year, 0, 4);
  date.setUTCDate(4 - (date.getUTCDay() + 6) % 7);
  return date;
}

const WEEK_MS = 7 * 86400000;

export function weekBounds(week) {
  if (typeof week !== 'string') return null;
  const match = /^(\d{4})-W(\d{2})$/.exec(week);
  if (!match) return null;
  const year = Number(match[1]);
  const number = Number(match[2]);
  if (year < 1 || number < 1) return null;
  const start = new Date(+firstMonday(year) + (number - 1) * WEEK_MS);
  if (start >= firstMonday(year + 1)) return null;
  const end = new Date(+start + WEEK_MS - 86400000);
  return { start, end };
}

export function validateTask(draft) {
  const title = typeof draft.title === 'string' ? draft.title.trim() : '';
  if (!title) throw new FieldError('title', 'Enter a title for this task.');
  if ([...title].length > 120) throw new FieldError('title', 'Shorten the title to 120 characters or fewer.');
  if (typeof draft.assignee !== 'string' || !Object.hasOwn(ROSTER, draft.assignee)) {
    throw new FieldError('assignee', 'Choose Alex, Mei or Sam.');
  }
  if (!weekBounds(draft.week)) throw new FieldError('week', 'Choose a valid week for this task.');
  const estimate = typeof draft.estimate === 'string' || typeof draft.estimate === 'number'
    ? Number(draft.estimate) : NaN;
  if (!Number.isFinite(estimate) || estimate <= 0 || estimate > 80) {
    throw new FieldError('estimate', 'Enter an estimate greater than 0 and up to 80 hours.');
  }
  if (!STATUSES.includes(draft.status)) throw new FieldError('status', 'Choose a status for this task.');
  return { title, assignee: draft.assignee, week: draft.week, estimate, status: draft.status };
}

function generateId() {
  if (globalThis.crypto.randomUUID) return crypto.randomUUID();
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), n => n.toString(16).padStart(2, '0')).join('');
}

export function sameTaskVersion(current, original) {
  return Object.keys(current).every(key => current[key] === original[key]);
}

function originalIndex(tasks, original) {
  const index = tasks.findIndex(task => task.id === original.id);
  if (index < 0) throw new Error('This task was removed in another tab. Your draft is still here.');
  if (!sameTaskVersion(tasks[index], original)) {
    throw new Error('This task changed in another tab. Reopen it to use the latest version.');
  }
  return index;
}

export function saveTask(tasks, draft, original = null) {
  const fields = validateTask(draft);
  if (!original) return [...tasks, { id: generateId(), ...fields }];
  const index = originalIndex(tasks, original);
  const updated = tasks.slice();
  updated[index] = { id: original.id, ...fields };
  return updated;
}

export function deleteTask(tasks, original) {
  const index = originalIndex(tasks, original);
  return tasks.filter((_, position) => position !== index);
}

export function loadLedger(storage) {
  const raw = storage.getItem(STORAGE_KEY);
  if (raw === null) return [];
  try {
    const ledger = JSON.parse(raw);
    if (ledger.version !== 1 || !Array.isArray(ledger.tasks)) throw new Error();
    const ids = new Set();
    return ledger.tasks.map(task => {
      if (typeof task.id !== 'string' || !task.id.trim() || ids.has(task.id)) throw new Error();
      ids.add(task.id);
      return { id: task.id, ...validateTask(task) };
    });
  } catch {
    throw new Error('The saved ledger could not be read. Its contents have been preserved.');
  }
}

export function updateLedger(storage, update) {
  const tasks = update(loadLedger(storage));
  storage.setItem(STORAGE_KEY, JSON.stringify({ version: 1, tasks }));
  return tasks;
}

export function tasksForWeek(tasks, week) {
  return tasks.filter(task => task.week === week);
}

export function filterTasks(weekTasks, { query = '', assignee = 'all', status = 'all' } = {}) {
  const search = query.trim().toLowerCase();
  return weekTasks.filter(task =>
    task.title.toLowerCase().includes(search) &&
    (assignee === 'all' || task.assignee === assignee) &&
    (status === 'all' || task.status === status)
  );
}

// Add the entered decimal values at a common scale so fractional estimates
// do not accumulate binary rounding errors at the capacity boundary.
export function sumHours(values) {
  let sum = 0n;
  let scale = 0;
  for (const value of values) {
    const [digits, exponent = '0'] = String(value).toLowerCase().split('e');
    const [whole, fraction = ''] = digits.split('.');
    const places = fraction.length - Number(exponent);
    const nextScale = Math.max(scale, places);
    sum = sum * 10n ** BigInt(nextScale - scale)
      + BigInt(whole + fraction) * 10n ** BigInt(nextScale - places);
    scale = nextScale;
  }
  const digits = (sum < 0n ? -sum : sum).toString().padStart(scale + 1, '0');
  const whole = scale ? digits.slice(0, -scale) : digits;
  const fraction = scale ? digits.slice(-scale).replace(/0+$/, '') : '';
  const decimal = (sum < 0n ? '-' : '') + whole + (fraction ? '.' + fraction : '');

  // Preserve numeric results when their decimal spelling is lossless. A total
  // between representable numbers must travel as text, including into later sums.
  const numeric = Number(decimal);
  return String(numeric) === decimal ? numeric : decimal;
}

function summarizeCapacity(capacity, estimates) {
  const load = sumHours(estimates);
  // Negating a decimal string with unary minus would round the load to Number.
  const remaining = String(sumHours([capacity, '-' + load]));
  const overloaded = remaining.startsWith('-');
  return { capacity, load, overloaded, balance: overloaded ? remaining.slice(1) : remaining };
}

export function capacityForWeek(weekTasks) {
  const people = Object.entries(ROSTER).map(([name, capacity]) => {
    const open = weekTasks.filter(task => task.assignee === name && task.status !== 'done');
    return { name, ...summarizeCapacity(capacity, open.map(task => task.estimate)) };
  });
  const capacity = people.reduce((total, person) => total + person.capacity, 0);
  return { people, ...summarizeCapacity(capacity, people.map(person => person.load)) };
}

const COLUMNS = ['id', 'title', 'assignee', 'week', 'estimate', 'status'];
function csvField(value) {
  const text = String(value);
  return /[,"\r\n]/.test(text) ? '"' + text.replaceAll('"', '""') + '"' : text;
}

export function weekCsv(tasks, week) {
  const rows = tasksForWeek(tasks, week).map(task => COLUMNS.map(key => csvField(task[key])).join(','));
  return [COLUMNS.join(','), ...rows].join('\r\n');
}
