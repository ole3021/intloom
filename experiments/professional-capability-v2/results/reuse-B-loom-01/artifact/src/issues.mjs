import {
  coreIssue, isRecord, issueId, LedgerError, readSnapshot, requireInput,
  validateDependencies, validateId, validatePriority, validateStatus,
} from './model.mjs';

function findIssueIndex(issues, id) {
  validateId(id);
  const index = issues.findIndex(issue => issue.id === id);
  if (index === -1) throw new LedgerError('NOT_FOUND', `Issue ${id} does not exist.`);
  return index;
}

export function listIssues({ issues }, filters) {
  if ('priority' in filters) validatePriority(filters.priority);
  if ('status' in filters) validateStatus(filters.status);
  if ('query' in filters) requireInput(typeof filters.query === 'string', 'Query must be a string.');
  const query = filters.query?.toLowerCase() ?? '';
  const statusById = new Map(issues.map(issue => [issue.id, issue.status]));
  return issues
    .filter(issue => (!filters.priority || issue.priority === filters.priority)
      && (!filters.status || issue.status === filters.status)
      && issue.title.toLowerCase().includes(query))
    .sort((a, b) => Number(a.id.slice(1)) - Number(b.id.slice(1)))
    .map(issue => ({
      ...issue,
      blocked: issue.dependsOn.some(id => statusById.get(id) !== 'done'),
    }));
}

export function readyIssues(snapshot) {
  const rank = { high: 0, normal: 1, low: 2 };
  // Stable sort preserves list's ascending ID order within each priority.
  return listIssues(snapshot, {})
    .filter(issue => issue.status !== 'done' && !issue.blocked)
    .sort((a, b) => rank[a.priority] - rank[b.priority]);
}

function editedIssue(original, changes) {
  requireInput(isRecord(changes), 'Issue changes must be an object.');
  requireInput(!('id' in changes) && !('blocked' in changes), 'id and blocked are read-only fields.');
  return coreIssue({ ...original, ...changes });
}

export function addIssue(snapshot, request) {
  requireInput(Number.isSafeInteger(snapshot.nextId + 1), 'Issue ID counter is exhausted.');
  const defaults = { id: issueId(snapshot.nextId), status: 'open', priority: 'normal', dependsOn: [] };
  const issue = editedIssue(defaults, request);
  validateDependencies([...snapshot.issues, issue]);
  snapshot.issues.push(issue);
  snapshot.nextId += 1;
  return issue;
}

export function updateIssue({ issues }, { id, changes }) {
  const index = findIssueIndex(issues, id);
  const issue = editedIssue(issues[index], changes);
  validateDependencies(issues.with(index, issue));
  issues[index] = issue;
  return issue;
}

export function deleteIssue({ issues }, { id }) {
  const index = findIssueIndex(issues, id);
  if (issues.some(issue => issue.dependsOn.includes(id))) {
    throw new LedgerError('REFERENCED', `Another issue depends on ${id}.`);
  }
  issues.splice(index, 1);
  return { deleted: id };
}

export function importIssues(snapshot, data) {
  const replacement = readSnapshot(data);
  Object.assign(snapshot, replacement);
  return { imported: replacement.issues.length };
}
