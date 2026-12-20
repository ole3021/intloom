import {
  DEFAULT_WEEK, STORAGE_KEY, FieldError, adjacentWeek, capacityForWeek, createRepository,
  filterTasks, validateTask, weekCsv, weekDateRange, weekMonday, weekTasks,
} from './planner.js'
import { renderCapacity } from './capacity-view.js'

const byId = id => document.getElementById(id)
const form = byId('task-form')
const fields = form.elements
const list = byId('task-list')
const weekPicker = byId('view-week')
const search = byId('search-input')
const assigneeFilter = byId('filter-assignee')
const statusFilter = byId('filter-status')
const errorBox = byId('validation-error')
const storageError = byId('storage-error')
const iconPath = './assets/icons.svg#'
const emptyTask = { title: '', assignee: 'Alex', week: DEFAULT_WEEK, estimate: '', status: 'planned' }
let selectedWeek = DEFAULT_WEEK
let tasks = []
let editingId = null
let newTaskDraft = null
let busy = false
let repository
let noticeTimer

function announce(message) {
  clearTimeout(noticeTimer)
  byId('feedback').textContent = message
  noticeTimer = setTimeout(() => { byId('feedback').textContent = '' }, 5000)
}

function storageMessage(error) {
  if (error.name === 'QuotaExceededError') return 'Device storage is full. Free some space and try again.'
  if (error.name === 'SecurityError') return 'Allow local storage in this browser to save tasks on this device.'
  return error.message || 'Device storage is unavailable. Try again.'
}

function loadRecords() {
  try {
    repository = createRepository(window.localStorage)
    tasks = repository.read()
    storageError.hidden = true
  } catch (error) {
    storageError.textContent = storageMessage(error)
    storageError.hidden = false
  }
}

function taskRow(task) {
  const row = byId('task-template').content.firstElementChild.cloneNode(true)
  row.dataset.taskId = task.id
  row.dataset.person = task.assignee
  const part = name => row.querySelector('[data-testid="' + name + '"]')
  part('task-title').textContent = task.title
  part('task-assignee').textContent = task.assignee
  row.querySelector('.mini-avatar').textContent = task.assignee[0]
  part('task-estimate').textContent = task.estimate + ' h'
  const status = part('task-status')
  status.textContent = task.status[0].toUpperCase() + task.status.slice(1)
  status.dataset.status = task.status
  for (const verb of ['Edit', 'Delete']) {
    const action = part(verb.toLowerCase() + '-task')
    action.setAttribute('aria-label', verb + ' “' + task.title + '”')
    action.title = verb + ' task'
  }
  return row
}

function renderTasks() {
  const weekly = weekTasks(tasks, selectedWeek)
  const visible = filterTasks(weekly, {
    query: search.value, assignee: assigneeFilter.value, status: statusFilter.value,
  })
  list.replaceChildren(...visible.map(taskRow))
  byId('task-count').textContent = visible.length + ' of ' + weekly.length + (weekly.length === 1 ? ' task' : ' tasks')
  byId('empty-state').hidden = visible.length > 0
  if (visible.length) return
  const emptyWeek = weekly.length === 0
  byId('empty-heading').textContent = emptyWeek ? 'No tasks for this week' : 'No matching tasks'
  byId('empty-guidance').textContent = emptyWeek
    ? 'Add your first task to start planning the week.'
    : 'Clear filters to see every task in this week.'
  byId('empty-art').hidden = !emptyWeek
  byId('no-match-icon').hidden = emptyWeek
  byId('empty-add').hidden = !emptyWeek
}

function renderWeek() {
  weekPicker.value = selectedWeek
  byId('date-range').textContent = weekDateRange(selectedWeek)
  renderCapacity(document, capacityForWeek(tasks, selectedWeek))
  renderTasks()
}

function setWeek(week) {
  if (week === selectedWeek || !weekMonday(week)) return
  // An explicit destination in a draft stays put when the user browses other weeks.
  if (editingId === null && fields.week.value === selectedWeek) fields.week.value = week
  selectedWeek = week
  renderWeek()
}

weekPicker.addEventListener('input', () => setWeek(weekPicker.value))
weekPicker.addEventListener('change', () => setWeek(weekPicker.value))
weekPicker.addEventListener('blur', () => { weekPicker.value = selectedWeek })
byId('prev-week').addEventListener('click', () => setWeek(adjacentWeek(selectedWeek, -1)))
byId('next-week').addEventListener('click', () => setWeek(adjacentWeek(selectedWeek, 1)))
search.addEventListener('input', renderTasks)
assigneeFilter.addEventListener('change', renderTasks)
statusFilter.addEventListener('change', renderTasks)
byId('clear-filters').addEventListener('click', () => {
  search.value = ''
  assigneeFilter.value = 'all'
  statusFilter.value = 'all'
  renderTasks()
})

