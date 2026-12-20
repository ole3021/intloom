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
    invalid(`${name} must be an object`);
  }
}

const statuses = ['open', 'in_progress', 'done'];
const priorities = ['low', 'normal', 'high'];
const maxTitleLength = 120;

function choice(value, allowed, name) {
  if (!allowed.includes(value)) invalid(`${name} must be one of ${allowed.join(', ')}`);
  return value;
}

function issueId(number) {
  return 'I' + String(number).padStart(4, '0');
}

function idNumber(id) {
  const number = typeof id === 'string' ? Number(id.slice(1)) : NaN;
  if (!Number.isSafeInteger(number) || number < 1 || id !== issueId(number)) {
    invalid('Expected an issue ID such as I0001');
  }
  return number;
}

function issueFields(input) {
  if (typeof input.title !== 'string') invalid('title must be a string');
  const title = input.title.trim();
  if (!title || [...title].length > maxTitleLength) {
    invalid(`title must contain 1–${maxTitleLength} characters after trimming`);
  }
  const status = choice(input.status, statuses, 'status');
  const priority = choice(input.priority, priorities, 'priority');
  if (!Array.isArray(input.dependsOn)) invalid('dependsOn must be an array');
  const dependencies = new Set();
  for (const id of input.dependsOn) {
    idNumber(id);
    if (dependencies.has(id)) invalid(`Duplicate dependency ${id}`);
    dependencies.add(id);
  }
  return { id: input.id, title, status, priority, dependsOn: [...dependencies] };
}

function indexIssues(issues) {
  return new Map(issues.map(issue => [issue.id, issue]));
}

function isBlocked(issue, byId) {
  return issue.dependsOn.some(id => byId.get(id).status !== 'done');
}

function validateDependencies(issues) {
  const byId = indexIssues(issues);
  const dependentCounts = new Map();
  for (const issue of issues) {
    for (const id of issue.dependsOn) {
      if (!byId.has(id)) throw new LedgerError('NOT_FOUND', `Issue ${id} does not exist`);
      dependentCounts.set(id, (dependentCounts.get(id) ?? 0) + 1);
    }
  }

  // Remove issues with no dependents, releasing one reference to each prerequisite.
  // A cycle keeps its members referenced even after every available issue is removed.
  const available = issues.filter(issue => !dependentCounts.has(issue.id));
  let visited = 0;
  while (available.length > 0) {
    const issue = available.pop();
    visited++;
    for (const id of issue.dependsOn) {
      const count = dependentCounts.get(id) - 1;
      dependentCounts.set(id, count);
      if (count === 0) available.push(byId.get(id));
    }
  }
  if (visited !== issues.length) throw new LedgerError('DEPENDENCY_CYCLE', 'Dependencies contain a cycle');

  for (const issue of issues) {
    if (issue.status === 'done' && isBlocked(issue, byId)) {
      throw new LedgerError('BLOCKED', `Done issue ${issue.id} requires all its dependencies to be done`);
    }
  }
}

export function parseSnapshot(state) {
  requireObject(state, 'snapshot');
  if (state.version !== 1 || !Number.isSafeInteger(state.nextId) || state.nextId < 1 ||
      !Array.isArray(state.issues)) {
    invalid('Expected version 1, a positive nextId and an issues array');
  }
  const ids = new Set();
  const issues = state.issues.map(issue => {
    requireObject(issue, 'issue');
    if (idNumber(issue.id) >= state.nextId) invalid('nextId must exceed every issue ID');
    if (ids.has(issue.id)) invalid(`Duplicate issue ID ${issue.id}`);
    ids.add(issue.id);
    const fields = issueFields(issue);
    if (fields.title !== issue.title) invalid('Snapshot titles must be trimmed');
    return fields;
  });
  validateDependencies(issues);
  return { version: 1, nextId: state.nextId, issues };
}

export function importSnapshot(state, data) {
  const snapshot = parseSnapshot(data);
  Object.assign(state, snapshot);
  return { imported: snapshot.issues.length };
}

export function add(state, request) {
  if (Object.hasOwn(request, 'id')) invalid('Issue IDs are generated on add');
  if (!Number.isSafeInteger(state.nextId + 1)) invalid('The issue ID counter is exhausted');
  const issue = issueFields({
    status: 'open', priority: 'normal', dependsOn: [],
    ...request, id: issueId(state.nextId),
  });
  state.issues.push(issue);
  validateDependencies(state.issues);
  state.nextId++;
  return issue;
}

function targetIndex(state, id) {
  idNumber(id);
  const index = state.issues.findIndex(issue => issue.id === id);
  if (index < 0) throw new LedgerError('NOT_FOUND', `Issue ${id} does not exist`);
  return index;
}

export function update(state, { id, changes }) {
  requireObject(changes, 'changes');
  if (Object.hasOwn(changes, 'id')) invalid('Issue IDs cannot be changed');
  const index = targetIndex(state, id);
  const issue = issueFields({ ...state.issues[index], ...changes });
  state.issues[index] = issue;
  validateDependencies(state.issues);
  return issue;
}

export function remove(state, { id }) {
  const index = targetIndex(state, id);
  const dependent = state.issues.find(issue => issue.dependsOn.includes(id));
  if (dependent) throw new LedgerError('REFERENCED', `Issue ${dependent.id} depends on ${id}`);
  state.issues.splice(index, 1);
  return { deleted: id };
}

export function list(state, { status, priority, query = '' }) {
  if (status !== undefined) choice(status, statuses, 'status');
  if (priority !== undefined) choice(priority, priorities, 'priority');
  if (typeof query !== 'string') invalid('query must be a string');
  if ([...query].length > maxTitleLength) return [];
  const substring = new RegExp(RegExp.escape(query), 'iu');
  const byId = indexIssues(state.issues);
  return state.issues
    .filter(issue => (status === undefined || issue.status === status) &&
      (priority === undefined || issue.priority === priority) &&
      substring.test(issue.title))
    .sort((a, b) => Number(a.id.slice(1)) - Number(b.id.slice(1)))
    .map(issue => ({ ...issue, blocked: isBlocked(issue, byId) }));
}
