export const DEFAULT_WEEK = '2026-W50';
export const ROSTER = Object.freeze({ Alex: 24, Mei: 20, Sam: 16 });
export const STATUSES = Object.freeze(['planned', 'active', 'done']);
export const TASK_KEY = 'weekcraft.tasks.v1';
export const VIEW_KEY = 'weekcraft.view-week.v1';

function utcDate(year, month, day) {
  const date = new Date(0);
  date.setUTCFullYear(year, month, day);
  return date;
}

const DAY = 86400000;

function firstMonday(year) {
  const fourth = utcDate(year, 0, 4);
  return fourth.getTime() - ((fourth.getUTCDay() + 6) % 7) * DAY;
}

export function weekStart(week) {
  const match = /^(\d{4})-W(\d{2})$/.exec(week);
  if (!match) return null;
  const year = Number(match[1]);
  const ordinal = Number(match[2]);
  const start = firstMonday(year) + (ordinal - 1) * 7 * DAY;
  if (!year || !ordinal || start >= firstMonday(year + 1)) return null;
  return new Date(start);
}

export function adjacentWeek(week, direction) {
  const monday = weekStart(week);
  if (!monday) return null;
  const target = monday.getTime() + direction * 7 * DAY;
  const year = new Date(target + 3 * DAY).getUTCFullYear();
  if (year < 1 || year > 9999) return null;
  const ordinal = (target - firstMonday(year)) / (7 * DAY) + 1;
  return String(year).padStart(4, '0') + '-W' + String(ordinal).padStart(2, '0');
}

export function titleLength(title) {
  return Array.from(title.trim()).length;
}

export function validateTask(draft) {
  const title = typeof draft.title === 'string' ? draft.title.trim() : '';
  if (!title) return { field: 'title', error: 'Enter a task title.' };
  if (titleLength(title) > 120) return { field: 'title', error: 'Shorten the title to 120 characters or fewer.' };
  if (!Object.hasOwn(ROSTER, draft.assignee)) return { field: 'assignee', error: 'Choose Alex, Mei, or Sam.' };
  if (!weekStart(draft.week)) return { field: 'week', error: 'Enter a valid ISO week, such as 2026-W50.' };
  const estimate = typeof draft.estimate === 'string' ? Number(draft.estimate) : draft.estimate;
  if (!Number.isFinite(estimate) || estimate <= 0 || estimate > 80) {
    return { field: 'estimate', error: 'Enter hours greater than 0 and up to 80.' };
  }
  if (!STATUSES.includes(draft.status)) return { field: 'status', error: 'Choose Planned, Active, or Done.' };
  return { task: { title, assignee: draft.assignee, week: draft.week, estimate, status: draft.status } };
}

function newId() {
  if (globalThis.crypto.randomUUID) return globalThis.crypto.randomUUID();
  const bytes = globalThis.crypto.getRandomValues(new Uint8Array(16));
  return Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');
}

export function saveTask(records, draft, id = null) {
  const result = validateTask(draft);
  if (result.error) throw new Error(result.error);
  const task = { id: id ?? newId(), ...result.task };
  if (id === null) return [...records, task];
  if (!records.some(record => record.id === id)) throw new Error('This task was deleted. Cancel the edit to start a new task.');
  return records.map(record => record.id === id ? task : record);
}

export function deleteTask(records, id) {
  return records.filter(task => task.id !== id);
}

export function readTasks(storage) {
  const raw = storage.getItem(TASK_KEY);
  if (raw === null) return [];
  const tasks = JSON.parse(raw);
  const seen = new Set();
  if (!Array.isArray(tasks) || tasks.some(task => {
    if (!task || typeof task.id !== 'string' || !task.id || seen.has(task.id)) return true;
    seen.add(task.id);
    return typeof task.estimate !== 'number' || Boolean(validateTask(task).error);
  })) throw new Error('The saved task collection is invalid.');
  return tasks;
}

// Read again at commit time so a filter, week switch, or stale tab never becomes the source of a write.
export function commitTasks(storage, change) {
  const next = change(readTasks(storage));
  storage.setItem(TASK_KEY, JSON.stringify(next));
  return next;
}

export function weeklyTasks(tasks, week) {
  return tasks.filter(task => task.week === week);
}

export function filterTasks(tasks, { search, assignee, status }) {
  const query = search.trim().toLowerCase();
  return tasks.filter(task => task.title.toLowerCase().includes(query)
    && (assignee === 'all' || assignee === task.assignee)
    && (status === 'all' || status === task.status));
}

// Add estimates as decimal hours. Rounding binary sums could turn an exactly full week into an overload.
function decimalParts(value) {
  const [mantissa, exponent = '0'] = String(value).split('e');
  const [whole, fraction = ''] = mantissa.split('.');
  return { units: BigInt(whole + fraction), places: fraction.length - Number(exponent) };
}

function hourString(units, places) {
  if (!places) return String(units);
  const digits = String(units).padStart(places + 1, '0');
  const fraction = digits.slice(-places).replace(/0+$/, '');
  return digits.slice(0, -places) + (fraction ? '.' + fraction : '');
}

export function capacityForWeek(weekTasks) {
  const estimates = weekTasks.filter(task => task.status !== 'done')
    .map(task => ({ name: task.assignee, ...decimalParts(task.estimate) }));
  const places = estimates.reduce((max, estimate) => Math.max(max, estimate.places), 0);
  const scale = 10n ** BigInt(places);
  const loads = { Alex: 0n, Mei: 0n, Sam: 0n };
  for (const { name, units, places: precision } of estimates) {
    loads[name] += units * 10n ** BigInt(places - precision);
  }
  let total = 0n;
  let capacity = 0;
  const people = Object.entries(ROSTER).map(([name, limit]) => {
    const load = loads[name];
    total += load;
    capacity += limit;
    const remaining = BigInt(limit) * scale - load;
    const balance = hourString(remaining < 0n ? -remaining : remaining, places);
    const state = remaining < 0n ? 'Overloaded by ' + balance + ' h'
      : remaining === 0n ? 'At capacity' : balance + ' h available';
    return { name, capacity: limit, load: hourString(load, places), overloaded: remaining < 0n, state };
  });
  return { people, load: hourString(total, places), capacity };
}

const CSV_COLUMNS = ['id', 'title', 'assignee', 'week', 'estimate', 'status'];

export function csvForWeek(weekTasks) {
  function escape(value) {
    const text = String(value);
    return /[",\r\n]/.test(text) ? '"' + text.replaceAll('"', '""') + '"' : text;
  }
  const rows = weekTasks.map(task => CSV_COLUMNS.map(column => escape(task[column])).join(','));
  return [CSV_COLUMNS.join(','), ...rows].join('\r\n') + '\r\n';
}
