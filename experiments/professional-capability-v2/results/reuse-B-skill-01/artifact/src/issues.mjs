import { LedgerError, requireInput } from './errors.mjs';

const statuses = ['open', 'in_progress', 'done'];
const priorities = ['low', 'normal', 'high'];

export function isObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

export function formatId(number) {
  return 'I' + String(number).padStart(4, '0');
}

function requireId(id) {
  requireInput(typeof id === 'string', 'Expected an issue ID such as I0001.');
  const number = Number(id.slice(1));
  requireInput(Number.isSafeInteger(number) && number > 0 && formatId(number) === id,
    'Expected an issue ID such as I0001.');
}

function requireStatus(value) {
  requireInput(statuses.includes(value), 'Status must be open, in_progress or done.');
}

function requirePriority(value) {
  requireInput(priorities.includes(value), 'Priority must be low, normal or high.');
}

export function coreIssue(value) {
  requireInput(isObject(value), 'Expected an issue object.');
  const { id, status, priority, dependsOn } = value;
  requireId(id);
  requireInput(typeof value.title === 'string', 'Title must be a string.');
  const title = value.title.trim();
  requireInput(title.length > 0 && [...title].length <= 120, 'Title must contain 1–120 characters.');
  requireStatus(status);
  requirePriority(priority);
  requireInput(Array.isArray(dependsOn), 'dependsOn must be an array.');
  for (const dependency of dependsOn) requireId(dependency);
  requireInput(new Set(dependsOn).size === dependsOn.length, 'dependsOn must contain unique IDs.');
  return { id, title, status, priority, dependsOn };
}

function issueIndex(state, id) {
  requireId(id);
  const index = state.issues.findIndex(issue => issue.id === id);
  if (index === -1) throw new LedgerError('NOT_FOUND', `Issue ${id} does not exist.`);
  return index;
}

function indexIssues(issues) {
  return new Map(issues.map(issue => [issue.id, issue]));
}

function isBlocked(issue, byId) {
  return issue.dependsOn.some(id => byId.get(id).status !== 'done');
}

export function validateDependencies(issues) {
  const byId = indexIssues(issues);
  requireInput(byId.size === issues.length, 'Duplicate issue ID.');
  const dependentCounts = new Map();
  for (const issue of issues) {
    for (const id of issue.dependsOn) {
      if (!byId.has(id)) throw new LedgerError('NOT_FOUND', `Dependency ${id} does not exist.`);
      dependentCounts.set(id, (dependentCounts.get(id) ?? 0) + 1);
    }
  }

  // Follow each edge from task to prerequisite, starting with tasks nobody depends on.
  // A cycle keeps its members from ever reaching zero remaining dependents.
  const queue = issues.filter(issue => !dependentCounts.has(issue.id));
  for (let i = 0; i < queue.length; i++) {
    for (const id of queue[i].dependsOn) {
      const remaining = dependentCounts.get(id) - 1;
      dependentCounts.set(id, remaining);
      if (remaining === 0) queue.push(byId.get(id));
    }
  }
  if (queue.length !== issues.length) {
    throw new LedgerError('DEPENDENCY_CYCLE', 'Issue dependencies contain a cycle.');
  }
  for (const issue of issues) {
    if (issue.status === 'done' && isBlocked(issue, byId)) {
      throw new LedgerError('BLOCKED', `Completed issue ${issue.id} has an unfinished dependency.`);
    }
  }
}

export function add(state, request) {
  requireInput(Number.isSafeInteger(state.nextId + 1), 'The issue ID range is exhausted.');
  const issue = coreIssue({
    status: 'open', priority: 'normal', dependsOn: [],
    ...request, id: formatId(state.nextId)
  });
  validateDependencies([...state.issues, issue]);
  state.issues.push(issue);
  state.nextId += 1;
  return issue;
}

export function update(state, { id, changes }) {
  requireInput(isObject(changes), 'changes must be an object.');
  requireInput(!Object.hasOwn(changes, 'id'), 'Issue IDs cannot be changed.');
  const index = issueIndex(state, id);
  const issue = coreIssue({ ...state.issues[index], ...changes });
  const issues = state.issues.with(index, issue);
  validateDependencies(issues);
  state.issues = issues;
  return issue;
}

export function deleteIssue(state, { id }) {
  const index = issueIndex(state, id);
  if (state.issues.some(issue => issue.dependsOn.includes(id))) {
    throw new LedgerError('REFERENCED', `Another issue depends on ${id}.`);
  }
  state.issues.splice(index, 1);
  return { deleted: id };
}

function compareId(a, b) {
  return Number(a.id.slice(1)) - Number(b.id.slice(1));
}

function issueRows(issues) {
  const byId = indexIssues(issues);
  return issues.map(issue => ({ ...issue, blocked: isBlocked(issue, byId) }));
}

export function list(state, { status, priority, query }) {
  if (status !== undefined) requireStatus(status);
  if (priority !== undefined) requirePriority(priority);
  requireInput(query === undefined || typeof query === 'string', 'query must be a string.');
  const needle = (query ?? '').toLowerCase();
  return issueRows(state.issues).filter(issue =>
    (status === undefined || issue.status === status) &&
    (priority === undefined || issue.priority === priority) &&
    issue.title.toLowerCase().includes(needle)
  ).sort(compareId);
}

export function ready(state) {
  return issueRows(state.issues).filter(issue => issue.status !== 'done' && !issue.blocked)
    .sort((a, b) => priorities.indexOf(b.priority) - priorities.indexOf(a.priority) || compareId(a, b));
}
