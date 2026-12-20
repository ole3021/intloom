export const roster = Object.freeze({ Alex: 24, Mei: 20, Sam: 16 });
export const statuses = Object.freeze(['planned', 'active', 'done']);
export const storageKey = 'field-notes.weekly-planner.v1';
export const csvFields = Object.freeze(['id', 'title', 'assignee', 'week', 'estimate', 'status']);

export function newPlan() {
  return { selectedWeek: '2026-W50', tasks: [] };
}

const weekMs = 7 * 24 * 60 * 60 * 1000;

function firstMonday(year) {
  // The week containing 4 January is always ISO week 1.
  const date = new Date(0);
  date.setUTCFullYear(year, 0, 4);
  date.setUTCDate(4 - (date.getUTCDay() + 6) % 7);
  return date.getTime();
}

export function weekStart(week) {
  const match = /^(\d{4,})-W(\d{2})$/.exec(week);
  if (!match) return null;
  const year = Number(match[1]);
  const number = Number(match[2]);
  const start = firstMonday(year) + (number - 1) * weekMs;
  if (year < 1 || number < 1 || !(start < firstMonday(year + 1))) return null;
  return new Date(start);
}

export function offsetWeek(week, offset) {
  const monday = weekStart(week);
  if (!monday) throw new Error('Choose a valid planning week.');
  const start = monday.getTime() + offset * weekMs;
  // Thursday determines which ISO year owns the week.
  const year = new Date(start + 3 * 86400000).getUTCFullYear();
  const number = 1 + (start - firstMonday(year)) / weekMs;
  const result = String(year).padStart(4, '0') + '-W' + String(number).padStart(2, '0');
  if (!weekStart(result)) throw new Error('That week is outside the calendar range.');
  return result;
}

export function selectWeek(plan, week) {
  if (!weekStart(week)) throw new Error('Choose a valid planning week.');
  return { ...plan, selectedWeek: week };
}

export function weekTasks(plan) {
  return plan.tasks.filter(task => task.week === plan.selectedWeek);
}

export function filterTasks(tasks, { search = '', assignee = 'all', status = 'all' } = {}) {
  const needle = search.trim().toLowerCase();
  return tasks.filter(task => task.title.toLowerCase().includes(needle)
    && (assignee === 'all' || task.assignee === assignee)
    && (status === 'all' || task.status === status));
}

export class AssignmentError extends Error {
  constructor(fields) {
    super(Object.values(fields).join(' '));
    this.fields = fields;
  }
}

function assignmentFields(draft) {
  const title = typeof draft.title === 'string' ? draft.title.trim() : '';
  const { assignee, week, status } = draft;
  const estimate = ['number', 'string'].includes(typeof draft.estimate) ? Number(draft.estimate) : NaN;
  const errors = {};
  if (!title) errors.title = 'Enter an assignment title.';
  else if (Array.from(title).length > 120) errors.title = 'Keep the title to 120 characters or fewer.';
  if (!Object.hasOwn(roster, assignee)) errors.assignee = 'Choose a member of the studio.';
  if (!weekStart(week)) errors.week = 'Choose a valid ISO week.';
  if (!Number.isFinite(estimate) || estimate <= 0 || estimate > 80) {
    errors.estimate = 'Enter more than 0 and up to 80 hours.';
  }
  if (!statuses.includes(status)) errors.status = 'Choose Planned, Active or Done.';
  if (Object.keys(errors).length) throw new AssignmentError(errors);
  return { title, assignee, week, estimate, status };
}

function freshId(used) {
  let id;
  do {
    // getRandomValues is also available on ordinary HTTP static servers.
    id = Array.from(crypto.getRandomValues(new Uint8Array(16)), byte =>
      byte.toString(16).padStart(2, '0')).join('');
  } while (used.has(id));
  used.add(id);
  return id;
}

