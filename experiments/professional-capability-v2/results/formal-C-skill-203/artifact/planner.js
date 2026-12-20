export const DEFAULT_WEEK = '2026-W50';
export const ROSTER = Object.freeze({ Alex: 24, Mei: 20, Sam: 16 });
export const STATUSES = ['planned', 'active', 'done'];
export const STORAGE_KEY = 'weekcraft.tasks.v1';

const DAY = 86_400_000;

function firstMonday(year) {
  // January 4 always falls in ISO week 1.
  const date = new Date(0);
  date.setUTCFullYear(year, 0, 4);
  return date.getTime() - ((date.getUTCDay() + 6) % 7) * DAY;
}

export function weekStart(week) {
  const match = /^(\d{4})-W(\d{2})$/.exec(week);
  if (!match) return null;
  const year = Number(match[1]);
  const number = Number(match[2]);
  const monday = firstMonday(year) + (number - 1) * 7 * DAY;
  if (year === 0 || number < 1 || monday >= firstMonday(year + 1)) return null;
  return new Date(monday);
}

export function shiftWeek(week, direction) {
  const monday = weekStart(week).getTime() + direction * 7 * DAY;
  const year = new Date(monday + 3 * DAY).getUTCFullYear();
  if (year < 1 || year > 9999) return week;
  const number = 1 + (monday - firstMonday(year)) / (7 * DAY);
  return String(year).padStart(4, '0') + '-W' + String(number).padStart(2, '0');
}

export function weekDates(week) {
  const start = weekStart(week);
  const end = new Date(start.getTime() + 6 * DAY);
  return new Intl.DateTimeFormat('en-US', {
    month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC',
  }).formatRange(start, end);
}

export function validateTask(draft) {
  const errors = {};
  const title = typeof draft.title === 'string' ? draft.title.trim() : '';
  const estimate = typeof draft.estimate === 'number' || typeof draft.estimate === 'string'
    ? Number(draft.estimate) : NaN;
  if (!title) errors.title = 'Enter a task title.';
  else if ([...title].length > 120) errors.title = 'Shorten the task title to 120 characters or fewer.';
  if (!Object.hasOwn(ROSTER, draft.assignee)) errors.assignee = 'Choose a team member.';
  if (!Number.isFinite(estimate) || estimate <= 0 || estimate > 80) {
    errors.estimate = 'Enter an estimate greater than 0 and up to 80 hours.';
  }
  if (!weekStart(draft.week)) errors.week = 'Choose a valid planning week.';
  if (!STATUSES.includes(draft.status)) errors.status = 'Choose a task status.';
  return {
    errors,
    task: { title, assignee: draft.assignee, week: draft.week, estimate, status: draft.status },
  };
}

function newId() {
  if (crypto.randomUUID) return crypto.randomUUID();
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), byte => byte.toString(16).padStart(2, '0')).join('');
}

// Read the full collection for each mutation, including changes from other tabs.
export function taskStore(storage) {
  function read() {
    const raw = storage.getItem(STORAGE_KEY);
    if (raw === null) return [];
    const records = JSON.parse(raw);
    if (!Array.isArray(records)) throw new Error('Invalid task collection.');
    const ids = new Set();
    return records.map(record => {
      const { errors, task } = validateTask(record);
      if (Object.keys(errors).length || typeof record.id !== 'string' || !record.id || ids.has(record.id)) {
        throw new Error('Invalid saved task.');
      }
      ids.add(record.id);
      return { id: record.id, ...task };
    });
  }

  function save(draft, editId = null) {
    const { task, errors } = validateTask(draft);
    if (Object.keys(errors).length) throw new Error(Object.values(errors).join(' '));
    const records = read();
    const index = editId === null ? records.length : records.findIndex(task => task.id === editId);
    if (index === -1) throw new Error('This task was deleted. Cancel this edit to start a new task.');
    const saved = { id: editId ?? newId(), ...task };
    records[index] = saved;
    storage.setItem(STORAGE_KEY, JSON.stringify(records));
    return { records, saved };
  }

  function remove(id) {
    const records = read().filter(task => task.id !== id);
    storage.setItem(STORAGE_KEY, JSON.stringify(records));
    return records;
  }
  return { read, save, remove };
}

export function tasksInWeek(records, week) {
  return records.filter(task => task.week === week);
}

export function filterTasks(weekTasks, { search = '', assignee = 'all', status = 'all' } = {}) {
  const needle = search.trim().toLowerCase();
  return weekTasks.filter(task =>
    task.title.toLowerCase().includes(needle) &&
    (assignee === 'all' || assignee === task.assignee) &&
    (status === 'all' || status === task.status)
  );
}

// Sum in decimal subdivisions of an hour. Even repeated 0.1 h entries
// should produce an exact balance at the capacity threshold.
function decimalParts(hours) {
  const [mantissa, exponent = '0'] = String(hours).split('e');
  const [whole, fraction = ''] = mantissa.split('.');
  return { digits: BigInt(whole + fraction), places: fraction.length - Number(exponent) };
}

function decimalText(units, places) {
  if (!places) return String(units);
  const digits = String(units).padStart(places + 1, '0');
  const fraction = digits.slice(-places).replace(/0+$/, '');
  return digits.slice(0, -places) + (fraction ? '.' + fraction : '');
}

export function capacityFor(weekTasks) {
  const scheduled = weekTasks.filter(task => task.status !== 'done')
    .map(task => ({ assignee: task.assignee, ...decimalParts(task.estimate) }));
  const places = scheduled.reduce((max, value) => Math.max(max, value.places), 0);
  const scale = 10n ** BigInt(places);
  const totals = { Alex: 0n, Mei: 0n, Sam: 0n };
  for (const { assignee, digits, places: taskPlaces } of scheduled) {
    totals[assignee] += digits * 10n ** BigInt(places - taskPlaces);
  }

  const people = Object.entries(ROSTER).map(([name, capacity]) => {
    const remaining = BigInt(capacity) * scale - totals[name];
    const overloaded = remaining < 0n;
    const balance = decimalText(overloaded ? -remaining : remaining, places);
    let state = balance + ' h available';
    if (overloaded) state = balance + ' h over capacity';
    else if (remaining === 0n) state = 'At capacity';
    return { name, capacity, load: decimalText(totals[name], places), overloaded, state };
  });
  const total = Object.values(totals).reduce((sum, units) => sum + units, 0n);
  return { people, load: decimalText(total, places), capacity: people.reduce((sum, p) => sum + p.capacity, 0) };
}

const COLUMNS = ['id', 'title', 'assignee', 'week', 'estimate', 'status'];

export function weekCsv(records, week) {
  function field(value) {
    const text = String(value);
    return /[",\r\n]/.test(text) ? '"' + text.replaceAll('"', '""') + '"' : text;
  }
  const rows = tasksInWeek(records, week).map(task => COLUMNS.map(key => field(task[key])).join(','));
  return [COLUMNS.join(','), ...rows].join('\r\n') + '\r\n';
}
