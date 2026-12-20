import { indexIssues, isBlocked, validateGraph } from './graph.mjs'
import { checkPriority, checkStatus, formatId, idNumber, isObject, issueFields, LedgerError, requireInput } from './validation.mjs'

function targetIndex(state, id) {
  idNumber(id)
  const index = state.issues.findIndex(issue => issue.id === id)
  if (index === -1) throw new LedgerError('NOT_FOUND', 'Issue ' + id + ' does not exist.')
  return index
}

export function add(state, request) {
  const id = formatId(state.nextId)
  const fields = issueFields({ status: 'open', priority: 'normal', dependsOn: [], ...request })
  const issue = { id, ...fields }
  state.issues.push(issue)
  validateGraph(state.issues)
  state.nextId++
  return issue
}

export function update(state, { id, changes }) {
  requireInput(isObject(changes), 'Expected changes to be an object.')
  const index = targetIndex(state, id)
  const issue = { id, ...issueFields({ ...state.issues[index], ...changes }) }
  state.issues[index] = issue
  validateGraph(state.issues)
  return issue
}

export function remove(state, { id }) {
  const index = targetIndex(state, id)
  const dependent = state.issues.find(issue => issue.dependsOn.includes(id))
  if (dependent) throw new LedgerError('REFERENCED', 'Issue ' + dependent.id + ' depends on ' + id + '.')
  state.issues.splice(index, 1)
  return { deleted: id }
}

function searchText(text) {
  // Fold final sigma and multi-letter cases like ß. Dotless ı has its own case-fold class.
  return text.toLowerCase().replace(/[^ı]+/gu, part => part.toUpperCase())
}

export function list(state, { status, priority, query = '' }) {
  if (status !== undefined) checkStatus(status)
  if (priority !== undefined) checkPriority(priority)
  requireInput(typeof query === 'string', 'Expected query to be a string.')
  const needle = searchText(query)
  const byId = indexIssues(state.issues)
  return state.issues
    .filter(issue => (status === undefined || issue.status === status)
      && (priority === undefined || issue.priority === priority)
      && searchText(issue.title).includes(needle))
    .sort((a, b) => a.id.length - b.id.length || a.id.localeCompare(b.id))
    .map(issue => ({ ...issue, blocked: isBlocked(issue, byId) }))
}
