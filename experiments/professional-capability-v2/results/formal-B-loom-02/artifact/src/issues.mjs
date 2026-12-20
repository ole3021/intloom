import { invalid, LedgerError } from './errors.mjs';

const statuses = ['open', 'in_progress', 'done'];
const priorities = ['low', 'normal', 'high'];
const maxTitleLength = 120;

export function isRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function checkChoice(field, value, choices) {
  if (!choices.includes(value)) invalid(`${field} must be one of ${choices.join(', ')}`);
}

function formatId(number) {
  return `I${String(number).padStart(4, '0')}`;
}

function idNumber(id) {
  if (typeof id === 'string' && id.startsWith('I')) {
    const number = Number(id.slice(1));
    if (Number.isSafeInteger(number) && number > 0 && formatId(number) === id) return number;
  }
  invalid('Expected an issue ID such as I0001');
}

function issueFields({ title, status, priority, dependsOn }) {
  if (typeof title !== 'string') invalid('title must be a string');
  const trimmed = title.trim();
  if (!trimmed || [...trimmed].length > maxTitleLength) {
    invalid(`title must be 1 to ${maxTitleLength} characters after trimming`);
  }
  checkChoice('status', status, statuses);
  checkChoice('priority', priority, priorities);
  if (!Array.isArray(dependsOn)) invalid('dependsOn must be an array');
  for (const id of dependsOn) idNumber(id);
  if (new Set(dependsOn).size !== dependsOn.length) invalid('dependsOn contains a repeated ID');
  return { title: trimmed, status, priority, dependsOn };
}

export function decodeState(data) {
  if (!isRecord(data) || data.version !== 1 || !Array.isArray(data.issues)
      || !Number.isSafeInteger(data.nextId) || data.nextId < 1) {
    invalid('Expected a version 1 store with a positive nextId and an issues array');
  }
  const ids = new Set();
  const issues = data.issues.map(raw => {
    if (!isRecord(raw)) invalid('Expected an issue object');
    if (idNumber(raw.id) >= data.nextId) invalid('nextId must exceed every issue ID');
    if (ids.has(raw.id)) invalid('Duplicate issue ID');
    ids.add(raw.id);
    return { id: raw.id, ...issueFields(raw) };
  });
  validateGraph(issues);
  return { version: 1, nextId: data.nextId, issues };
}

function isBlocked(issue, byId) {
  return issue.dependsOn.some(id => byId.get(id).status !== 'done');
}

function validateGraph(issues) {
  const byId = new Map(issues.map(issue => [issue.id, issue]));
  const dependentCounts = new Map();
  for (const issue of issues) {
    for (const id of issue.dependsOn) {
      if (!byId.has(id)) throw new LedgerError('NOT_FOUND', `No dependency with ID ${id}`);
      dependentCounts.set(id, (dependentCounts.get(id) ?? 0) + 1);
    }
  }

  // Follow edges from dependent to prerequisite. A cycle keeps its members
  // from ever reaching zero dependents, even after every leaf is removed.
  const leaves = issues.filter(issue => !dependentCounts.has(issue.id));
  let visited = 0;
  while (leaves.length) {
    const leaf = leaves.pop();
    visited++;
    for (const id of leaf.dependsOn) {
      const remaining = dependentCounts.get(id) - 1;
      dependentCounts.set(id, remaining);
      if (remaining === 0) leaves.push(byId.get(id));
    }
  }
  if (visited !== issues.length) throw new LedgerError('DEPENDENCY_CYCLE', 'Dependency cycle detected');

  const blocked = issues.find(issue => issue.status === 'done' && isBlocked(issue, byId));
  if (blocked) {
    throw new LedgerError('BLOCKED', `Completed issue ${blocked.id} has an unfinished dependency`);
  }
}

export function mutateIssues(state, request) {
  if (request.action === 'import') {
    const snapshot = decodeState(request.data);
    Object.assign(state, snapshot);
    return { imported: snapshot.issues.length };
  }
  if (request.action === 'add') {
    const fields = issueFields({ status: 'open', priority: 'normal', dependsOn: [], ...request });
    if (!Number.isSafeInteger(state.nextId + 1)) invalid('Issue IDs are exhausted');
    const issue = { id: formatId(state.nextId), ...fields };
    state.issues.push(issue);
    validateGraph(state.issues);
    state.nextId++;
    return issue;
  }

  idNumber(request.id);
  const index = state.issues.findIndex(issue => issue.id === request.id);
  if (index === -1) throw new LedgerError('NOT_FOUND', `No issue with ID ${request.id}`);
  if (request.action === 'delete') {
    const dependent = state.issues.find(issue => issue.dependsOn.includes(request.id));
    if (dependent) throw new LedgerError('REFERENCED', `${dependent.id} depends on ${request.id}`);
    state.issues.splice(index, 1);
    return { deleted: request.id };
  }

  if (!isRecord(request.changes)) invalid('changes must be an object');
  const fields = issueFields({ ...state.issues[index], ...request.changes });
  const issue = { id: request.id, ...fields };
  state.issues[index] = issue;
  validateGraph(state.issues);
  return issue;
}

export function listIssues({ issues }, { status, priority, query }) {
  if (status !== undefined) checkChoice('status', status, statuses);
  if (priority !== undefined) checkChoice('priority', priority, priorities);
  if (query !== undefined && typeof query !== 'string') invalid('query must be a string');
  const substring = query ?? '';
  if ([...substring].length > maxTitleLength) return [];
  const titlePattern = new RegExp(RegExp.escape(substring), 'iu');
  const byId = new Map(issues.map(issue => [issue.id, issue]));
  return issues
    .filter(issue => (status === undefined || issue.status === status)
      && (priority === undefined || issue.priority === priority)
      && titlePattern.test(issue.title))
    .sort((a, b) => Number(a.id.slice(1)) - Number(b.id.slice(1)))
    .map(issue => ({ ...issue, blocked: isBlocked(issue, byId) }));
}