export function saveAssignment(plan, draft, id = null) {
  const fields = assignmentFields(draft);
  if (id === null) {
    const added = { id: freshId(new Set(plan.tasks.map(task => task.id))), ...fields };
    return { ...plan, tasks: [...plan.tasks, added] };
  }
  if (!plan.tasks.some(task => task.id === id)) throw new Error('This assignment has been deleted.');
  return { ...plan, tasks: plan.tasks.map(task => task.id === id ? { id, ...fields } : task) };
}

export function deleteAssignment(plan, id) {
  return { ...plan, tasks: plan.tasks.filter(task => task.id !== id) };
}

export function duplicateWeek(plan) {
  const target = offsetWeek(plan.selectedWeek, 1);
  const used = new Set(plan.tasks.map(task => task.id));
  const copies = weekTasks(plan).map(task => ({
    ...task, id: freshId(used), week: target, status: 'planned',
  }));
  return { ...plan, selectedWeek: target, tasks: [...plan.tasks, ...copies] };
}

// Keep sums as decimal text so the next calculation can use every digit.
function sumHours(values) {
  const decimals = values.map(value => {
    const [mantissa, exponent = '0'] = String(value).toLowerCase().split('e');
    const [whole, fraction = ''] = mantissa.split('.');
    return { digits: BigInt(whole + fraction), scale: fraction.length - Number(exponent) };
  });
  const scale = decimals.reduce((max, value) => Math.max(max, value.scale), 0);
  const total = decimals.reduce((sum, value) =>
    sum + value.digits * 10n ** BigInt(scale - value.scale), 0n);
  if (scale === 0) return String(total);
  const digits = String(total < 0n ? -total : total).padStart(scale + 1, '0');
  const fraction = digits.slice(-scale).replace(/0+$/, '');
  const magnitude = digits.slice(0, -scale) + (fraction ? '.' + fraction : '');
  return total < 0n ? '-' + magnitude : magnitude;
}

function budget(loadText, capacity) {
  const remainingText = sumHours([capacity, '-' + loadText]);
  return {
    loadText, remainingText, capacity, overloaded: remainingText.startsWith('-'),
    // Numeric approximations are sufficient for drawing the meter.
    load: Number(loadText), remaining: Number(remainingText),
  };
}

export function weekCapacity(tasks) {
  const people = {};
  for (const [name, capacity] of Object.entries(roster)) {
    const open = tasks.filter(task => task.assignee === name && task.status !== 'done');
    people[name] = budget(sumHours(open.map(task => task.estimate)), capacity);
  }
  const team = budget(sumHours(Object.values(people).map(person => person.loadText)), 60);
  return { people, team };
}

export function availableHours({ remaining, remainingText = String(remaining) }) {
  if (remainingText.startsWith('-')) return remainingText.slice(1) + ' h over capacity';
  if (remainingText === '0') return 'At capacity';
  return remainingText + ' h available';
}

export function exportWeek(plan) {
  function escapeField(value) {
    const text = String(value);
    return /[",\r\n]/.test(text) ? '"' + text.replaceAll('"', '""') + '"' : text;
  }
  const rows = weekTasks(plan).map(task => csvFields.map(field => escapeField(task[field])).join(','));
  return {
    filename: 'field-notes-' + plan.selectedWeek + '.csv',
    contents: [csvFields.join(','), ...rows].join('\r\n') + '\r\n',
  };
}

export function readPlan(storage) {
  const saved = storage.getItem(storageKey);
  if (saved === null) return newPlan();
  const plan = JSON.parse(saved);
  if (!weekStart(plan?.selectedWeek) || !Array.isArray(plan.tasks)) {
    throw new Error('The saved planner could not be read.');
  }
  const ids = new Set();
  for (const task of plan.tasks) {
    if (typeof task.id !== 'string' || !task.id || ids.has(task.id)) {
      throw new Error('The saved assignments have invalid identifiers.');
    }
    ids.add(task.id);
  }
  return {
    selectedWeek: plan.selectedWeek,
    tasks: plan.tasks.map(task => ({ id: task.id, ...assignmentFields(task) })),
  };
}

export function writePlan(storage, plan) {
  storage.setItem(storageKey, JSON.stringify(plan));
}
