import { invalid, LedgerError } from './errors.mjs';

const statuses = ['open', 'in_progress', 'done'];
const priorities = ['low', 'normal', 'high'];
const maxTitleLength = 120;

export function isObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function formatId(number) {
  return 'I' + String(number).padStart(4, '0');
}

function idNumber(id) {
  if (typeof id === 'string' && /^I[0-9]{4,}$/.test(id)) {
    const number = Number(id.slice(1));
    if (Number.isSafeInteger(number) && number > 0 && id === formatId(number)) return number;
  }
  invalid('Expected an issue ID such as I0001.');
}

function validateEnum(value, name, choices) {
  if (!choices.includes(value)) invalid(`${name} must be one of ${choices.join(', ')}.`);
}

function coreIssue({ id, title, status, priority, dependsOn }) {
  if (typeof title !== 'string') invalid('title must be a string.');
  title = title.trim();
  if (!title || [...title].length > maxTitleLength) invalid(`title must contain 1 to ${maxTitleLength} characters after trimming.`);
  validateEnum(status, 'status', statuses);
  validateEnum(priority, 'priority', priorities);
  if (!Array.isArray(dependsOn)) invalid('dependsOn must be an array.');
  for (const dep of dependsOn) idNumber(dep);
  if (new Set(dependsOn).size !== dependsOn.length) invalid('dependsOn must contain unique IDs.');
  return { id, title, status, priority, dependsOn };
}

function indexIssues(issues) {
  return new Map(issues.map(issue => [issue.id, issue]));
}

function isBlocked(issue, byId) {
  return issue.dependsOn.some(id => byId.get(id).status !== 'done');
}

function validateGraph(issues) {
  const byId = indexIssues(issues);
  const referenceCounts = new Map();
  for (const issue of issues) {
    for (const id of issue.dependsOn) {
      if (!byId.has(id)) throw new LedgerError('NOT_FOUND', `Issue ${id} does not exist.`);
      referenceCounts.set(id, (referenceCounts.get(id) ?? 0) + 1);
    }
  }

  // Remove unreferenced issues and their outgoing edges. A cycle can never enter the queue.
  const queue = issues.filter(issue => !referenceCounts.has(issue.id));
  for (let i = 0; i < queue.length; i++) {
    for (const id of queue[i].dependsOn) {
      const remaining = referenceCounts.get(id) - 1;
      referenceCounts.set(id, remaining);
      if (remaining === 0) queue.push(byId.get(id));
    }
  }
  if (queue.length !== issues.length) throw new LedgerError('DEPENDENCY_CYCLE', 'Dependencies contain a cycle.');

  for (const issue of issues) {
    if (issue.status === 'done' && isBlocked(issue, byId)) {
      throw new LedgerError('BLOCKED', `Done issue ${issue.id} has an unfinished dependency.`);
    }
  }
}

export function validateSnapshot(data) {
  if (!isObject(data) || data.version !== 1 || !Array.isArray(data.issues)) {
    invalid('Expected a version 1 store with an issues array.');
  }
  if (!Number.isSafeInteger(data.nextId) || data.nextId < 1) invalid('nextId must be a positive integer.');
  const ids = new Set();
  const issues = data.issues.map(raw => {
    if (!isObject(raw)) invalid('Each issue must be an object.');
    if (idNumber(raw.id) >= data.nextId || ids.has(raw.id)) invalid('Issue IDs conflict with each other or nextId.');
    ids.add(raw.id);
    const issue = coreIssue(raw);
    if (raw.title !== issue.title) invalid('Stored titles must be trimmed.');
    return issue;
  });
  validateGraph(issues);
  return { version: 1, nextId: data.nextId, issues };
}

export function importSnapshot(state, data) {
  const snapshot = validateSnapshot(data);
  Object.assign(state, snapshot);
  return { imported: snapshot.issues.length };
}

export function addIssue(state, request) {
  if (state.nextId === Number.MAX_SAFE_INTEGER) invalid('Issue ID range exhausted.');
  const issue = coreIssue({
    status: 'open', priority: 'normal', dependsOn: [],
    ...request, id: formatId(state.nextId)
  });
  state.issues.push(issue);
  validateGraph(state.issues);
  state.nextId += 1;
  return issue;
}

function targetIndex(state, id) {
  idNumber(id);
  const index = state.issues.findIndex(issue => issue.id === id);
  if (index === -1) throw new LedgerError('NOT_FOUND', `Issue ${id} does not exist.`);
  return index;
}

export function updateIssue(state, { id, changes }) {
  if (!isObject(changes)) invalid('changes must be an object.');
  if (Object.hasOwn(changes, 'id')) invalid('The issue ID is read-only.');
  const index = targetIndex(state, id);
  const issue = coreIssue({ ...state.issues[index], ...changes });
  state.issues[index] = issue;
  validateGraph(state.issues);
  return issue;
}

export function deleteIssue(state, { id }) {
  const index = targetIndex(state, id);
  const referrer = state.issues.find(issue => issue.dependsOn.includes(id));
  if (referrer) throw new LedgerError('REFERENCED', `Issue ${referrer.id} depends on ${id}.`);
  state.issues.splice(index, 1);
  return { deleted: id };
}

export function listIssues(state, { status, priority, query = '' }) {
  if (status !== undefined) validateEnum(status, 'status', statuses);
  if (priority !== undefined) validateEnum(priority, 'priority', priorities);
  if (typeof query !== 'string') invalid('query must be a string.');
  if ([...query].length > maxTitleLength) return [];
  const fragment = new RegExp(RegExp.escape(query), 'iu');
  const byId = indexIssues(state.issues);
  return state.issues
    .filter(issue => (status === undefined || issue.status === status)
      && (priority === undefined || issue.priority === priority)
      && fragment.test(issue.title))
    .sort((a, b) => idNumber(a.id) - idNumber(b.id))
    .map(issue => ({ ...issue, blocked: isBlocked(issue, byId) }));
}
