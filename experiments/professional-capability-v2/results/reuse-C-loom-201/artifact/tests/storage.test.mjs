import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { join } from 'node:path';
import test from 'node:test';

test('native localStorage reopens the duplicated desk in a fresh Node process', async t => {
  const directory = await mkdtemp(join(process.cwd(), '.field-notes-test-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const file = join(directory, 'desk.sqlite');
  const moduleURL = new URL('../desk.js', import.meta.url);
  function run(script) {
    const source = 'import { Desk } from ' + JSON.stringify(moduleURL.href) + ';\nconst desk = new Desk(localStorage);\n' + script;
    return JSON.parse(execFileSync(process.execPath, [
      '--localstorage-file=' + file, '--input-type=module', '-e', source
    ], { encoding: 'utf8' }));
  }
  const written = run(`
    desk.selectWeek('2026-W53');
    desk.save({ title: '  Arrange interview  ', assignee: 'Mei', week: '2026-W53', estimate: 2.75, status: 'done' });
    desk.duplicate();
    console.log(JSON.stringify(desk.state));
  `);
  const reopened = run('console.log(JSON.stringify(desk.state));');
  assert.deepEqual(reopened, written);
  assert.equal(reopened.selectedWeek, '2027-W01');
  assert.equal(reopened.tasks.length, 2);
  const [original, copy] = reopened.tasks;
  assert.notEqual(original.id, copy.id);
  assert.deepEqual(copy, { ...original, id: copy.id, week: '2027-W01', status: 'planned' });
});
