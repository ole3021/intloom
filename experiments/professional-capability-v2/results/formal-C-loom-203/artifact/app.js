import {
  DEFAULT_WEEK, STORAGE_KEY, FieldError, capacityForWeek, deleteTask, exportWeekCsv,
  filterTasks, loadTasks, saveTask, tasksInWeek, validateTask, weekStart
} from './planner.js'

const byId = id => document.getElementById(id)
const form = byId('task-form')
const fields = form.elements
const dateFormat = new Intl.DateTimeFormat('en-US', { month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC' })
let selectedWeek = DEFAULT_WEEK
let tasks = []
let editingId = null
let pendingAddDraft = null
let noticeTimer

function announce(message, issue = false) {
  clearTimeout(noticeTimer)
  const notice = byId('notice')
  notice.classList.toggle('issue', issue)
  notice.textContent = message
  if (!issue) noticeTimer = setTimeout(() => { notice.textContent = '' }, 5200)
}

function storageStatus(available) {
  byId('storage-state').classList.toggle('issue', !available)
  byId('storage-label').textContent = available ? 'Local storage' : 'Storage needs attention'
}

function storageMessage(error) {
  if (error.name === 'QuotaExceededError') return 'Device storage is full. Free up space and try again.'
  if (error.name === 'SecurityError') return 'Allow site storage in your browser, then try again.'
  return error.message || 'Check your browser’s site storage and try again.'
}

function readStorage() {
  try {
    tasks = loadTasks(window.localStorage)
    storageStatus(true)
  } catch (error) {
    storageStatus(false)
    announce(storageMessage(error), true)
  }
}

function makeElement(templateId) {
  return byId(templateId).content.firstElementChild.cloneNode(true)
}

function renderCapacity(weekTasks) {
  const { people, load, capacity, remaining, overloaded } = capacityForWeek(weekTasks)
  const team = byId('team-capacity')
  Object.assign(team.dataset, { load, capacity, overloaded })
  byId('team-load').textContent = load
  byId('team-limit').textContent = capacity
  byId('team-availability').textContent = overloaded ? `${String(remaining).slice(1)} h over capacity`
    : remaining === 0 ? 'At capacity' : `${remaining} h available`
  byId('people').replaceChildren(...people.map(person => {
    const row = makeElement('person-template')
    Object.assign(row.dataset, {
      testid: 'capacity-' + person.name, person: person.name,
      load: person.load, capacity: person.capacity, overloaded: person.overloaded
    })
    row.querySelector('.avatar').textContent = person.name[0]
    row.querySelector('.person-name').textContent = person.name
    row.querySelector('.person-hours').textContent = `${person.load} / ${person.capacity} h`
    row.querySelector('.meter > span').style.width = Math.min(100, person.load / person.capacity * 100) + '%'
    row.querySelector('.person-state').textContent = person.overloaded ? `${String(person.remaining).slice(1)} h over`
      : person.remaining === 0 ? 'At capacity' : `${person.remaining} h free`
    return row
  }))
}

function taskCard(task) {
  const card = makeElement('task-template')
  Object.assign(card.dataset, { taskId: task.id, person: task.assignee, editing: editingId === task.id })
  const part = name => card.querySelector(`[data-testid="${name}"]`)
  part('task-title').textContent = task.title
  part('task-assignee').textContent = task.assignee
  part('task-estimate').textContent = task.estimate + ' h'
  part('task-status').textContent = task.status[0].toUpperCase() + task.status.slice(1)
  part('task-status').dataset.status = task.status
  const edit = part('edit-task')
  edit.setAttribute('aria-label', 'Edit ' + task.title)
  edit.addEventListener('click', () => startEdit(task))
  const remove = part('delete-task')
  remove.title = 'Delete ' + task.title
  remove.setAttribute('aria-label', remove.title)
  remove.addEventListener('click', () => removeTask(task))
  return card
}

function renderRegister(weekTasks = tasksInWeek(tasks, selectedWeek)) {
  const visible = filterTasks(weekTasks, {
    search: byId('search-input').value, assignee: byId('filter-assignee').value, status: byId('filter-status').value
  })
  byId('task-count').replaceChildren(String(visible.length))
  const countDescription = document.createElement('span')
  countDescription.className = 'sr-only'
  countDescription.textContent = visible.length === 1 ? ' visible task' : ' visible tasks'
  byId('task-count').append(countDescription)
  byId('tasks').replaceChildren(...visible.map(taskCard))
  byId('empty-state').hidden = visible.length > 0
  const filtered = weekTasks.length > 0 && visible.length === 0
  byId('empty-heading').textContent = filtered ? 'No tasks match these filters' : 'No tasks this week'
  byId('empty-help').textContent = filtered ? 'Clear filters to see all tasks for this week.' : 'Add your first task to start planning the week.'
  byId('empty-action').hidden = filtered
  const linkText = editingId === null ? 'Add a task ' : 'Continue editing '
  for (const link of document.querySelectorAll('.jump-link')) link.firstChild.textContent = linkText
}

function renderWeek() {
  const monday = weekStart(selectedWeek)
  const sunday = new Date(monday)
  sunday.setUTCDate(sunday.getUTCDate() + 6)
  byId('week-range').textContent = dateFormat.formatRange(monday, sunday)
  const weekTasks = tasksInWeek(tasks, selectedWeek)
  renderCapacity(weekTasks)
  renderRegister(weekTasks)
}

function clearError() {
  const message = byId('validation-error')
  message.hidden = true
  message.textContent = ''
  for (const field of form.querySelectorAll('[aria-invalid]')) {
    field.removeAttribute('aria-invalid')
    field.removeAttribute('aria-describedby')
  }
}

function showError(text, field) {
  clearError()
  const message = byId('validation-error')
  message.textContent = text
  message.hidden = false
  if (field) {
    field.setAttribute('aria-invalid', 'true')
    field.setAttribute('aria-describedby', message.id)
    field.focus()
  }
}

function editorMode(id) {
  editingId = id
  const editing = id !== null
  byId('editor-heading').textContent = editing ? 'Edit task' : 'Add task'
  byId('save-label').textContent = editing ? 'Save changes' : 'Add task'
  byId('editor-glyph').setAttribute('href', editing ? './icons.svg#edit' : './icons.svg#add-page')
  byId('save-glyph').setAttribute('href', editing ? './icons.svg#check' : './icons.svg#plus')
  byId('cancel-edit').hidden = !editing
  clearError()
}

function updateTitleCount() {
  const count = [...fields.title.value.trim()].length
  byId('title-count').textContent = count + ' / 120'
  byId('title-count').classList.toggle('over-limit', count > 120)
}

function hasAddDraft() {
  return fields.title.value !== '' || fields.estimate.value !== '' || fields.week.value !== selectedWeek ||
    fields.assignee.value !== 'Alex' || fields.status.value !== 'planned'
}

function fillEditor(values) {
  for (const name of ['title', 'assignee', 'estimate', 'week', 'status']) fields[name].value = values[name]
}

function resetEditor() {
  form.reset()
  fields.week.value = selectedWeek
  if (pendingAddDraft !== null) {
    fillEditor(pendingAddDraft)
    pendingAddDraft = null
  }
  updateTitleCount()
  editorMode(null)
}

function startEdit(task) {
  if (editingId === task.id) {
    fields.title.focus()
    return
  }
  if (editingId === null && hasAddDraft()) pendingAddDraft = Object.fromEntries(new FormData(form))
  editorMode(task.id)
  fillEditor(task)
  updateTitleCount()
  renderRegister()
  fields.title.focus()
}

function removeTask(task) {
  if (!window.confirm(`Delete “${task.title}” from ${task.week}?`)) return
  try {
    tasks = deleteTask(window.localStorage, task.id)
  } catch (error) {
    storageStatus(false)
    announce('Could not delete the task. ' + storageMessage(error), true)
    return
  }
  if (editingId === task.id) resetEditor()
  storageStatus(true)
  renderWeek()
  announce(`Deleted “${task.title}” from ${task.week}.`)
  byId('search-input').focus()
}

form.addEventListener('submit', event => {
  event.preventDefault()
  clearError()
  try {
    const { tasks: updated, task } = saveTask(window.localStorage, Object.fromEntries(new FormData(form)), editingId)
    const verb = editingId === null ? 'Added' : 'Updated'
    tasks = updated
    resetEditor()
    renderWeek()
    storageStatus(true)
    announce(`${verb} “${task.title}” for ${task.week}.`)
    fields.title.focus()
  } catch (error) {
    if (error instanceof FieldError) {
      showError(error.message, fields[error.field])
    } else {
      storageStatus(false)
      showError('Could not save the task. ' + storageMessage(error))
    }
  }
})

form.addEventListener('invalid', event => {
  event.preventDefault()
  try {
    validateTask(Object.fromEntries(new FormData(form)))
  } catch (error) {
    showError(error.message, fields[error.field])
  }
}, true)

form.addEventListener('input', event => {
  if (event.target === fields.title) updateTitleCount()
  if (event.target.hasAttribute('aria-invalid')) clearError()
})

byId('cancel-edit').addEventListener('click', () => {
  const id = editingId
  resetEditor()
  renderRegister()
  const card = [...byId('tasks').children].find(element => element.dataset.taskId === id)
  const target = card?.querySelector('[data-testid="edit-task"]') ?? byId('search-input')
  target.focus()
})

byId('view-week').addEventListener('change', event => {
  const week = event.target.value
  if (!weekStart(week)) {
    event.target.value = selectedWeek
    announce('Choose a valid viewing week.')
    return
  }
  const fresh = editingId === null && !hasAddDraft()
  selectedWeek = week
  if (fresh) fields.week.value = week
  renderWeek()
})

byId('search-input').addEventListener('input', () => renderRegister())
for (const id of ['filter-assignee', 'filter-status']) byId(id).addEventListener('change', () => renderRegister())
byId('clear-filters').addEventListener('click', () => {
  byId('search-input').value = ''
  byId('filter-assignee').value = 'all'
  byId('filter-status').value = 'all'
  renderRegister()
})
for (const link of document.querySelectorAll('.jump-link')) {
  link.addEventListener('click', event => {
    event.preventDefault()
    fields.title.focus()
  })
}

byId('export-csv').addEventListener('click', () => {
  const csv = exportWeekCsv(tasks, selectedWeek)
  const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }))
  const link = document.createElement('a')
  link.href = url
  link.download = `weekcraft-${selectedWeek}.csv`
  document.body.append(link)
  link.click()
  link.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1500)
  announce(`Exported the task register for ${selectedWeek}.`)
})

window.addEventListener('storage', event => {
  if (event.key === STORAGE_KEY || event.key === null) {
    readStorage()
    renderWeek()
  }
})

readStorage()
resetEditor()
renderWeek()
