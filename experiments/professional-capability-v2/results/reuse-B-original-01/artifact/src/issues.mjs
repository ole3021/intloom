import { LedgerError, requireInput } from './errors.mjs';

const statuses = ['open', 'in_progress', 'done'];
const priorities = ['low', 'normal', 'high'];

export function isObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function formatId(number) {
  return 'I' + String(number).padStart(4, '0');
}

function idNumber(id) {
  requireInput(typeof id === 'string', 'An issue ID must be a string.');
  const number = Number(id.slice(1));
  requireInput(Number.isSafeInteger(number) && number > 0 && formatId(number) === id,
    'Expected an issue ID such as I0001.');
  return number;
}

function validateStatus(status) {
  requireInput(statuses.includes(status), 'Status must be open, in_progress or done.');
}

function validatePriority(priority) {
  requireInput(priorities.includes(priority), 'Priority must be low, normal or high.');
}

function issueFields({ title, status, priority, dependsOn }) {
  requireInput(typeof title === 'string', 'Title must be a string.');
  title = title.trim();
  const length = [...title].length;
  requireInput(length >= 1 && length <= 120, 'Title must contain 1 to 120 characters after trimming.');
  validateStatus(status);
  validatePriority(priority);
  requireInput(Array.isArray(dependsOn), 'dependsOn must be an array of issue IDs.');
  dependsOn.forEach(idNumber);
  requireInput(new Set(dependsOn).size === dependsOn.length, 'Dependency IDs must be unique.');
  return { title, status, priority, dependsOn };
}

export function readSnapshot(data) {
  requireInput(isObject(data) && data.version === 1 && Array.isArray(data.issues),
    'Expected a version 1 snapshot with an issues array.');
  requireInput(Number.isSafeInteger(data.nextId) && data.nextId > 0, 'Invalid nextId.');
  const seen = new Set();
  const issues = data.issues.map(issue => {
    requireInput(isObject(issue), 'Each issue must be an object.');
    const number = idNumber(issue.id);
    requireInput(!seen.has(number) && number < data.nextId, 'Duplicate issue ID or invalid nextId.');
    seen.add(number);
    return { id: issue.id, ...issueFields(issue) };
  });
  validateGraph(issues);
  return { version: 1, nextId: data.nextId, issues };
}

function completedIds(issues) {
  return new Set(issues.filter(issue => issue.status === 'done').map(issue => issue.id));
}

function isBlocked(issue, done) {
  return issue.dependsOn.some(id => !done.has(id));
}

function compareId(a, b) {
  return Number(a.id.slice(1)) - Number(b.id.slice(1));
}

function validateGraph(issues) {
  const nodes = new Map(issues.map(({ id, dependsOn }) =>
    [id, { remaining: dependsOn.length, dependents: [] }]));
  for (const issue of issues) {
    const node = nodes.get(issue.id);
    for (const id of issue.dependsOn) {
      const prerequisite = nodes.get(id);
      if (!prerequisite) throw new LedgerError('NOT_FOUND', 'Dependency ' + id + ' does not exist.');
      prerequisite.dependents.push(node);
    }
  }

  // In an acyclic graph every issue can be visited after all its prerequisites.
  const queue = [...nodes.values()].filter(node => node.remaining === 0);
  for (let i = 0; i < queue.length; i++) {
    for (const dependent of queue[i].dependents) {
      dependent.remaining -= 1;
      if (dependent.remaining === 0) queue.push(dependent);
    }
  }
  if (queue.length !== issues.length) throw new LedgerError('DEPENDENCY_CYCLE', 'Dependency cycle detected.');

  const done = completedIds(issues);
  for (const issue of issues) {
    if (done.has(issue.id) && isBlocked(issue, done)) {
      throw new LedgerError('BLOCKED', 'Completed issue ' + issue.id + ' has an unfinished dependency.');
    }
  }
}

export function importSnapshot(state, data) {
  Object.assign(state, readSnapshot(data));
  return { imported: state.issues.length };
}

function targetIndex(issues, id) {
  idNumber(id);
  const index = issues.findIndex(issue => issue.id === id);
  if (index === -1) throw new LedgerError('NOT_FOUND', 'Issue ' + id + ' does not exist.');
  return index;
}

export function add(state, request) {
  const fields = issueFields({ status: 'open', priority: 'normal', dependsOn: [], ...request });
  requireInput(Number.isSafeInteger(state.nextId + 1), 'Issue ID counter exhausted.');
  const issue = { id: formatId(state.nextId), ...fields };
  validateGraph([...state.issues, issue]);
  state.issues.push(issue);
  state.nextId += 1;
  return issue;
}

export function update(state, { id, changes }) {
  requireInput(isObject(changes), 'Changes must be an object.');
  requireInput(!Object.hasOwn(changes, 'id'), 'Issue IDs cannot be changed.');
  const index = targetIndex(state.issues, id);
  const issue = { id, ...issueFields({ ...state.issues[index], ...changes }) };
  validateGraph(state.issues.with(index, issue));
  state.issues[index] = issue;
  return issue;
}

export function remove(state, { id }) {
  const index = targetIndex(state.issues, id);
  if (state.issues.some(issue => issue.dependsOn.includes(id))) {
    throw new LedgerError('REFERENCED', 'Another issue depends on ' + id + '.');
  }
  state.issues.splice(index, 1);
  return { deleted: id };
}

export function list(state, { status, priority, query }) {
  if (status !== undefined) validateStatus(status);
  if (priority !== undefined) validatePriority(priority);
  requireInput(query === undefined || typeof query === 'string', 'Query must be a string.');
  const substring = (query ?? '').toLowerCase();
  const done = completedIds(state.issues);
  return state.issues
    .filter(issue => (status === undefined || issue.status === status)
      && (priority === undefined || issue.priority === priority)
      && issue.title.toLowerCase().includes(substring))
    .sort(compareId)
    .map(issue => ({ ...issue, blocked: isBlocked(issue, done) }));
}

export function ready(state) {
  const done = completedIds(state.issues);
  return state.issues
    .filter(issue => issue.status !== 'done' && !isBlocked(issue, done))
    .sort((a, b) => priorities.indexOf(b.priority) - priorities.indexOf(a.priority) || compareId(a, b))
    .map(issue => ({ ...issue, blocked: false }));
}
