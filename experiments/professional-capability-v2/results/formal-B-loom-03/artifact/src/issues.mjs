export class LedgerError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

export function invalid(message) {
  throw new LedgerError('INVALID_INPUT', message);
}

export function isRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

const statuses = ['open', 'in_progress', 'done'];
const priorities = ['low', 'normal', 'high'];
const maxTitleLength = 120;

function enumField(value, name, options) {
  if (!options.includes(value)) invalid(`${name} must be one of ${options.join(', ')}.`);
  return value;
}

function formatId(number) {
  return 'I' + String(number).padStart(4, '0');
}

function idNumber(id) {
  const number = typeof id === 'string' ? Number(id.slice(1)) : NaN;
  if (!Number.isSafeInteger(number) || number < 1 || id !== formatId(number)) {
    invalid('Expected an issue ID such as I0001.');
  }
  return number;
}

function normalizeIssue(id, fields) {
  if (typeof fields.title !== 'string') invalid('title must be a string.');
  const title = fields.title.trim();
  if (!title || [...title].length > maxTitleLength) invalid(`title must contain 1 to ${maxTitleLength} characters.`);
  const status = enumField(fields.status, 'status', statuses);
  const priority = enumField(fields.priority, 'priority', priorities);
  const { dependsOn } = fields;
  if (!Array.isArray(dependsOn)) invalid('dependsOn must be an array.');
  for (const target of dependsOn) idNumber(target);
  if (new Set(dependsOn).size !== dependsOn.length) invalid('dependsOn contains a duplicate ID.');
  return { id, title, status, priority, dependsOn };
}

function indexIssues(issues) {
  return new Map(issues.map(issue => [issue.id, issue]));
}

function isBlocked(issue, byId) {
  return issue.dependsOn.some(id => byId.get(id).status !== 'done');
}

function validateDependencies(issues) {
  const byId = indexIssues(issues);
  const references = new Map();
  for (const issue of issues) {
    for (const id of issue.dependsOn) {
      if (!byId.has(id)) throw new LedgerError('NOT_FOUND', `Issue ${id} does not exist.`);
      references.set(id, (references.get(id) ?? 0) + 1);
    }
  }

  // Remove unreferenced issues from the graph, releasing their dependencies.
  // If a cycle exists, its members can never enter the queue.
  const queue = issues.filter(issue => !references.has(issue.id));
  for (const issue of queue) {
    for (const id of issue.dependsOn) {
      const remaining = references.get(id) - 1;
      references.set(id, remaining);
      if (remaining === 0) queue.push(byId.get(id));
    }
  }
  if (queue.length !== issues.length) {
    throw new LedgerError('DEPENDENCY_CYCLE', 'Issue dependencies contain a cycle.');
  }
  for (const issue of issues) {
    if (issue.status === 'done' && isBlocked(issue, byId)) {
      throw new LedgerError('BLOCKED', `Issue ${issue.id} has an unfinished dependency and cannot be done.`);
    }
  }
}

export function validateSnapshot(snapshot) {
  if (!isRecord(snapshot) || snapshot.version !== 1 || !Array.isArray(snapshot.issues)) {
    invalid('Expected a version 1 store with an issues array.');
  }
  const { nextId } = snapshot;
  if (!Number.isSafeInteger(nextId) || nextId < 1) invalid('nextId must be a positive integer.');
  const seen = new Set();
  const issues = snapshot.issues.map(issue => {
    if (!isRecord(issue)) invalid('Each stored issue must be an object.');
    if (idNumber(issue.id) >= nextId) invalid('nextId must exceed every stored issue ID.');
    if (seen.has(issue.id)) invalid('Duplicate stored issue ID.');
    seen.add(issue.id);
    return normalizeIssue(issue.id, issue);
  });
  validateDependencies(issues);
  return { version: 1, nextId, issues };
}

export function importSnapshot(store, data) {
  const snapshot = validateSnapshot(data);
  Object.assign(store, snapshot);
  return { imported: snapshot.issues.length };
}

export function listIssues(store, filters) {
  const { status, priority, query } = filters;
  if (status !== undefined) enumField(status, 'status', statuses);
  if (priority !== undefined) enumField(priority, 'priority', priorities);
  if (query !== undefined && typeof query !== 'string') invalid('query must be a string.');
  const term = query ?? '';
  if ([...term].length > maxTitleLength) return [];
  const titlePattern = new RegExp(RegExp.escape(term), 'iu');
  const byId = indexIssues(store.issues);
  return store.issues
    .filter(issue => (status === undefined || issue.status === status)
      && (priority === undefined || issue.priority === priority)
      && titlePattern.test(issue.title))
    .sort((a, b) => Number(a.id.slice(1)) - Number(b.id.slice(1)))
    .map(issue => ({ ...issue, blocked: isBlocked(issue, byId) }));
}

export function addIssue(store, request) {
  if (!Number.isSafeInteger(store.nextId + 1)) invalid('The issue ID range is exhausted.');
  const issue = normalizeIssue(formatId(store.nextId), {
    status: 'open', priority: 'normal', dependsOn: [], ...request,
  });
  const issues = [...store.issues, issue];
  validateDependencies(issues);
  store.issues = issues;
  store.nextId++;
  return issue;
}

function targetIndex(store, id) {
  idNumber(id);
  const index = store.issues.findIndex(issue => issue.id === id);
  if (index < 0) throw new LedgerError('NOT_FOUND', `Issue ${id} does not exist.`);
  return index;
}

export function updateIssue(store, { id, changes }) {
  if (!isRecord(changes)) invalid('changes must be an object.');
  if (Object.hasOwn(changes, 'id') && changes.id !== id) invalid('The issue ID cannot change.');
  const index = targetIndex(store, id);
  const issue = normalizeIssue(id, { ...store.issues[index], ...changes });
  const issues = store.issues.with(index, issue);
  validateDependencies(issues);
  store.issues = issues;
  return issue;
}

export function deleteIssue(store, { id }) {
  const index = targetIndex(store, id);
  const dependent = store.issues.find(issue => issue.dependsOn.includes(id));
  if (dependent) throw new LedgerError('REFERENCED', `Issue ${dependent.id} depends on ${id}.`);
  store.issues.splice(index, 1);
  return { deleted: id };
}
