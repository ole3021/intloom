export const DEFAULT_WEEK = '2026-W50';
export const ROSTER = Object.freeze({ Alex: 24, Mei: 20, Sam: 16 });
export const STATUSES = Object.freeze(['planned', 'active', 'done']);

const DAY = 86400000;

export function weekStart(week) {
  if (typeof week !== 'string') return null;
  const match = /^(\d{4})-W(0[1-9]|[1-4]\d|5[0-3])$/.exec(week);
  if (!match || Number(match[1]) === 0) return null;
  const year = Number(match[1]);
  const jan4 = new Date(0);
  jan4.setUTCFullYear(year, 0, 4);
  const offset = (Number(match[2]) - 1) * 7 - (jan4.getUTCDay() + 6) % 7;
  const monday = new Date(jan4.getTime() + offset * DAY);
  // The Thursday of an ISO week always belongs to its week-year.
  return new Date(monday.getTime() + 3 * DAY).getUTCFullYear() === year ? monday : null;
}

export function shiftWeek(week, offset) {
  const start = weekStart(week);
  if (!start) return null;
  const monday = start.getTime() + offset * 7 * DAY;
  const year = new Date(monday + 3 * DAY).getUTCFullYear();
  if (year < 1 || year > 9999) return null;
  const prefix = String(year).padStart(4, '0') + '-W';
  const first = weekStart(prefix + '01');
  const number = 1 + Math.round((monday - first.getTime()) / (7 * DAY));
  return prefix + String(number).padStart(2, '0');
}

const dateFormat = new Intl.DateTimeFormat('en-US', {
  month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC',
});

export function weekDates(week) {
  const start = weekStart(week);
  return dateFormat.formatRange(start, new Date(start.getTime() + 6 * DAY));
}

export class FieldError extends Error {
  constructor(field, message) {
    super(message);
    this.field = field;
  }
}

export function validateTask(draft) {
  const title = typeof draft.title === 'string' ? draft.title.trim() : '';
  if (!title) throw new FieldError('title', 'Give the task a title.');
  if ([...title].length > 120) throw new FieldError('title', 'Shorten the title to 120 characters or fewer.');
  if (typeof draft.assignee !== 'string' || !Object.hasOwn(ROSTER, draft.assignee)) {
    throw new FieldError('assignee', 'Choose a team member.');
  }
  if (!weekStart(draft.week)) throw new FieldError('week', 'Choose a valid task week.');
  const estimate = typeof draft.estimate === 'number' || typeof draft.estimate === 'string'
    ? Number(draft.estimate) : NaN;
  if (!Number.isFinite(estimate) || estimate <= 0 || estimate > 80) {
    throw new FieldError('estimate', 'Enter an estimate greater than 0 and up to 80 hours.');
  }
  if (!STATUSES.includes(draft.status)) throw new FieldError('status', 'Choose a task status.');
  return { title, assignee: draft.assignee, week: draft.week, estimate, status: draft.status };
}

export function tasksInWeek(tasks, week) {
  return tasks.filter(task => task.week === week);
}

export function filterTasks(weekly, { search = '', assignee = 'all', status = 'all' } = {}) {
  const query = search.trim().toLowerCase();
  return weekly.filter(task =>
    task.title.toLowerCase().includes(query)
    && (assignee === 'all' || task.assignee === assignee)
    && (status === 'all' || task.status === status));
}

// Sum decimal hours as scaled integers. Equality with a person's limit must
// stay exact even across many small fractional assignments.
function sumHours(values) {
  let total = 0n;
  let precision = 0;
  for (const value of values) {
    const [mantissa, exponent = '0'] = String(value).split('e');
    const decimals = (mantissa.split('.')[1]?.length ?? 0) - Number(exponent);
    if (decimals > precision) {
      total *= 10n ** BigInt(decimals - precision);
      precision = decimals;
    }
    total += BigInt(mantissa.replace('.', '')) * 10n ** BigInt(precision - decimals);
  }
  if (precision === 0 || total === 0n) return String(total);
  const digits = (total < 0n ? -total : total).toString().padStart(precision + 1, '0');
  const fraction = digits.slice(-precision).replace(/0+$/, '');
  return (total < 0n ? '-' : '') + digits.slice(0, -precision) + (fraction ? '.' + fraction : '');
}

export function summarizeCapacity(weekly) {
  const open = weekly.filter(task => task.status !== 'done');
  const people = Object.entries(ROSTER).map(([name, capacity]) => {
    const load = sumHours(open.filter(task => task.assignee === name).map(task => task.estimate));
    const balance = sumHours([capacity, '-' + load]);
    return { name, capacity, load, balance, overloaded: balance.startsWith('-') };
  });
  const capacity = people.reduce((total, person) => total + person.capacity, 0);
  return { people, team: { capacity, load: sumHours(people.map(person => person.load)) } };
}

const csvFields = ['id', 'title', 'assignee', 'week', 'estimate', 'status'];

function csvCell(value) {
  const str = String(value);
  return /[",\r\n]/.test(str) ? '"' + str.replaceAll('"', '""') + '"' : str;
}

export function exportWeek(tasks, week) {
  const records = tasksInWeek(tasks, week).map(task => csvFields.map(key => csvCell(task[key])).join(','));
  return {
    filename: 'weekcraft-' + week + '.csv',
    contents: [csvFields.join(','), ...records].join('\r\n'),
  };
}
