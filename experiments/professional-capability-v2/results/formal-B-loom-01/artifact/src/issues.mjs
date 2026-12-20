import { isObject, requireInput, TrackerError } from './errors.mjs';

const statuses = ['open', 'in_progress', 'done'];
const priorities = ['low', 'normal', 'high'];

function formatId(number) {
  return 'I' + String(number).padStart(4, '0');
}

function idNumber(id) {
  requireInput(typeof id === 'string', 'An issue ID must be a string.');
  const number = Number(id.slice(1));
  requireInput(Number.isSafeInteger(number) && number > 0 && id === formatId(number), 'Invalid issue ID.');
  return number;
}

function checkStatus(status) {
  requireInput(statuses.includes(status), 'Expected status open, in_progress or done.');
}

function checkPriority(priority) {
  requireInput(priorities.includes(priority), 'Expected priority low, normal or high.');
}

function coreIssue({ id, title, status, priority, dependsOn }) {
  requireInput(typeof title === 'string', 'Expected a title string.');
  const trimmed = title.trim();
  requireInput(trimmed.length > 0 && [...trimmed].length <= 120, 'A title must contain 1 to 120 characters.');
  checkStatus(status);
  checkPriority(priority);
  requireInput(Array.isArray(dependsOn), 'Expected a dependsOn array.');
  for (const dependency of dependsOn) idNumber(dependency);
  requireInput(new Set(dependsOn).size === dependsOn.length, 'Duplicate dependency ID.');
  return { id, title: trimmed, status, priority, dependsOn };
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
  const referenceCounts = new Map();
  for (const issue of issues) {
    for (const id of issue.dependsOn) {
      if (!byId.has(id)) throw new TrackerError('NOT_FOUND', `No issue with ID ${id}.`);
      referenceCounts.set(id, (referenceCounts.get(id) ?? 0) + 1);
    }
  }

  // Peel off issues with no dependents. A cycle prevents its members from being visited.
  const ready = issues.filter(issue => !referenceCounts.has(issue.id));
  let visited = 0;
  while (ready.length > 0) {
    const issue = ready.pop();
    visited++;
    for (const id of issue.dependsOn) {
      const remaining = referenceCounts.get(id) - 1;
      referenceCounts.set(id, remaining);
      if (remaining === 0) ready.push(byId.get(id));
    }
  }
  if (visited !== issues.length) throw new TrackerError('DEPENDENCY_CYCLE', 'Issue dependencies form a cycle.');
  for (const issue of issues) {
    if (issue.status === 'done' && isBlocked(issue, byId)) {
      throw new TrackerError('BLOCKED', `Done issue ${issue.id} has an unfinished dependency.`);
    }
  }
}

export function parseSnapshot(state) {
  requireInput(isObject(state) && state.version === 1 && Array.isArray(state.issues), 'Invalid store structure.');
  requireInput(Number.isSafeInteger(state.nextId) && state.nextId > 0, 'Invalid nextId.');
  const issues = state.issues.map(issue => {
    requireInput(isObject(issue), 'Invalid issue record.');
    const number = idNumber(issue.id);
    requireInput(number < state.nextId, 'nextId must be greater than every issue ID.');
    const core = coreIssue(issue);
    requireInput(core.title === issue.title, 'Stored title must be trimmed.');
    return core;
  });
  validateGraph(issues);
  return { version: 1, nextId: state.nextId, issues };
}

function targetIndex(state, id) {
  idNumber(id);
  const index = state.issues.findIndex(issue => issue.id === id);
  if (index === -1) throw new TrackerError('NOT_FOUND', `No issue with ID ${id}.`);
  return index;
}

export function editIssues(state, request) {
  if (request.action === 'import') {
    const replacement = parseSnapshot(request.data);
    Object.assign(state, replacement);
    return { imported: replacement.issues.length };
  }
  if (request.action === 'add') {
    requireInput(!Object.hasOwn(request, 'id'), 'Issue IDs are assigned by the tracker.');
    requireInput(Number.isSafeInteger(state.nextId + 1), 'The issue ID range is exhausted.');
    const issue = coreIssue({
      status: 'open', priority: 'normal', dependsOn: [], ...request, id: formatId(state.nextId),
    });
    const issues = [...state.issues, issue];
    validateGraph(issues);
    state.issues = issues;
    state.nextId++;
    return issue;
  }

  if (request.action === 'delete') {
    const index = targetIndex(state, request.id);
    const dependent = state.issues.find(issue => issue.dependsOn.includes(request.id));
    if (dependent) throw new TrackerError('REFERENCED', `Issue ${dependent.id} depends on ${request.id}.`);
    state.issues.splice(index, 1);
    return { deleted: request.id };
  }
  requireInput(isObject(request.changes), 'Expected a changes object.');
  requireInput(!Object.hasOwn(request.changes, 'id'), 'An issue ID cannot be changed.');
  const index = targetIndex(state, request.id);
  const issue = coreIssue({ ...state.issues[index], ...request.changes });
  const issues = state.issues.with(index, issue);
  validateGraph(issues);
  state.issues = issues;
  return issue;
}

export function listIssues(state, request) {
  const { status, priority, query } = request;
  if (status !== undefined) checkStatus(status);
  if (priority !== undefined) checkPriority(priority);
  if (query !== undefined) requireInput(typeof query === 'string', 'Expected a query string.');
  const substring = (query ?? '').toLowerCase();
  const byId = indexIssues(state.issues);
  return state.issues
    .filter(issue => (status === undefined || status === issue.status)
      && (priority === undefined || priority === issue.priority)
      && issue.title.toLowerCase().includes(substring))
    .sort((a, b) => Number(a.id.slice(1)) - Number(b.id.slice(1)))
    .map(issue => ({ ...issue, blocked: isBlocked(issue, byId) }));
}