function clearError() {
  const invalid = form.querySelector('[aria-invalid="true"]')
  if (invalid) {
    invalid.removeAttribute('aria-invalid')
    invalid.removeAttribute('aria-describedby')
  }
  errorBox.hidden = true
  errorBox.textContent = ''
}

function showError(error) {
  clearError()
  errorBox.textContent = error instanceof FieldError ? error.message : storageMessage(error)
  errorBox.hidden = false
  if (error instanceof FieldError) {
    const field = fields.namedItem(error.field)
    field.setAttribute('aria-invalid', 'true')
    field.setAttribute('aria-describedby', 'validation-error')
    field.focus()
  }
}

function setEditorMode(id) {
  editingId = id
  const editing = id !== null
  byId('editor-heading').textContent = editing ? 'Edit task' : 'Add task'
  byId('save-task').querySelector('span').textContent = editing ? 'Save changes' : 'Add task'
  byId('save-icon').setAttribute('href', iconPath + (editing ? 'check' : 'plus'))
  byId('cancel-edit').hidden = !editing
  byId('mobile-add').querySelector('span').textContent = editing ? 'Edit task' : 'Add task'
  byId('empty-add').querySelector('span').textContent = editing ? 'Continue editing' : 'Add a task'
  clearError()
}

function fillEditor(values) {
  for (const name of Object.keys(emptyTask)) fields.namedItem(name).value = values[name]
}

function resetEditor() {
  fillEditor(newTaskDraft ?? { ...emptyTask, week: selectedWeek })
  newTaskDraft = null
  setEditorMode(null)
}

function focusEditor() {
  form.closest('section').scrollIntoView({ block: 'nearest' })
  fields.namedItem('title').focus()
}

function openEditor(task) {
  if (editingId === null) {
    const draft = Object.fromEntries(new FormData(form))
    const defaults = { ...emptyTask, week: selectedWeek }
    if (Object.keys(emptyTask).some(name => draft[name] !== defaults[name])) newTaskDraft = draft
  }
  setEditorMode(task.id)
  fillEditor(task)
  focusEditor()
}

function focusTask(id) {
  const row = [...list.children].find(element => element.dataset.taskId === id)
  const target = row?.querySelector('[data-testid="edit-task"]') || byId('tasks-heading')
  target.focus()
}

byId('empty-add').addEventListener('click', focusEditor)
byId('mobile-add').addEventListener('click', focusEditor)
byId('cancel-edit').addEventListener('click', () => {
  const id = editingId
  resetEditor()
  focusTask(id)
})
form.addEventListener('input', event => {
  if (event.target.getAttribute('aria-invalid') === 'true') clearError()
})

// Serialize writes from open Weekcraft tabs on browsers with Web Locks.
async function persist(change) {
  if (!repository) repository = createRepository(window.localStorage)
  const write = () => change(repository)
  tasks = navigator.locks ? await navigator.locks.request(STORAGE_KEY, write) : write()
  storageError.hidden = true
  renderWeek()
}

form.addEventListener('submit', async event => {
  event.preventDefault()
  if (busy) return
  busy = true
  try {
    const values = validateTask(Object.fromEntries(new FormData(form)))
    const id = editingId
    await persist(store => store.save(values, id))
    if (editingId === id) resetEditor()
    announce((id === null ? 'Added' : 'Updated') + ' “' + values.title + '” in ' + values.week + '.')
  } catch (error) {
    showError(error)
  } finally {
    busy = false
  }
})

list.addEventListener('click', async event => {
  const button = event.target.closest('button')
  if (!button || busy) return
  const row = button.closest('[data-task-id]')
  const task = tasks.find(candidate => candidate.id === row.dataset.taskId)
  if (!task) return
  if (button.dataset.testid === 'edit-task') {
    openEditor(task)
    return
  }
  if (!window.confirm('Delete “' + task.title + '” from ' + task.week + '?')) return
  const nextId = (row.nextElementSibling || row.previousElementSibling)?.dataset.taskId
  busy = true
  try {
    await persist(store => store.remove(task.id))
    if (editingId === task.id) resetEditor()
    focusTask(nextId)
    announce('Deleted “' + task.title + '” from ' + task.week + '.')
  } catch (error) {
    storageError.textContent = storageMessage(error)
    storageError.hidden = false
  } finally {
    busy = false
  }
})

byId('export-csv').addEventListener('click', () => {
  const file = new Blob([weekCsv(tasks, selectedWeek)], { type: 'text/csv;charset=utf-8' })
  const url = URL.createObjectURL(file)
  const link = document.createElement('a')
  link.href = url
  link.download = 'weekcraft-' + selectedWeek + '.csv'
  document.body.append(link)
  link.click()
  link.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
})
window.addEventListener('storage', event => {
  if (event.key !== STORAGE_KEY && event.key !== null) return
  loadRecords()
  renderWeek()
})

loadRecords()
resetEditor()
renderWeek()
