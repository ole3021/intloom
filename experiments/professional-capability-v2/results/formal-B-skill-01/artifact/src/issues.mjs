export class LedgerError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

function invalid(message) {
  throw new LedgerError('INVALID_INPUT', message);
}

export function requireObject(value, name) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    invalid(name + ' must be an object.');
  }
}

const statuses = ['open', 'in_progress', 'done'];
const priorities = ['low', 'normal', 'high'];

function oneOf(value, allowed, name) {
  if (!allowed.includes(value)) invalid(name + ' must be one of ' + allowed.join(', ') + '.');
}

function formatId(n) {
  return 'I' + String(n).padStart(4, '0');
}

function validateId(id) {
  if (typeof id !== 'string' || !/^I[0-9]{4,}$/.test(id)) invalid('Expected an issue ID such as I0001.');
  const n = Number(id.slice(1));
  if (!Number.isSafeInteger(n) || n < 1 || formatId(n) !== id) invalid('Invalid issue ID.');
  return n;
}

function issueFields(value, defaults = {}) {
  const {
    title = defaults.title, status = defaults.status,
    priority = defaults.priority, dependsOn = defaults.dependsOn
  } = value;
  if (typeof title !== 'string') invalid('title must be a string.');
  const trimmed = title.trim();
  if (!trimmed || [...trimmed].length > 120) invalid('title must contain 1 to 120 characters after trimming.');
  oneOf(status, statuses, 'status');
  oneOf(priority, priorities, 'priority');
  if (!Array.isArray(dependsOn)) invalid('dependsOn must be an array of issue IDs.');
  for (const id of dependsOn) validateId(id);
  if (new Set(dependsOn).size !== dependsOn.length) invalid('dependsOn contains duplicate IDs.');
  return { title: trimmed, status, priority, dependsOn };
}

function indexIssues(issues) {
  return new Map(issues.map(issue => [issue.id, issue]));
}

function isBlocked(issue, byId) {
  return issue.dependsOn.some(id => byId.get(id).status !== 'done');
}

function validateGraph(issues) {
  const byId = indexIssues(issues);
  const dependentCounts = new Map();
  for (const issue of issues) {
    for (const id of issue.dependsOn) {
      if (!byId.has(id)) throw new LedgerError('NOT_FOUND', 'Dependency ' + id + ' does not exist.');
      dependentCounts.set(id, (dependentCounts.get(id) ?? 0) + 1);
    }
  }

  // Remove issues with no remaining dependents. A cycle cannot be removed this way.
  const ready = issues.filter(issue => !dependentCounts.has(issue.id));
  let visited = 0;
  while (ready.length) {
    const issue = ready.pop();
    visited++;
    for (const id of issue.dependsOn) {
      const remaining = dependentCounts.get(id) - 1;
      dependentCounts.set(id, remaining);
      if (remaining === 0) ready.push(byId.get(id));
    }
  }
  if (visited !== issues.length) throw new LedgerError('DEPENDENCY_CYCLE', 'Issue dependencies contain a cycle.');

  for (const issue of issues) {
    if (issue.status === 'done' && isBlocked(issue, byId)) {
      throw new LedgerError('BLOCKED', 'Done issue ' + issue.id + ' requires all its dependencies to be done.');
    }
  }
}

// Imports and on-disk snapshots use the same schema and may contain forward references.
export function validateState(state) {
  requireObject(state, 'Store');
  if (state.version !== 1 || !Array.isArray(state.issues)) invalid('Expected version 1 and an issues array.');
  if (!Number.isSafeInteger(state.nextId) || state.nextId < 1) invalid('Invalid nextId.');
  const ids = new Set();
  const issues = state.issues.map(record => {
    requireObject(record, 'Stored issue');
    const n = validateId(record.id);
    if (ids.has(record.id) || n >= state.nextId) invalid('Inconsistent issue ID or nextId.');
    ids.add(record.id);
    return { id: record.id, ...issueFields(record) };
  });
  validateGraph(issues);
  return { version: 1, nextId: state.nextId, issues };
}

function foldForSearch(text) {
  // Uppercasing after lowercasing unifies σ/ς and expands both ß and ẞ.
  // Keep dotless i distinct from I in locale-independent comparisons.
  return text.toLowerCase().replace(/[^\u0131]+/gu, part => part.toUpperCase());
}

export function listIssues({ issues }, filters) {
  if ('status' in filters) oneOf(filters.status, statuses, 'status');
  if ('priority' in filters) oneOf(filters.priority, priorities, 'priority');
  if ('query' in filters && typeof filters.query !== 'string') invalid('query must be a string.');
  const query = foldForSearch(filters.query ?? '');
  const byId = indexIssues(issues);
  return issues.filter(issue =>
    (!filters.status || issue.status === filters.status) &&
    (!filters.priority || issue.priority === filters.priority) &&
    (!query || foldForSearch(issue.title).includes(query))
  ).sort((a, b) => Number(a.id.slice(1)) - Number(b.id.slice(1)))
    .map(issue => ({ ...issue, blocked: isBlocked(issue, byId) }));
}

export function mutateIssues(state, request) {
  if (request.action === 'import') {
    const snapshot = validateState(request.data);
    Object.assign(state, snapshot);
    return { imported: snapshot.issues.length };
  }
  if (request.action === 'add') {
    const fields = issueFields(request, { status: 'open', priority: 'normal', dependsOn: [] });
    if (state.nextId === Number.MAX_SAFE_INTEGER) throw new LedgerError('ID_EXHAUSTED', 'No IDs remain.');
    const issue = { id: formatId(state.nextId), ...fields };
    state.issues.push(issue);
    validateGraph(state.issues);
    state.nextId++;
    return issue;
  }
  validateId(request.id);
  if (request.action === 'update') requireObject(request.changes, 'changes');
  const index = state.issues.findIndex(issue => issue.id === request.id);
  if (index < 0) throw new LedgerError('NOT_FOUND', 'Issue ' + request.id + ' does not exist.');
  if (request.action === 'delete') {
    const dependent = state.issues.find(issue => issue.dependsOn.includes(request.id));
    if (dependent) throw new LedgerError('REFERENCED', 'Issue ' + dependent.id + ' depends on ' + request.id + '.');
    state.issues.splice(index, 1);
    return { deleted: request.id };
  }
  const issue = { id: request.id, ...issueFields(request.changes, state.issues[index]) };
  state.issues[index] = issue;
  validateGraph(state.issues);
  return issue;
}
