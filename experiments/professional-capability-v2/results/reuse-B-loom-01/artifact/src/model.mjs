export class LedgerError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

export function requireInput(condition, message) {
  if (!condition) throw new LedgerError('INVALID_INPUT', message);
}

export function isRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

export function issueId(number) {
  return 'I' + String(number).padStart(4, '0');
}

export function validateId(id) {
  requireInput(typeof id === 'string', 'Issue ID must be a string.');
  const number = Number(id.slice(1));
  requireInput(Number.isSafeInteger(number) && number > 0 && id === issueId(number),
    'Expected an issue ID such as I0001.');
}

export function validateStatus(value) {
  requireInput(['open', 'in_progress', 'done'].includes(value), 'Unknown issue status.');
}

export function validatePriority(value) {
  requireInput(['low', 'normal', 'high'].includes(value), 'Unknown issue priority.');
}

export function coreIssue({ id, title, status, priority, dependsOn }) {
  validateId(id);
  requireInput(typeof title === 'string', 'Title must be a string.');
  title = title.trim();
  requireInput(title.length > 0 && [...title].length <= 120, 'Title must contain 1 to 120 characters.');
  validateStatus(status);
  validatePriority(priority);
  requireInput(Array.isArray(dependsOn), 'dependsOn must be an array of issue IDs.');
  for (const dependency of dependsOn) validateId(dependency);
  requireInput(new Set(dependsOn).size === dependsOn.length, 'Dependency IDs must be unique.');
  return { id, title, status, priority, dependsOn };
}

export function validateDependencies(issues) {
  const nodes = new Map(issues.map(issue => [issue.id, {
    issue, remaining: issue.dependsOn.length, dependents: [],
  }]));
  const available = [];
  let unfinishedDependency;
  for (const node of nodes.values()) {
    if (node.remaining === 0) available.push(node);
    for (const id of node.issue.dependsOn) {
      const dependency = nodes.get(id);
      if (!dependency) throw new LedgerError('NOT_FOUND', `Dependency ${id} does not exist.`);
      dependency.dependents.push(node);
      if (node.issue.status === 'done' && dependency.issue.status !== 'done') {
        unfinishedDependency = id;
      }
    }
  }

  // Removing prerequisites in topological order also handles deep, imported graphs.
  let visited = 0;
  while (available.length > 0) {
    const node = available.pop();
    visited++;
    for (const dependent of node.dependents) {
      dependent.remaining--;
      if (dependent.remaining === 0) available.push(dependent);
    }
  }
  if (visited !== issues.length) {
    throw new LedgerError('DEPENDENCY_CYCLE', 'The issue dependencies contain a cycle.');
  }
  if (unfinishedDependency) {
    throw new LedgerError('BLOCKED', `A completed issue depends on unfinished ${unfinishedDependency}.`);
  }
}

export function readSnapshot(value) {
  requireInput(isRecord(value) && value.version === 1 && Array.isArray(value.issues),
    'Expected a version 1 issue store.');
  requireInput(Number.isSafeInteger(value.nextId) && value.nextId > 0, 'Invalid nextId.');
  const ids = new Set();
  const issues = value.issues.map(record => {
    requireInput(isRecord(record), 'Each issue must be an object.');
    const issue = coreIssue(record);
    requireInput(issue.title === record.title, 'Stored issue titles must be trimmed.');
    requireInput(!ids.has(issue.id), 'Duplicate issue ID.');
    requireInput(Number(issue.id.slice(1)) < value.nextId, 'nextId must exceed all issue IDs.');
    ids.add(issue.id);
    return issue;
  });
  validateDependencies(issues);
  return { version: 1, nextId: value.nextId, issues };
}
