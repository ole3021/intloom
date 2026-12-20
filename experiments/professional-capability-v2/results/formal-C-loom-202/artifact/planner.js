// The stored collection is the source for both the weekly ledger and the filtered list.
export const DEFAULT_WEEK = '2026-W50';
export const ROSTER = Object.freeze({ Alex: 24, Mei: 20, Sam: 16 });
export const STATUSES = Object.freeze(['planned', 'active', 'done']);
export const STORAGE_KEY = 'weekcraft.tasks.v1';

export class FieldError extends Error {
  constructor(field, message) {
    super(message);
    this.field = field;
  }
}

function utcDate(year, month, day) {
  const date = new Date(0);
  date.setUTCFullYear(year, month, day);
  return date;
}

export function validWeek(value) {
  if (typeof value !== 'string') return false;
  const parts = /^(\d{4})-W(\d{2})$/.exec(value);
  if (!parts || Number(parts[1]) === 0) return false;
  const year = Number(parts[1]);
  const week = Number(parts[2]);
  // An ISO year has week 53 when January 1 or December 31 is a Thursday.
  const has53 = utcDate(year, 0, 1).getUTCDay() === 4 || utcDate(year, 11, 31).getUTCDay() === 4;
  return week >= 1 && week <= (has53 ? 53 : 52);
}

export function weekDates(week) {
  if (!validWeek(week)) throw new FieldError('week', 'Choose a valid ISO week.');
  const [year, number] = week.split('-W').map(Number);
  // January 4 always falls in week 1. Count Mondays from that anchor.
  const monday = utcDate(year, 0, 4);
  monday.setUTCDate(4 - (monday.getUTCDay() + 6) % 7 + (number - 1) * 7);
  const sunday = new Date(monday);
  sunday.setUTCDate(monday.getUTCDate() + 6);
  return [monday, sunday];
}

export function normalizeTask(input) {
  const title = typeof input.title === 'string' ? input.title.trim() : '';
  if (!title) throw new FieldError('title', 'Enter a task title.');
  if (Array.from(title).length > 120) throw new FieldError('title', 'Keep the task title to 120 characters or fewer.');
  if (typeof input.assignee !== 'string' || !Object.hasOwn(ROSTER, input.assignee)) {
    throw new FieldError('assignee', 'Choose a team member.');
  }
  if (!validWeek(input.week)) throw new FieldError('week', 'Choose a valid ISO week, such as 2026-W50.');
  const estimate = typeof input.estimate === 'number' || typeof input.estimate === 'string' ? Number(input.estimate) : NaN;
  if (!Number.isFinite(estimate) || estimate <= 0 || estimate > 80) {
    throw new FieldError('estimate', 'Enter hours greater than 0 and up to 80.');
  }
  if (!STATUSES.includes(input.status)) throw new FieldError('status', 'Choose a task status.');
  return { title, assignee: input.assignee, week: input.week, estimate, status: input.status };
}

function generateId() {
  if (globalThis.crypto.randomUUID) return globalThis.crypto.randomUUID();
  // getRandomValues is also available on local HTTP origins without randomUUID.
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), byte => byte.toString(16).padStart(2, '0')).join('');
}

export function readTasks(storage) {
  const raw = storage.getItem(STORAGE_KEY);
  if (raw === null) return [];
  try {
    const entries = JSON.parse(raw);
    if (!Array.isArray(entries)) throw new Error();
    const ids = new Set();
    return entries.map(entry => {
      if (typeof entry.id !== 'string' || !entry.id || ids.has(entry.id)) throw new Error();
      ids.add(entry.id);
      return { id: entry.id, ...normalizeTask(entry) };
    });
  } catch {
    throw new Error('The saved task list could not be read. Your stored data has been preserved.');
  }
}

export function saveTask(storage, input, editId = null) {
  const fields = normalizeTask(input);
  const tasks = readTasks(storage);
  const task = { id: editId ?? generateId(), ...fields };
  if (editId === null) {
    tasks.push(task);
  } else {
    const index = tasks.findIndex(item => item.id === editId);
    if (index < 0) throw new Error('This task was deleted. Cancel the edit to start a new task.');
    tasks[index] = task;
  }
  storage.setItem(STORAGE_KEY, JSON.stringify(tasks));
  return { tasks, task };
}

export function deleteTask(storage, id) {
  const tasks = readTasks(storage).filter(task => task.id !== id);
  storage.setItem(STORAGE_KEY, JSON.stringify(tasks));
  return tasks;
}

export function tasksInWeek(tasks, week) {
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

// Work in decimal units shared by the week's estimates. For example 0.1 and
// 0.05 become 10 and 5 hundredths, so exact capacity stays exact.
function decimalParts(value) {
  const [mantissa, exponent = '0'] = String(value).split('e');
  const [whole, fraction = ''] = mantissa.split('.');
  return { digits: BigInt(whole + fraction), places: fraction.length - Number(exponent) };
}

function decimalText(units, places) {
  if (places === 0) return String(units);
  const digits = String(units).padStart(places + 1, '0');
  const fraction = digits.slice(-places).replace(/0+$/, '');
  return digits.slice(0, -places) + (fraction ? '.' + fraction : '');
}

export function weeklyCapacity(weekly) {
  const open = weekly.filter(task => task.status !== 'done').map(task => ({
    assignee: task.assignee, ...decimalParts(task.estimate)
  }));
  const places = open.reduce((max, entry) => Math.max(max, entry.places), 0);
  const loads = { Alex: 0n, Mei: 0n, Sam: 0n };
  for (const { assignee, digits, places: precision } of open) {
    loads[assignee] += digits * 10n ** BigInt(places - precision);
  }
  function summary(units, capacity) {
    const balance = BigInt(capacity) * 10n ** BigInt(places) - units;
    return {
      load: decimalText(units, places), capacity,
      remaining: decimalText(balance < 0n ? -balance : balance, places),
      overloaded: balance < 0n
    };
  }
  const people = Object.entries(ROSTER).map(([name, capacity]) => ({ name, ...summary(loads[name], capacity) }));
  return { people, team: summary(loads.Alex + loads.Mei + loads.Sam, 60) };
}

const csvFields = ['id', 'title', 'assignee', 'week', 'estimate', 'status'];

function escapeCsv(value) {
  const text = String(value);
  return /[",\r\n]/.test(text) ? '"' + text.replaceAll('"', '""') + '"' : text;
}

export function weekCsv(tasks, week) {
  const rows = tasksInWeek(tasks, week).map(task => csvFields.map(key => escapeCsv(task[key])).join(','));
  return [csvFields.join(','), ...rows].join('\r\n');
}
