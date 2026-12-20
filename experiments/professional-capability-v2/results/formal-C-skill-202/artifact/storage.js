import { validateTask } from './planner.js';

export const STORAGE_KEY = 'weekcraft.tasks.v1';

export function readTasks(storage) {
  const raw = storage.getItem(STORAGE_KEY);
  if (raw === null) return [];
  try {
    const records = JSON.parse(raw);
    const ids = new Set();
    return records.map(record => {
      if (typeof record.id !== 'string' || !record.id || ids.has(record.id)) throw new Error();
      ids.add(record.id);
      return { id: record.id, ...validateTask(record) };
    });
  } catch {
    throw new Error('The saved task data could not be read. Your stored copy has been preserved.');
  }
}

function createId() {
  if (globalThis.crypto.randomUUID) return crypto.randomUUID();
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), byte => byte.toString(16).padStart(2, '0')).join('');
}

function findTaskIndex(tasks, id) {
  const index = tasks.findIndex(task => task.id === id);
  if (index === -1) throw new Error('This task was removed in another tab.');
  return index;
}

export function saveTask(storage, draft, id = null) {
  const fields = validateTask(draft);
  const tasks = readTasks(storage);
  const task = { id: id ?? createId(), ...fields };
  if (id === null) tasks.push(task);
  else tasks[findTaskIndex(tasks, id)] = task;
  storage.setItem(STORAGE_KEY, JSON.stringify(tasks));
  return { tasks, task };
}

export function deleteTask(storage, id) {
  const tasks = readTasks(storage);
  tasks.splice(findTaskIndex(tasks, id), 1);
  storage.setItem(STORAGE_KEY, JSON.stringify(tasks));
  return tasks;
}
