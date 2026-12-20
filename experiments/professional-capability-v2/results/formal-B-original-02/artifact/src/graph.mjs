import { LedgerError } from './validation.mjs'

export function indexIssues(issues) {
  return new Map(issues.map(issue => [issue.id, issue]))
}

export function isBlocked(issue, byId) {
  return issue.dependsOn.some(id => byId.get(id).status !== 'done')
}

export function validateGraph(issues) {
  const byId = indexIssues(issues)
  const incoming = new Map()
  for (const issue of issues) {
    for (const id of issue.dependsOn) {
      if (!byId.has(id)) throw new LedgerError('NOT_FOUND', 'Dependency ' + id + ' does not exist.')
      incoming.set(id, (incoming.get(id) ?? 0) + 1)
    }
  }

  // Peel off unreferenced issues. A cycle retains an incoming reference on every member.
  const ready = issues.filter(issue => !incoming.has(issue.id))
  let visited = 0
  while (ready.length) {
    const issue = ready.pop()
    visited++
    for (const id of issue.dependsOn) {
      const count = incoming.get(id) - 1
      incoming.set(id, count)
      if (count === 0) ready.push(byId.get(id))
    }
  }
  if (visited !== issues.length) throw new LedgerError('DEPENDENCY_CYCLE', 'Dependencies form a cycle.')

  for (const issue of issues) {
    if (issue.status === 'done' && isBlocked(issue, byId)) {
      throw new LedgerError('BLOCKED', 'Completed issue ' + issue.id + ' has an unfinished dependency.')
    }
  }
}
