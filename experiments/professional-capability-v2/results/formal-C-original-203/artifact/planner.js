export const DEFAULT_WEEK = '2026-W50';
export const ROSTER = Object.freeze({ Alex: 24, Mei: 20, Sam: 16 });
export const STATUSES = Object.freeze(['planned', 'active', 'done']);
export const STORAGE_KEY = 'weekcraft.tasks.v1';
const DAY = 86_400_000;

function firstMonday(year) {
  // January 4 always belongs to ISO week 1, even at a year boundary.
  const day = new Date(0);
  day.setUTCFullYear(year, 0, 4);
  return day.getTime() - ((day.getUTCDay() + 6) % 7) * DAY;
}

export function weekDates(week) {
  const match = /^(\d{4})-W(\d{2})$/.exec(week);
  if (!match) return null;
  const year = Number(match[1]);
  const number = Number(match[2]);
  const monday = firstMonday(year) + (number - 1) * 7 * DAY;
  if (!year || !number || monday >= firstMonday(year + 1)) return null;
  return { year, number, start: new Date(monday), end: new Date(monday + 6 * DAY) };
}

export function adjacentWeek(week, direction) {
  const monday = weekDates(week).start.getTime() + direction * 7 * DAY;
  const year = new Date(monday + 3 * DAY).getUTCFullYear();
  if (year < 1 || year > 9999) return null;
  const number = 1 + (monday - firstMonday(year)) / (7 * DAY);
  return String(year).padStart(4, '0') + '-W' + String(number).padStart(2, '0');
}

export class FieldError extends Error {
  constructor(field, message) {
    super(message);
    this.field = field;
  }
}

export function validateTask(input) {
  const title = typeof input.title === 'string' ? input.title.trim() : '';
  if (!title) throw new FieldError('title', 'Give this task a title.');
  if (Array.from(title).length > 120) {
    throw new FieldError('title', 'Shorten the task title to 120 characters or fewer.');
  }
  if (!Object.hasOwn(ROSTER, input.assignee)) {
    throw new FieldError('assignee', 'Choose Alex, Mei, or Sam.');
  }
  if (!weekDates(input.week)) {
    throw new FieldError('week', 'Choose a valid ISO week, such as 2026-W50.');
  }
  const estimate = Number(input.estimate);
  if (!['number', 'string'].includes(typeof input.estimate) ||
      !Number.isFinite(estimate) || estimate <= 0 || estimate > 80) {
    throw new FieldError('estimate', 'Enter an estimate greater than 0 and up to 80 hours.');
  }
  if (!STATUSES.includes(input.status)) {
    throw new FieldError('status', 'Choose a task status.');
  }
  return { title, assignee: input.assignee, week: input.week, estimate, status: input.status };
}

function newId() {
  if (globalThis.crypto.randomUUID) return crypto.randomUUID();
  // getRandomValues also works on local HTTP origins without randomUUID.
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('');
}

export class TaskStore {
  constructor(getStorage = () => window.localStorage) {
    this.getStorage = getStorage;
  }

  read() {
    let raw;
    try {
      raw = this.getStorage().getItem(STORAGE_KEY);
    } catch {
      throw new Error('Weekcraft could not access device storage. Allow local storage and try again.');
    }
    if (raw === null) return [];
    try {
      const ids = new Set();
      const tasks = JSON.parse(raw);
      return tasks.map(task => {
        if (typeof task.id !== 'string' || !task.id || ids.has(task.id)) throw new Error();
        ids.add(task.id);
        return { id: task.id, ...validateTask(task) };
      });
    } catch {
      throw new Error('Weekcraft could not read the saved task collection. Your stored data has been preserved.');
    }
  }

  write(tasks) {
    try {
      this.getStorage().setItem(STORAGE_KEY, JSON.stringify(tasks));
    } catch {
      throw new Error('Could not save to this device. Check available storage and try again.');
    }
    return tasks;
  }

  save(draft, id = null) {
    const fields = validateTask(draft);
    const tasks = this.read();
    if (id === null) {
      const task = { id: newId(), ...fields };
      return { task, tasks: this.write([...tasks, task]) };
    }
    const index = tasks.findIndex(task => task.id === id);
    if (index < 0) throw new Error('This task was deleted. Cancel the edit to start a new task.');
    const task = { id, ...fields };
    tasks[index] = task;
    return { task, tasks: this.write(tasks) };
  }

  remove(id) {
    return this.write(this.read().filter(task => task.id !== id));
  }
}

export function withinWeek(tasks, week) {
  return tasks.filter(task => task.week === week);
}

export function filterTasks(tasks, { search = '', assignee = 'all', status = 'all' } = {}) {
  const query = search.trim().toLowerCase();
  return tasks.filter(task =>
    task.title.toLowerCase().includes(query) &&
    (assignee === 'all' || task.assignee === assignee) &&
    (status === 'all' || task.status === status));
}

function decimalParts(value) {
  const [mantissa, exponent = 0] = String(value).split('e');
  const places = (mantissa.split('.')[1]?.length ?? 0) - Number(exponent);
  return { units: BigInt(mantissa.replace('.', '')), places };
}

// Keep the usual numeric result when it round-trips. A longer sum needs
// its decimal string so the visible load and data-load retain every digit.
function fromUnits(units, places) {
  const number = Number(units + 'e-' + places);
  const rounded = decimalParts(number);
  if (rounded.places <= places && rounded.units * 10n ** BigInt(places - rounded.places) === units) {
    return number;
  }
  if (!places) return String(units);
  const digits = String(units < 0n ? -units : units).padStart(places + 1, '0');
  const fraction = digits.slice(-places).replace(/0+$/, '');
  return (units < 0n ? '-' : '') + digits.slice(0, -places) + (fraction ? '.' + fraction : '');
}

export function capacityForWeek(weekTasks) {
  const booked = weekTasks.filter(task => task.status !== 'done')
    .map(task => ({ name: task.assignee, ...decimalParts(task.estimate) }));
  const places = booked.reduce((max, amount) => Math.max(max, amount.places), 0);
  const unitsPerHour = 10n ** BigInt(places);
  const loads = Object.fromEntries(Object.keys(ROSTER).map(name => [name, 0n]));
  for (const amount of booked) {
    loads[amount.name] += amount.units * 10n ** BigInt(places - amount.places);
  }
  const people = Object.entries(ROSTER).map(([name, capacity]) => {
    const remaining = BigInt(capacity) * unitsPerHour - loads[name];
    return {
      name, capacity, load: fromUnits(loads[name], places),
      remaining: fromUnits(remaining, places), overloaded: remaining < 0n,
    };
  });
  const teamUnits = Object.values(loads).reduce((sum, units) => sum + units, 0n);
  const capacity = people.reduce((total, person) => total + person.capacity, 0);
  return { people, load: fromUnits(teamUnits, places), capacity };
}

const COLUMNS = ['id', 'title', 'assignee', 'week', 'estimate', 'status'];

function csvField(value) {
  const text = String(value);
  return /[",\r\n]/.test(text) ? '"' + text.replaceAll('"', '""') + '"' : text;
}

export function exportWeek(tasks, week) {
  const rows = withinWeek(tasks, week).map(task => COLUMNS.map(key => csvField(task[key])).join(','));
  return { filename: 'weekcraft-' + week + '.csv', content: [COLUMNS.join(','), ...rows].join('\r\n') };
}
