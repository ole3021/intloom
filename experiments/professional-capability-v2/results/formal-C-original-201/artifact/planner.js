export const ROSTER = Object.freeze({ Alex: 24, Mei: 20, Sam: 16 });
export const STATUSES = Object.freeze(['planned', 'active', 'done']);
export const DEFAULT_WEEK = '2026-W50';
export const TASK_KEY = 'weekcraft.tasks.v1';
export const VIEW_KEY = 'weekcraft.view-week.v1';

const DAY = 86_400_000;
const WEEK = 7 * DAY;

function firstMonday(year) {
  const january4 = new Date(0);
  january4.setUTCFullYear(year, 0, 4);
  return january4.getTime() - ((january4.getUTCDay() + 6) % 7) * DAY;
}

export function weekStart(week) {
  if (typeof week !== 'string' || !/^\d{4}-W\d{2}$/.test(week)) return null;
  const year = Number(week.slice(0, 4));
  const index = Number(week.slice(6)) - 1;
  const start = firstMonday(year) + index * WEEK;
  return year && index >= 0 && start < firstMonday(year + 1) ? new Date(start) : null;
}

export function shiftWeek(week, by) {
  const start = weekStart(week);
  if (!start) return week;
  const monday = start.getTime() + by * WEEK;
  const year = new Date(monday + 3 * DAY).getUTCFullYear();
  if (year < 1 || year > 9999) return week;
  const number = 1 + (monday - firstMonday(year)) / WEEK;
  return String(year).padStart(4, '0') + '-W' + String(number).padStart(2, '0');
}

export function dateRange(week) {
  const monday = weekStart(week);
  const sunday = new Date(monday.getTime() + 6 * DAY);
  return new Intl.DateTimeFormat('en-US', {
    month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC'
  }).formatRange(monday, sunday);
}

export function validateTask(draft) {
  const title = typeof draft.title === 'string' ? draft.title.trim() : '';
  const rawEstimate = draft.estimate;
  const estimate = typeof rawEstimate === 'string' || typeof rawEstimate === 'number'
    ? Number(rawEstimate) : NaN;
  const { assignee, status, week } = draft;
  const errors = {};
  if (!title) errors.title = 'Enter a task title.';
  else if ([...title].length > 120) errors.title = 'Use 120 characters or fewer for the title.';
  if (typeof assignee !== 'string' || !Object.hasOwn(ROSTER, assignee)) {
    errors.assignee = 'Select a team member.';
  }
  if (!STATUSES.includes(status)) errors.status = 'Select a task status.';
  if (!weekStart(week)) errors.week = 'Choose a valid week, such as 2026-W50.';
  if (!Number.isFinite(estimate) || estimate <= 0 || estimate > 80) {
    errors.estimate = 'Enter more than 0 and up to 80 hours.';
  }
  return { errors, value: { title, assignee, week, estimate, status } };
}

function newId() {
  if (globalThis.crypto.randomUUID) return globalThis.crypto.randomUUID();
  return Array.from(globalThis.crypto.getRandomValues(new Uint8Array(16)),
    byte => byte.toString(16).padStart(2, '0')).join('');
}

export function taskStore(storage) {
  function read() {
    const raw = storage.getItem(TASK_KEY);
    if (raw === null) return [];
    try {
      const tasks = JSON.parse(raw);
      if (!Array.isArray(tasks)) throw new Error();
      const ids = new Set();
      for (const task of tasks) {
        if (!task || typeof task.id !== 'string' || !task.id || ids.has(task.id)
          || typeof task.estimate !== 'number' || Object.keys(validateTask(task).errors).length) {
          throw new Error();
        }
        ids.add(task.id);
      }
      return tasks;
    } catch {
      throw new Error('The saved task list could not be read. Your stored data is preserved.');
    }
  }

  function write(tasks) {
    storage.setItem(TASK_KEY, JSON.stringify(tasks));
    return tasks;
  }

  function indexOfTask(tasks, id) {
    const index = tasks.findIndex(task => task.id === id);
    if (index < 0) throw new Error('This task has been removed from the workspace.');
    return index;
  }

  return {
    read,
    save(draft, id = null) {
      const { errors, value } = validateTask(draft);
      if (Object.keys(errors).length) throw new Error(Object.values(errors)[0]);
      const tasks = read();
      if (id === null) {
        id = newId();
        tasks.push({ id, ...value });
      } else {
        tasks[indexOfTask(tasks, id)] = { id, ...value };
      }
      return { tasks: write(tasks), id };
    },
    remove(id) {
      const tasks = read();
      tasks.splice(indexOfTask(tasks, id), 1);
      return write(tasks);
    }
  };
}

