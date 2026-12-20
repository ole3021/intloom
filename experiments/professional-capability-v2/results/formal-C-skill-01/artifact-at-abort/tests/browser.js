import { STORAGE_KEY } from '../planner.js';

const frame = document.getElementById('planner');
const runButton = document.getElementById('run');
const result = document.getElementById('result');

async function run(report) {
  const win = frame.contentWindow;
  const find = (id, scope = win.document) => scope.querySelector('[data-testid="' + id + '"]');
  const cards = () => [...win.document.querySelectorAll('[data-testid="task-card"]')];
  const records = () => JSON.parse(win.localStorage.getItem(STORAGE_KEY) || '[]');
  const pause = () => new Promise(resolve => setTimeout(resolve, 15));
  let checks = 0;
  function check(value, message) {
    if (!value) throw new Error(message);
    checks++;
  }
  async function until(read, message) {
    const end = Date.now() + 3500;
    while (!read() && Date.now() < end) await pause();
    check(read(), message);
  }
  async function reload() {
    const loaded = new Promise(resolve => frame.addEventListener('load', resolve, { once: true }));
    win.location.reload();
    await loaded;
    await until(() => find('capacity-Alex'), 'Capacity rendered on reload');
  }
  function set(name, value, event = 'input') {
    const field = find(name);
    field.value = value;
    field.dispatchEvent(new win.Event(event, { bubbles: true }));
  }
  function draft(title, estimate, assignee = 'Alex', status = 'planned', week = '2026-W50') {
    set('title-input', title);
    set('estimate-input', estimate);
    set('assignee-input', assignee, 'change');
    set('status-input', status, 'change');
    set('week-input', week, 'change');
  }
  async function add(...values) {
    const before = records().length;
    draft(...values);
    find('save-task').click();
    await until(() => records().length === before + 1, 'Saved ' + values[0]);
    return records().at(-1).id;
  }
  function card(id) { return cards().find(element => element.dataset.taskId === id); }
  function load(name, booked, capacity, overloaded) {
    const element = find('capacity-' + name);
    check(element.dataset.load === booked && element.dataset.capacity === capacity &&
      element.dataset.overloaded === overloaded, name + ' expected ' + booked + ' / ' + capacity);
  }
  const openView = week => set('view-week', week, 'change');
  async function exported() {
    let download;
    let content;
    function readDownload(event) {
      const anchor = event.target.closest('a[download]');
      if (!anchor) return;
      event.preventDefault();
      download = anchor.getAttribute('download');
      content = win.fetch(anchor.href).then(response => response.text());
    }
    win.document.addEventListener('click', readDownload);
    try { find('export-csv').click(); }
    finally { win.document.removeEventListener('click', readDownload); }
    check(download === 'weekcraft-' + find('view-week').value + '.csv', 'CSV download name');
    return await content;
  }

  await until(() => find('capacity-Alex'), 'Planner finished loading');
  if (win.localStorage.getItem(STORAGE_KEY) !== null) throw new Error('Use a fresh test origin; existing task storage was found.');
  const singletons = ['task-form', 'title-input', 'assignee-input', 'week-input', 'estimate-input',
    'status-input', 'save-task', 'cancel-edit', 'view-week', 'search-input', 'filter-assignee',
    'filter-status', 'clear-filters', 'capacity-Alex', 'capacity-Mei', 'capacity-Sam',
    'team-capacity', 'export-csv', 'validation-error'];
  for (const name of singletons) {
    check(win.document.querySelectorAll('[data-testid="' + name + '"]').length === 1, 'Unique hook ' + name);
  }
  for (const [name, values] of [
    ['assignee-input', 'Alex,Mei,Sam'], ['filter-assignee', 'all,Alex,Mei,Sam'],
    ['status-input', 'planned,active,done'], ['filter-status', 'all,planned,active,done'],
  ]) {
    check(find(name).tagName === 'SELECT' && [...find(name).options].map(opt => opt.value).join(',') === values, 'Native choices in ' + name);
  }
  for (const [name, type] of [['view-week', 'week'], ['week-input', 'week'], ['estimate-input', 'number']]) {
    check(find(name).getAttribute('type') === type && find(name).labels.length > 0, 'Labeled ' + type + ' control ' + name);
  }
  check(find('view-week').value === '2026-W50' && cards().length === 0, 'Fresh W50 and empty list');
  check(!win.document.getElementById('empty').hidden, 'Empty guidance visible');
  const mark = win.document.querySelector('.brand-mark');
  check(mark instanceof win.SVGSVGElement && mark.querySelector('path')?.getTotalLength() > 0,
    'Header contains the inline brand artwork');
  const bounds = mark.getBoundingClientRect();
  const markSize = win.matchMedia('(max-width: 620px)').matches ? 30 : 35;
  check(bounds.width === markSize && bounds.height === markSize && bounds.left >= 0 &&
    bounds.right <= win.innerWidth, 'Full header mark fits the viewport');
  report('Viewport ' + win.innerWidth + ' px, header mark ' + bounds.width + ' × ' + bounds.height + ' px');
  load('Alex', '0', '24', 'false');
  load('Mei', '0', '20', 'false');
  load('Sam', '0', '16', 'false');
  find('clear-filters').click();
  const firstWeek = find('view-week').value;
  draft('Check copy', 26, 'Alex', 'active', firstWeek);
  const submitted = Object.fromEntries(new win.FormData(find('task-form')));
  report('First save on ' + win.location.origin + ': ' + JSON.stringify(submitted));
  find('save-task').click();
  await until(() => cards().length || !find('validation-error').hidden,
    'First submission produced neither a card nor a visible error');
  check(find('validation-error').hidden, 'First submission rejected: ' + find('validation-error').textContent);
  const firstId = cards()[0].dataset.taskId;
  function verifyFirst(stage) {
    const alex = find('capacity-Alex');
    report(stage + ': ' + cards().length + ' card(s), ID ' + cards()[0]?.dataset.taskId +
      ', Alex ' + alex.dataset.load + '/' + alex.dataset.capacity + ' h, overloaded=' + alex.dataset.overloaded);
    check(firstId && cards().length === 1 && card(firstId), stage + ' shows the same first task');
    const record = records()[0];
    check(records().length === 1 && record.id === firstId && record.title === submitted.title &&
      record.estimate === 26 && record.assignee === 'Alex' && record.status === 'active' &&
      record.week === firstWeek, stage + ' persisted all five submitted values');
    load('Alex', '26', '24', 'true');
    check(alex.textContent.includes('2 h over capacity'), stage + ' shows the excess hours');
  }
  verifyFirst('After save');
  await reload();
  verifyFirst('After reload');
  await remove(firstId);
  for (const [title, hours, field] of [['  ', 1, 'title'], ['x'.repeat(121), 1, 'title'],
    ['Invalid estimate', '', 'estimate'], ['Invalid estimate', 0, 'estimate'],
    ['Invalid estimate', -1, 'estimate'], ['Invalid estimate', 80.1, 'estimate']]) {
    draft(title, hours);
    find('save-task').click();
    check(!find('validation-error').hidden && records().length === 0, 'Rejected invalid ' + field);
    check(win.document.activeElement === find(field + '-input'), 'Focus on invalid ' + field);
  }
  const long = await add('  ' + 'x'.repeat(120) + '  ', 80);
  check(find('task-title', card(long)).textContent.length === 120, 'Trimmed 120-character title');
  check(win.document.documentElement.scrollWidth <= win.innerWidth, 'Long title fits viewport');
  async function remove(id) {
    win.confirm = () => true;
    find('delete-task', card(id)).click();
    await until(() => !card(id), 'Deleted ' + id);
  }
  await remove(long);
  draft('Recoverable draft', 2);
  const originalSetItem = win.Storage.prototype.setItem;
  try {
    win.Storage.prototype.setItem = () => { throw new win.DOMException('Full', 'QuotaExceededError'); };
    find('save-task').click();
    await until(() => !find('validation-error').hidden, 'Storage failure is visible');
    check(records().length === 0 && find('title-input').value === 'Recoverable draft', 'Failed write kept draft and data');
  } finally { win.Storage.prototype.setItem = originalSetItem; }

  const a = await add('Prepare the weekly brief', 24);
  const b = await add('Prepare the weekly brief', 0.5, 'Alex', 'active');
  const multi = 'Review, "copy"\nwith design';
  const c = await add(multi, 8, 'Mei', 'done');
  const d = await add('Review final proofs', 16, 'Sam', 'active');
  const e = await add('Prepare next week', 6, 'Mei', 'planned', '2026-W51');
  await reload();
  check(cards().length === 4 && card(a) && card(b) && a !== b && !card(e), 'Duplicate-title IDs and week survive reload');
  load('Alex', '24.5', '24', 'true');
  load('Mei', '0', '20', 'false');
  load('Sam', '16', '16', 'false');
  check(find('capacity-Alex').textContent.includes('0.5 h over capacity'), 'Overload is readable');
  check(find('capacity-Sam').textContent.includes('At capacity'), 'At-capacity state is readable');
  check(find('team-capacity').dataset.load === '40.5' && find('team-capacity').dataset.capacity === '60', 'Whole-team hours');
  set('search-input', 'rEvIeW');
  set('filter-assignee', 'Mei', 'change');
  set('filter-status', 'done', 'change');
  check(cards().length === 1 && card(c), 'Combined filters select only Mei’s review');
  const csv = await exported();
  const expected = [
    'id,title,assignee,week,estimate,status',
    a + ',Prepare the weekly brief,Alex,2026-W50,24,planned',
    b + ',Prepare the weekly brief,Alex,2026-W50,0.5,active',
    c + ',"Review, ""copy""\nwith design",Mei,2026-W50,8,done',
    d + ',Review final proofs,Sam,2026-W50,16,active',
  ].join('\r\n');
  check(csv === expected, 'Filtered export contains all four correctly escaped W50 records');
  set('filter-status', 'active', 'change');
  check(cards().length === 0 && win.document.getElementById('empty-title').textContent === 'No matching tasks', 'No-match state');
  load('Alex', '24.5', '24', 'true');
  find('clear-filters').click();
  check(cards().length === 4, 'Clear filters restored all four cards');
  draft('Unsubmitted add', 3);
  find('edit-task', card(b)).click();
  check(find('estimate-input').value === '0.5' && !find('cancel-edit').hidden, 'Edit loaded correct duplicate');
  draft('Unsaved change', 9, 'Mei', 'done', '2026-W51');
  set('search-input', 'proof');
  check(find('title-input').value === 'Unsaved change', 'Filtering preserves edit buffer');
  find('clear-filters').click();
  find('edit-task', card(a)).click();
  check(find('title-input').value === 'Prepare the weekly brief' && find('estimate-input').value === '24',
    'Switching opens the other task with the same saved title');
  set('title-input', 'Second draft');
  find('cancel-edit').click();
  check(find('title-input').value === 'Unsubmitted add', 'Cancellation restores pending add');
  find('edit-task', card(b)).click();
  check(find('title-input').value === 'Unsaved change' && find('estimate-input').value === '9' &&
    find('assignee-input').value === 'Mei' && find('status-input').value === 'done' &&
    find('week-input').value === '2026-W51', 'Returning restores all five draft fields by ID');
  find('edit-task', card(b)).click();
  check(find('title-input').value === 'Unsaved change', 'Reopening current task keeps the draft');
  find('cancel-edit').click();
  check(win.document.activeElement === find('edit-task', card(b)), 'Cancel restored focus');
  find('edit-task', card(a)).click();
  check(find('title-input').value === 'Prepare the weekly brief', 'Explicit cancel discarded that edit');
  find('cancel-edit').click();
  await reload();
  check(card(b) && find('task-estimate', card(b)).textContent === '0.5 h', 'Cancellation survived reload');
  find('edit-task', card(b)).click();
  openView('2026-W51');
  check(find('week-input').value === '2026-W50', 'Switching the view preserves edit week');
  draft('Update the brief', 0.5, 'Mei', 'active', '2026-W51');
  find('save-task').click();
  await until(() => card(b), 'Edit moved task between weeks without changing ID');
  load('Mei', '6.5', '20', 'false');
  find('edit-task', card(b)).click();
  set('status-input', 'done', 'change');
  find('save-task').click();
  await until(() => find('capacity-Mei').dataset.load === '6', 'Done task excluded');
  openView('2026-W50');
  load('Alex', '24', '24', 'false');
  check(find('team-capacity').dataset.load === '40' && !card(b), 'Moved hours left W50');
  find('edit-task', card(a)).click();
  set('title-input', 'Keep this draft');
  win.confirm = () => false;
  find('delete-task', card(a)).click();
  check(card(a) && find('title-input').value === 'Keep this draft', 'Declining deletion preserved draft');
  await remove(a);
  check(find('cancel-edit').hidden, 'Deleting edited task closed edit mode');
  await reload();
  check(!card(a) && records().some(t => t.id === b), 'Delete persisted and retained other duplicate');
  openView('2027-W01');
  check(find('week-input').value === '2027-W01', 'Fresh form follows new viewing week');
  check(await exported() === 'id,title,assignee,week,estimate,status', 'Empty week exports header only');
  check(win.document.documentElement.scrollWidth <= win.innerWidth, 'No horizontal viewport overflow');
  win.localStorage.removeItem(STORAGE_KEY);
  await reload();
  return checks;
}

runButton.addEventListener('click', async () => {
  runButton.disabled = true;
  result.textContent = '';
  const report = line => { result.textContent += line + '\n'; };
  try {
    const count = await run(report);
    report('Passed ' + count + ' browser checks.');
  } catch (error) {
    report('Failed: ' + error.message);
    console.error(error);
  } finally { runButton.disabled = false; }
});
