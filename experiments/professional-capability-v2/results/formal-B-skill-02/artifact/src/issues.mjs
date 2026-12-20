export class LedgerError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

function requireInput(condition, message) {
  if (!condition) throw new LedgerError('INVALID_INPUT', message);
}

export function isRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function formatId(number) {
  return 'I' + String(number).padStart(4, '0');
}

function validateId(id) {
  requireInput(typeof id === 'string', 'Expected an issue ID such as I0001.');
  const number = Number(id.slice(1));
  requireInput(Number.isSafeInteger(number) && number > 0 && id === formatId(number),
    'Expected a positive, zero-padded issue ID such as I0001.');
}

function validateStatus(status) {
  requireInput(['open', 'in_progress', 'done'].includes(status), 'Invalid status.');
}

function validatePriority(priority) {
  requireInput(['low', 'normal', 'high'].includes(priority), 'Invalid priority.');
}

function issueFields({ title, status, priority, dependsOn }) {
  requireInput(typeof title === 'string', 'Title must be a string.');
  title = title.trim();
  const length = Array.from(title).length;
  requireInput(length >= 1 && length <= 120, 'Title must contain 1 to 120 characters after trimming.');
  validateStatus(status);
  validatePriority(priority);
  requireInput(Array.isArray(dependsOn), 'dependsOn must be an array.');
  for (const id of dependsOn) validateId(id);
  requireInput(new Set(dependsOn).size === dependsOn.length, 'Duplicate dependency ID.');
  return { title, status, priority, dependsOn };
}

function indexIssues(issues) {
  return new Map(issues.map(issue => [issue.id, issue]));
}

function isBlocked(issue, byId) {
  return issue.dependsOn.some(id => byId.get(id).status !== 'done');
}

function validateGraph(issues) {
  const byId = indexIssues(issues);
  requireInput(byId.size === issues.length, 'Duplicate issue ID.');

  const dependentCounts = new Map();
  for (const issue of issues) {
    for (const id of issue.dependsOn) {
      if (!byId.has(id)) throw new LedgerError('NOT_FOUND', 'No dependency with ID ' + id + '.');
      dependentCounts.set(id, (dependentCounts.get(id) ?? 0) + 1);
    }
  }

  // Visit issues with no remaining dependents. A cycle leaves issues unvisited.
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
  if (visited !== issues.length) throw new LedgerError('DEPENDENCY_CYCLE', 'Dependencies contain a cycle.');

  for (const issue of issues) {
    if (issue.status === 'done' && isBlocked(issue, byId)) {
      throw new LedgerError('BLOCKED', 'Completed issue ' + issue.id + ' has an unfinished dependency.');
    }
  }
}

export function validateSnapshot(state) {
  requireInput(isRecord(state) && state.version === 1 && Array.isArray(state.issues),
    'Expected a version 1 store with an issues array.');
  requireInput(Number.isSafeInteger(state.nextId) && state.nextId >= 1, 'Invalid nextId.');
  const issues = state.issues.map(issue => {
    requireInput(isRecord(issue), 'Expected an issue object.');
    validateId(issue.id);
    requireInput(Number(issue.id.slice(1)) < state.nextId, 'nextId must exceed every issue number.');
    const fields = issueFields(issue);
    requireInput(issue.title === fields.title, 'Stored title must be trimmed.');
    return { id: issue.id, ...fields };
  });
  validateGraph(issues);
  return { version: 1, nextId: state.nextId, issues };
}

export function importSnapshot(state, data) {
  Object.assign(state, validateSnapshot(data));
  return { imported: state.issues.length };
}

export function listIssues(state, request) {
  const { status, priority, query = '' } = request;
  if (status !== undefined) validateStatus(status);
  if (priority !== undefined) validatePriority(priority);
  requireInput(typeof query === 'string', 'Query must be a string.');
  const substring = query.toLowerCase();
  const byId = indexIssues(state.issues);
  return state.issues
    .filter(issue => (status === undefined || issue.status === status)
      && (priority === undefined || issue.priority === priority)
      && issue.title.toLowerCase().includes(substring))
    .sort((a, b) => Number(a.id.slice(1)) - Number(b.id.slice(1)))
    .map(issue => ({ ...issue, blocked: isBlocked(issue, byId) }));
}

function targetIndex(state, id) {
  validateId(id);
  const index = state.issues.findIndex(issue => issue.id === id);
  if (index === -1) throw new LedgerError('NOT_FOUND', 'No issue with ID ' + id + '.');
  return index;
}

export function addIssue(state, request) {
  requireInput(!Object.hasOwn(request, 'id'), 'Issue IDs are allocated by the store.');
  const fields = issueFields({ status: 'open', priority: 'normal', dependsOn: [], ...request });
  requireInput(Number.isSafeInteger(state.nextId + 1), 'No further issue IDs are available.');
  const issue = { id: formatId(state.nextId), ...fields };
  const issues = [...state.issues, issue];
  validateGraph(issues);
  state.issues = issues;
  state.nextId += 1;
  return issue;
}

export function updateIssue(state, { id, changes }) {
  requireInput(isRecord(changes), 'Changes must be an object.');
  requireInput(!Object.hasOwn(changes, 'id'), 'Issue IDs cannot be changed.');
  const index = targetIndex(state, id);
  const fields = issueFields({ ...state.issues[index], ...changes });
  const issue = { id, ...fields };
  const issues = state.issues.with(index, issue);
  validateGraph(issues);
  state.issues = issues;
  return issue;
}

export function deleteIssue(state, { id }) {
  const index = targetIndex(state, id);
  if (state.issues.some(issue => issue.dependsOn.includes(id))) {
    throw new LedgerError('REFERENCED', 'Another issue depends on ' + id + '.');
  }
  state.issues.splice(index, 1);
  return { deleted: id };
}
