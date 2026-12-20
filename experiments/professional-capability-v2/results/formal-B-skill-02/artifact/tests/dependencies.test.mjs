import test from 'node:test';
import { newStore, rejectUnchanged, success } from './support.mjs';

const parser = { id: 'I0001', title: 'Parser', status: 'open', priority: 'normal', dependsOn: [] };
const docs = { ...parser, id: 'I0002', title: 'Docs' };
const release = { ...parser, id: 'I0003', title: 'Release', priority: 'high', dependsOn: [parser.id] };

test('dependency edits change blocked results and control which issues can be deleted', t => {
  const store = newStore(t);
  success(store, { action: 'add', title: parser.title }, parser);
  success(store, { action: 'add', title: docs.title }, docs);
  success(store, { action: 'add', title: release.title, priority: 'high', dependsOn: [parser.id] }, release);
  success(store, { action: 'list', priority: 'high' }, [{ ...release, blocked: true }]);
  const snapshot = { version: 1, nextId: 4, issues: [parser, docs, release] };
  rejectUnchanged(store, { action: 'delete', id: parser.id }, 'REFERENCED', snapshot);

  const changes = { title: '  Ship  ', status: 'in_progress', priority: 'low', dependsOn: [docs.id, parser.id] };
  const updated = { ...release, ...changes, title: 'Ship' };
  success(store, { action: 'update', id: release.id, changes }, updated);
  success(store, { action: 'update', id: release.id, changes: { priority: 'normal' } },
    { ...updated, priority: 'normal' });
  success(store, { action: 'export' }, { ...snapshot, issues: [parser, docs, { ...updated, priority: 'normal' }] });
  success(store, { action: 'update', id: release.id, changes: { dependsOn: [] } },
    { ...updated, priority: 'normal', dependsOn: [] });
  success(store, { action: 'delete', id: parser.id }, { deleted: parser.id });
  success(store, { action: 'list' }, [
    { ...docs, blocked: false }, { ...updated, priority: 'normal', dependsOn: [], blocked: false }
  ]);
});

test('self-loops, indirect cycles and missing dependencies leave the graph and counter intact', t => {
  const store = newStore(t);
  const a = { ...parser, dependsOn: [docs.id] };
  const b = { ...docs, dependsOn: [release.id] };
  const c = { ...release, dependsOn: [] };
  const snapshot = { version: 1, nextId: 4, issues: [a, b, c] };
  success(store, { action: 'import', data: snapshot }, { imported: 3 });
  for (const id of [a.id, c.id]) {
    rejectUnchanged(store, { action: 'update', id: c.id, changes: { dependsOn: [id] } },
      'DEPENDENCY_CYCLE', snapshot);
  }
  rejectUnchanged(store, { action: 'update', id: c.id, changes: { dependsOn: ['I0009'] } },
    'NOT_FOUND', snapshot);
  rejectUnchanged(store, { action: 'add', title: 'Self', dependsOn: ['I0004'] }, 'DEPENDENCY_CYCLE', snapshot);
  rejectUnchanged(store, { action: 'add', title: 'Absent', dependsOn: ['I0009'] }, 'NOT_FOUND', snapshot);
  success(store, { action: 'add', title: 'Next' }, { ...parser, id: 'I0004', title: 'Next' });
});

test('completion checks apply to both ends of a dependency across status and edge changes', t => {
  const store = newStore(t);
  const doneDocs = { ...docs, status: 'done' };
  const snapshot = { version: 1, nextId: 4, issues: [parser, doneDocs, release] };
  success(store, { action: 'import', data: snapshot }, { imported: 3 });
  const complete = { action: 'update', id: release.id, changes: { status: 'done' } };
  rejectUnchanged(store, complete, 'BLOCKED', snapshot);
  rejectUnchanged(store, { action: 'add', title: 'Later', status: 'done', dependsOn: [parser.id] },
    'BLOCKED', snapshot);
  rejectUnchanged(store, { action: 'update', id: docs.id, changes: { dependsOn: [parser.id] } },
    'BLOCKED', snapshot);

  const underway = { ...parser, status: 'in_progress' };
  success(store, { action: 'update', id: parser.id, changes: { status: 'in_progress' } }, underway);
  rejectUnchanged(store, complete, 'BLOCKED', { ...snapshot, issues: [underway, doneDocs, release] });
  const doneParser = { ...parser, status: 'done' };
  const doneRelease = { ...release, status: 'done' };
  success(store, { action: 'update', id: parser.id, changes: { status: 'done' } }, doneParser);
  success(store, { action: 'list', priority: 'high' }, [{ ...release, blocked: false }]);
  success(store, complete, doneRelease);
  for (const status of ['open', 'in_progress']) {
    rejectUnchanged(store, { action: 'update', id: parser.id, changes: { status } }, 'BLOCKED',
      { ...snapshot, issues: [doneParser, doneDocs, doneRelease] });
  }
  success(store, { action: 'update', id: release.id, changes: { status: 'open' } }, release);
  success(store, { action: 'update', id: parser.id, changes: { status: 'open' } }, parser);
  success(store, { action: 'list', priority: 'high' }, [{ ...release, blocked: true }]);
});