export function forWeek(tasks, week) {
  return tasks.filter(task => task.week === week);
}

export function matchingTasks(tasks, { search = '', assignee = 'all', status = 'all' } = {}) {
  const query = search.trim().toLowerCase();
  return tasks.filter(task => task.title.toLowerCase().includes(query)
    && (assignee === 'all' || task.assignee === assignee)
    && (status === 'all' || task.status === status));
}

function decimalParts(value) {
  const [mantissa, exponent = '0'] = String(value).split('e');
  const [whole, fraction = ''] = mantissa.split('.');
  return { digits: BigInt(whole + fraction), scale: fraction.length - Number(exponent) };
}

function hoursText(units, scale) {
  if (units < 0n) return '-' + hoursText(-units, scale);
  if (units === 0n) return '0';
  const digits = String(units);
  const point = digits.length - scale;
  const significant = digits.replace(/0+$/, '');
  if (point <= -6) {
    const fraction = significant.slice(1);
    return significant[0] + (fraction ? '.' + fraction : '') + 'e' + (point - 1);
  }
  if (point <= 0) return '0.' + '0'.repeat(-point) + significant;
  if (point >= significant.length) return significant.padEnd(point, '0');
  return significant.slice(0, point) + '.' + significant.slice(point);
}

export function capacityFor(tasks) {
  // Use a common decimal unit for every stored estimate in this week. Both
  // individual and team balances are measured before converting to Number.
  const estimates = tasks.filter(task => task.status !== 'done')
    .map(task => ({ name: task.assignee, ...decimalParts(task.estimate) }));
  const scale = estimates.reduce((max, part) => Math.max(max, part.scale), 0);
  const unitsPerHour = 10n ** BigInt(scale);
  const loads = new Map(Object.keys(ROSTER).map(name => [name, 0n]));
  for (const { name, digits, scale: estimateScale } of estimates) {
    const units = digits * 10n ** BigInt(scale - estimateScale);
    loads.set(name, loads.get(name) + units);
  }

  function summarize(units, capacity) {
    const balance = BigInt(capacity) * unitsPerHour - units;
    const loadText = hoursText(units, scale);
    const freeText = hoursText(balance, scale);
    return { capacity, load: Number(loadText), free: Number(freeText), overloaded: balance < 0n, loadText, freeText };
  }

  const people = Object.entries(ROSTER).map(([name, capacity]) => ({
    name, ...summarize(loads.get(name), capacity)
  }));
  const teamUnits = [...loads.values()].reduce((sum, units) => sum + units, 0n);
  const teamCapacity = people.reduce((sum, person) => sum + person.capacity, 0);
  return { people, ...summarize(teamUnits, teamCapacity) };
}

const COLUMNS = ['id', 'title', 'assignee', 'week', 'estimate', 'status'];

function csvField(value) {
  const field = String(value);
  return /[",\r\n]/.test(field) ? '"' + field.replaceAll('"', '""') + '"' : field;
}

export function csvForWeek(tasks, week) {
  const rows = forWeek(tasks, week).map(task => COLUMNS.map(key => csvField(task[key])).join(','));
  return [COLUMNS.join(','), ...rows].join('\r\n');
}
