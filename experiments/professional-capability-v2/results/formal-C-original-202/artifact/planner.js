export const DEFAULT_WEEK = '2026-W50';
export const ROSTER = Object.freeze({ Alex: 24, Mei: 20, Sam: 16 });
export const STATUSES = Object.freeze(['planned', 'active', 'done']);
export const STORAGE_KEY = 'weekcraft.tasks.v1';

const DAY = 86400000;

function firstMonday(year) {
  const fourth = new Date(0);
  fourth.setUTCFullYear(year, 0, 4);
  return fourth.getTime() - ((fourth.getUTCDay() + 6) % 7) * DAY;
}

export function weekStart(week) {
  const parts = typeof week === 'string' && /^(\d{4})-W(\d{2})$/.exec(week);
  if (!parts) return null;
  const year = Number(parts[1]);
  const number = Number(parts[2]);
  const monday = firstMonday(year) + (number - 1) * DAY * 7;
  if (!year || number < 1 || monday >= firstMonday(year + 1)) return null;
  return new Date(monday);
}

export function shiftWeek(week, distance) {
  const monday = weekStart(week);
  if (!monday) return week;
  monday.setUTCDate(monday.getUTCDate() + distance * 7);
  const thursday = new Date(monday.getTime() + 3 * DAY);
  const year = thursday.getUTCFullYear();
  if (year < 1 || year > 9999) return week;
  const number = 1 + (monday.getTime() - firstMonday(year)) / (7 * DAY);
  return String(year).padStart(4, '0') + '-W' + String(number).padStart(2, '0');
}

export class FieldError extends Error {
  constructor(field, message) {
    super(message);
    this.field = field;
  }
}

export function normalizeTask(draft) {
  const title = typeof draft.title === 'string' ? draft.title.trim() : '';
  if (!title) throw new FieldError('title', 'Enter a title for this task.');
  if ([...title].length > 120) throw new FieldError('title', 'Shorten the title to 120 characters or fewer.');
  if (typeof draft.assignee !== 'string' || !Object.hasOwn(ROSTER, draft.assignee)) {
    throw new FieldError('assignee', 'Choose a member of the team.');
  }
  const estimate = typeof draft.estimate === 'string' ? Number(draft.estimate) : draft.estimate;
  if (!Number.isFinite(estimate) || estimate <= 0 || estimate > 80) {
    throw new FieldError('estimate', 'Enter an estimate greater than 0 and at most 80 hours.');
  }
  if (!weekStart(draft.week)) throw new FieldError('week', 'Choose a valid ISO week, such as 2026-W50.');
  if (!STATUSES.includes(draft.status)) throw new FieldError('status', 'Choose Planned, Active or Done.');
  return { title, assignee: draft.assignee, week: draft.week, estimate, status: draft.status };
}

export function readTasks(storage) {
  const saved = storage.getItem(STORAGE_KEY);
  if (saved === null) return [];
  try {
    const rows = JSON.parse(saved);
    const ids = new Set();
    return rows.map(row => {
      if (typeof row.id !== 'string' || !row.id || ids.has(row.id)) throw new Error();
      ids.add(row.id);
      return { id: row.id, ...normalizeTask(row) };
    });
  } catch {
    throw new Error('The saved task list could not be read. Your stored data has been preserved.');
  }
}

function newId() {
  if (globalThis.crypto.randomUUID) return globalThis.crypto.randomUUID();
  return Array.from(globalThis.crypto.getRandomValues(new Uint8Array(16)), byte => byte.toString(16).padStart(2, '0')).join('');
}

function originalIndex(tasks, original) {
  const index = tasks.findIndex(task => task.id === original.id);
  if (index === -1) throw new Error('This task has already been deleted in another tab.');
  if (Object.keys(original).some(key => original[key] !== tasks[index][key])) {
    throw new Error('This task changed in another tab. Open it again to use the latest version.');
  }
  return index;
}

export function saveTask(storage, draft, original = null) {
  const fields = normalizeTask(draft);
  const tasks = readTasks(storage);
  const task = { id: original ? original.id : newId(), ...fields };
  if (original) tasks[originalIndex(tasks, original)] = task;
  else tasks.push(task);
  storage.setItem(STORAGE_KEY, JSON.stringify(tasks));
  return { tasks, task };
}

export function deleteTask(storage, original) {
  const tasks = readTasks(storage);
  tasks.splice(originalIndex(tasks, original), 1);
  storage.setItem(STORAGE_KEY, JSON.stringify(tasks));
  return tasks;
}

export function tasksInWeek(tasks, week) {
  return tasks.filter(task => task.week === week);
}

export function matchingTasks(weekTasks, { search = '', assignee = 'all', status = 'all' } = {}) {
  const query = search.trim().toLowerCase();
  return weekTasks.filter(task =>
    (assignee === 'all' || task.assignee === assignee) &&
    (status === 'all' || task.status === status) &&
    task.title.toLowerCase().includes(query)
  );
}

// Align the decimal places of the stored estimates, including exponent notation.
// Keep the sum as decimal text so it can also be used in a later exact sum.
function decimalSum(values) {
  const parts = values.map(value => {
    const [mantissa, exponent = '0'] = String(value).split('e');
    const [whole, fraction = ''] = mantissa.split('.');
    return { digits: BigInt(whole + fraction), power: Number(exponent) - fraction.length };
  });
  const power = parts.reduce((minimum, part) => Math.min(minimum, part.power), 0);
  const digits = parts.reduce((sum, part) => sum + part.digits * 10n ** BigInt(part.power - power), 0n);
  if (power === 0) return digits.toString();
  const sign = digits < 0n ? '-' : '';
  const magnitude = (digits < 0n ? -digits : digits).toString().padStart(1 - power, '0');
  const fraction = magnitude.slice(power).replace(/0+$/, '');
  return sign + magnitude.slice(0, power) + (fraction ? '.' + fraction : '');
}

export function sumHours(values) {
  return Number(decimalSum(values));
}

export function weeklyCapacity(weekTasks) {
  const people = Object.entries(ROSTER).map(([name, capacity]) => {
    const assigned = weekTasks.filter(task => task.assignee === name && task.status !== 'done');
    const loadText = decimalSum(assigned.map(task => task.estimate));
    const remainingText = decimalSum([capacity, '-' + loadText]);
    const overloaded = remainingText.startsWith('-');
    // Numeric hours support existing callers and the meter. Labels use the exact text.
    return {
      name, capacity, overloaded, loadText, remainingText,
      load: Number(loadText), remaining: Number(remainingText)
    };
  });
  const loadText = decimalSum(people.map(person => person.loadText));
  return {
    people, loadText,
    load: Number(loadText),
    capacity: sumHours(people.map(person => person.capacity))
  };
}

const COLUMNS = ['id', 'title', 'assignee', 'week', 'estimate', 'status'];

function csvField(value) {
  const field = String(value);
  return /[",\r\n]/.test(field) ? '"' + field.replaceAll('"', '""') + '"' : field;
}

export function exportWeek(tasks, week) {
  const rows = tasksInWeek(tasks, week).map(task => COLUMNS.map(key => csvField(task[key])).join(','));
  return [COLUMNS.join(','), ...rows].join('\r\n');
}
