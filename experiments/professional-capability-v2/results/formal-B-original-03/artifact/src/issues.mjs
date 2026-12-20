import { invalid, isObject, LedgerError } from './errors.mjs'

const statuses = new Set(['open', 'in_progress', 'done'])
const priorities = new Set(['low', 'normal', 'high'])
const maxTitleLength = 120

function formatId(number) {
  return 'I' + String(number).padStart(4, '0')
}

function validateId(id) {
  if (typeof id !== 'string') invalid('Issue IDs must be strings.')
  const number = Number(id.slice(1))
  if (!Number.isSafeInteger(number) || number < 1 || id !== formatId(number)) {
    invalid('Expected an issue ID such as I0001.')
  }
}

function validateStatus(status) {
  if (!statuses.has(status)) invalid('Expected status open, in_progress or done.')
}

function validatePriority(priority) {
  if (!priorities.has(priority)) invalid('Expected priority low, normal or high.')
}

export function coreIssue(fields) {
  const { id, status, priority, dependsOn } = fields
  validateId(id)
  if (typeof fields.title !== 'string') invalid('A title string is required.')
  const title = fields.title.trim()
  if (!title || [...title].length > maxTitleLength) invalid(`Titles must have 1–${maxTitleLength} characters after trimming.`)
  validateStatus(status)
  validatePriority(priority)
  if (!Array.isArray(dependsOn)) invalid('dependsOn must be an array.')
  for (const dependency of dependsOn) validateId(dependency)
  if (new Set(dependsOn).size !== dependsOn.length) invalid('Duplicate dependency ID.')
  return { id, title, status, priority, dependsOn }
}

function indexIssues(issues) {
  return new Map(issues.map(issue => [issue.id, issue]))
}

function isBlocked(issue, byId) {
  return issue.dependsOn.some(id => byId.get(id).status !== 'done')
}

export function validateGraph(issues) {
  const byId = indexIssues(issues)
  const dependentCounts = new Map()
  for (const issue of issues) {
    for (const id of issue.dependsOn) {
      if (!byId.has(id)) throw new LedgerError('NOT_FOUND', issue.id + ' depends on missing issue ' + id + '.')
      dependentCounts.set(id, (dependentCounts.get(id) ?? 0) + 1)
    }
  }

  // Remove issues with no remaining dependents. A cycle can never be removed this way.
  const ready = issues.filter(issue => !dependentCounts.has(issue.id))
  let remaining = issues.length
  while (ready.length) {
    const issue = ready.pop()
    remaining--
    for (const id of issue.dependsOn) {
      const count = dependentCounts.get(id) - 1
      dependentCounts.set(id, count)
      if (count === 0) ready.push(byId.get(id))
    }
  }
  if (remaining) throw new LedgerError('DEPENDENCY_CYCLE', 'The issues contain a dependency cycle.')

  for (const issue of issues) {
    if (issue.status === 'done' && isBlocked(issue, byId)) {
      throw new LedgerError('BLOCKED', issue.id + ' requires all its dependencies to be done.')
    }
  }
}

export function listIssues(state, filters) {
  const { status, priority, query } = filters
  if (status !== undefined) validateStatus(status)
  if (priority !== undefined) validatePriority(priority)
  if (query !== undefined && typeof query !== 'string') invalid('query must be a string.')
  const substring = query?.toLowerCase() ?? ''
  // Lowercasing a Unicode code point uses at most two UTF-16 code units.
  if (substring.length > 2 * maxTitleLength) return []
  // Unicode case folding also matches contextual forms such as Greek ς and σ.
  const pattern = new RegExp(RegExp.escape(substring), 'iu')
  const byId = indexIssues(state.issues)
  return state.issues
    .filter(issue => (status === undefined || issue.status === status)
      && (priority === undefined || issue.priority === priority)
      && pattern.test(issue.title.toLowerCase()))
    .sort((a, b) => Number(a.id.slice(1)) - Number(b.id.slice(1)))
    .map(issue => ({ ...issue, blocked: isBlocked(issue, byId) }))
}

export function mutateIssues(state, request) {
  if (request.action === 'add') {
    if (!Number.isSafeInteger(state.nextId + 1)) invalid('The issue ID counter is exhausted.')
    const issue = coreIssue({
      status: 'open', priority: 'normal', dependsOn: [], ...request, id: formatId(state.nextId)
    })
    state.issues.push(issue)
    validateGraph(state.issues)
    state.nextId++
    return issue
  }

  validateId(request.id)
  const index = state.issues.findIndex(issue => issue.id === request.id)
  if (index === -1) throw new LedgerError('NOT_FOUND', 'No issue with ID ' + request.id + '.')
  if (request.action === 'delete') {
    if (state.issues.some(issue => issue.dependsOn.includes(request.id))) {
      throw new LedgerError('REFERENCED', 'Another issue depends on ' + request.id + '.')
    }
    state.issues.splice(index, 1)
    return { deleted: request.id }
  }
  if (!isObject(request.changes)) invalid('changes must be an object.')
  const issue = coreIssue({ ...state.issues[index], ...request.changes, id: request.id })
  state.issues[index] = issue
  validateGraph(state.issues)
  return issue
}
