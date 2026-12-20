import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import {
  DEFAULT_WEEK, EditorialDesk, FieldError, STORAGE_KEY, capacityFor,
  exportCsv, followingWeek, validateAssignment, weekMonday
} from "../desk.js";

function workshop() {
  const contents = new Map();
  const storage = {
    getItem: key => contents.get(key) ?? null,
    setItem: (key, value) => contents.set(key, value)
  };
  const desk = new EditorialDesk(storage);
  desk.reload();
  return { desk, storage };
}

function assignment(changes = {}) {
  return { title: "Verify archive citations", assignee: "Alex", week: DEFAULT_WEEK,
    estimate: "4", status: "planned", ...changes };
}

test("the first issue opens empty with the complete weekly roster", () => {
  const { desk } = workshop();
  assert.equal(desk.state.selectedWeek, "2026-W50");
  assert.deepEqual(desk.weeklyTasks, []);
  assert.deepEqual(desk.visibleTasks, []);
  const summary = capacityFor(desk.weeklyTasks);
  assert.equal(summary.load, 0);
  assert.equal(summary.capacity, 60);
  assert.deepEqual(summary.people.map(p => [p.name, p.load, p.remaining, p.overloaded]), [
    ["Alex", 0, 24, false], ["Mei", 0, 20, false], ["Sam", 0, 16, false]
  ]);
});

test("validation trims only the ends, allows 120 characters and accepts fractional hours through 80", () => {
  const text = 'Copy, "proof"\ncheck';
  const clean = validateAssignment(assignment({ title: "   " + text + "  ", estimate: ".25" }));
  assert.equal(clean.title, text);
  assert.equal(clean.estimate, .25);
  assert.equal(validateAssignment(assignment({ title: "a".repeat(120), estimate: 80 })).estimate, 80);
});

test("invalid creates and edits identify the field and leave saved work intact", () => {
  const { desk, storage } = workshop();
  const original = desk.save(assignment());
  const before = storage.getItem(STORAGE_KEY);
  const cases = [
    ["title", ""], ["title", " \n "], ["title", "a".repeat(121)],
    ...["", "  ", 0, -.5, 80.01, Infinity, NaN, "many", null, true].map(v => ["estimate", v]),
    ["assignee", "Nobody"], ["assignee", "toString"], ["status", "published"],
    ["week", "2026-12-07"], ["week", "2025-W53"], ["week", "2026-W00"]
  ];
  for (const [field, value] of cases) {
    for (const id of [null, original.id]) {
      assert.throws(() => desk.save(assignment({ [field]: value }), id),
        err => err instanceof FieldError && err.field === field && err.message.length > 0);
      assert.equal(storage.getItem(STORAGE_KEY), before);
      assert.deepEqual(desk.weeklyTasks, [original]);
    }
  }
  assert.equal(desk.save(assignment({ estimate: .25 }), original.id).estimate, .25);
});

test("edits preserve identity through reassignment and a move to a different week; deletes persist", () => {
  const { desk, storage } = workshop();
  const original = desk.save(assignment());
  const second = desk.save(assignment());
  assert.ok(original.id);
  assert.notEqual(second.id, original.id);
  const updated = desk.save(assignment({
    title: "Verify sources", assignee: "Sam", estimate: 5.5, status: "active", week: "2026-W51"
  }), original.id);
  assert.equal(updated.id, original.id);
  assert.deepEqual(desk.weeklyTasks, [second]);
  desk.selectWeek("2026-W51");
  const reopened = new EditorialDesk(storage);
  reopened.reload();
  assert.equal(reopened.state.selectedWeek, "2026-W51");
  assert.deepEqual(reopened.visibleTasks, [updated]);
  reopened.remove(updated.id);
  desk.reload();
  assert.deepEqual(desk.state.tasks, [second]);
  assert.throws(() => desk.save(assignment(), updated.id), /removed/);
});

test("all display filters combine while weekly capacity includes hidden work and excludes done work", () => {
  const { desk } = workshop();
  const interviews = desk.save(assignment({ title: "Research interviews", estimate: 20, status: "active" }));
  const archive = desk.save(assignment({ title: "Archive research" }));
  desk.save(assignment({ title: "Research interviews", status: "done", estimate: 8 }));
  desk.save(assignment({ title: "Research interviews", assignee: "Mei", estimate: 2 }));
  desk.save(assignment({ title: "Research interviews", week: "2026-W51", estimate: 80 }));
  let summary = capacityFor(desk.weeklyTasks);
  assert.deepEqual(summary.people.map(p => [p.load, p.remaining, p.overloaded]),
    [[24, 0, false], [2, 18, false], [0, 16, false]]);
  assert.equal(summary.load, 26);
  desk.save({ ...archive, estimate: 5 }, archive.id);
  summary = capacityFor(desk.weeklyTasks);
  assert.equal(summary.load, 27);
  assert.deepEqual(summary.people[0], { name: "Alex", capacity: 24, load: 25, remaining: -1, overloaded: true });
  desk.filters = { search: "inTerVIew", assignee: "Alex", status: "active" };
  assert.deepEqual(desk.visibleTasks, [interviews]);
  desk.filters.search = "No matches";
  assert.deepEqual(desk.visibleTasks, []);
  assert.deepEqual(capacityFor(desk.weeklyTasks), summary);
  desk.clearFilters();
  assert.equal(desk.visibleTasks.length, 4);
  assert.equal(desk.state.tasks.length, 5);
});

test("fractional hours sum and compare at the precision of the assignments", () => {
  const tasks = [.1, .2, 15.7].map(estimate => assignment({ assignee: "Sam", estimate }));
  assert.equal(capacityFor(tasks.slice(0, 2)).load, .3);
  const sam = capacityFor(tasks).people[2];
  assert.equal(sam.load, 16);
  assert.equal(sam.remaining, 0);
  assert.equal(sam.overloaded, false);
});

test("CSV retains every weekly record and escapes punctuation, CR and LF while filters hide all rows", () => {
  const { desk } = workshop();
  const complex = desk.save(assignment({ title: 'Fact-check, "Almanac"\nsection\rII', status: "done" }));
  const simple = desk.save(assignment({ title: "Caption review", assignee: "Mei", estimate: .25 }));
  desk.save(assignment({ week: "2026-W52" }));
  desk.filters = { search: "hidden", assignee: "Sam", status: "active" };
  assert.deepEqual(desk.visibleTasks, []);
  const header = "id,title,assignee,week,estimate,status";
  assert.equal(exportCsv(desk.weeklyTasks), [
    header, complex.id + ',"Fact-check, ""Almanac""\nsection\rII",Alex,2026-W50,4,done',
    simple.id + ",Caption review,Mei,2026-W50,0.25,planned"
  ].join("\r\n"));
  desk.selectWeek("2026-W51");
  assert.equal(exportCsv(desk.weeklyTasks), header);
});

test("ISO weeks use UTC Mondays and cross both 52- and 53-week year boundaries", () => {
  assert.equal(weekMonday("2026-W01").toISOString(), "2025-12-29T00:00:00.000Z");
  assert.equal(weekMonday("2026-W50").toISOString(), "2026-12-07T00:00:00.000Z");
  assert.equal(weekMonday("0001-W01").toISOString(), "0001-01-01T00:00:00.000Z");
  assert.equal(followingWeek("2026-W52"), "2026-W53");
  assert.equal(followingWeek("2026-W53"), "2027-W01");
  assert.equal(followingWeek("2027-W01"), "2027-W02");
  assert.equal(followingWeek("2025-W52"), "2026-W01");
  for (const invalid of ["0000-W01", "2026-W00", "2025-W53", "2026-W54", "2026-W1", "", null]) {
    assert.equal(weekMonday(invalid), null);
    assert.throws(() => followingWeek(invalid));
  }
});

test("two duplications append complete issues, restore filters, reset status and preserve earlier records", () => {
  const { desk, storage } = workshop();
  desk.selectWeek("2026-W53");
  const source = [
    desk.save(assignment({ title: "Permissions", week: "2026-W53", estimate: 2.5 })),
    desk.save(assignment({ title: "Line edit", week: "2026-W53", estimate: 20, status: "active", assignee: "Mei" })),
    desk.save(assignment({ title: "Photo index", week: "2026-W53", estimate: 3, status: "done", assignee: "Sam" }))
  ];
  const target = desk.save(assignment({ title: "Scheduled interview", week: "2027-W01", status: "active" }));
  const other = desk.save(assignment({ title: "Older commission" }));
  const before = structuredClone(desk.state.tasks);
  desk.filters = { search: "line", assignee: "Mei", status: "active" };
  assert.deepEqual(desk.visibleTasks, [source[1]]);
  assert.equal(desk.duplicateWeek(), 3);
  assert.equal(desk.state.selectedWeek, "2027-W01");
  assert.deepEqual(desk.filters, { search: "", assignee: "all", status: "all" });
  assert.deepEqual(desk.state.tasks.slice(0, before.length), before);
  assert.deepEqual(desk.visibleTasks, [target, ...desk.state.tasks.slice(before.length)]);
  assert.equal(desk.visibleTasks.length, 4);
  const withoutId = ({ id, ...rest }) => rest;
  assert.deepEqual(desk.visibleTasks.slice(1).map(withoutId), source.map(task => ({
    ...withoutId(task), week: "2027-W01", status: "planned"
  })));
  assert.equal(capacityFor(desk.weeklyTasks).load, 29.5);
  const reopened = new EditorialDesk(storage);
  reopened.reload();
  assert.deepEqual(reopened.state, desk.state);
  const firstTarget = reopened.weeklyTasks;
  assert.equal(reopened.duplicateWeek(), 4);
  assert.equal(reopened.state.selectedWeek, "2027-W02");
  assert.deepEqual(reopened.weeklyTasks.map(withoutId), firstTarget.map(task => ({
    ...withoutId(task), week: "2027-W02", status: "planned"
  })));
  assert.deepEqual(reopened.state.tasks.slice(0, desk.state.tasks.length), desk.state.tasks);
  const ids = reopened.state.tasks.map(task => task.id);
  assert.equal(ids.length, 12);
  assert.equal(new Set(ids).size, ids.length);
  assert.ok(ids.includes(other.id));
});

test("an empty issue advances into a populated target without disturbing the target", () => {
  const { desk, storage } = workshop();
  const target = desk.save(assignment({ week: "2026-W01", status: "done" }));
  desk.selectWeek("2025-W52");
  desk.filters = { search: "missing", assignee: "Sam", status: "active" };
  assert.equal(desk.duplicateWeek(), 0);
  assert.equal(desk.state.selectedWeek, "2026-W01");
  assert.deepEqual(desk.visibleTasks, [target]);
  assert.deepEqual(desk.state.tasks, [target]);
  const reopened = new EditorialDesk(storage);
  reopened.reload();
  assert.deepEqual(reopened.state, desk.state);
});

test("failed writes preserve the last saved collection, selected week and filters", () => {
  const { desk, storage } = workshop();
  const original = desk.save(assignment());
  desk.filters = { search: "citations", assignee: "Alex", status: "planned" };
  const state = structuredClone(desk.state);
  const filter = { ...desk.filters };
  const raw = storage.getItem(STORAGE_KEY);
  storage.setItem = () => { throw new Error("Quota exceeded"); };
  for (const operation of [
    () => desk.save(assignment()), () => desk.save(assignment({ status: "done" }), original.id),
    () => desk.remove(original.id), () => desk.selectWeek("2026-W51"), () => desk.duplicateWeek()
  ]) {
    assert.throws(operation, /could not be saved/);
    assert.deepEqual(desk.state, state);
    assert.deepEqual(desk.filters, filter);
    assert.equal(storage.getItem(STORAGE_KEY), raw);
  }
});

test("unreadable data is kept in storage and cannot be overwritten by a new assignment", () => {
  const { desk, storage } = workshop();
  storage.setItem(STORAGE_KEY, "{");
  assert.throws(() => desk.reload(), /could not be read/);
  assert.throws(() => desk.save(assignment()), /could not be read/);
  assert.equal(storage.getItem(STORAGE_KEY), "{");
});

test("a second desk includes assignments saved since it last read the collection", () => {
  const { desk, storage } = workshop();
  const second = new EditorialDesk(storage);
  second.reload();
  const firstTask = desk.save(assignment());
  const secondTask = second.save(assignment({ assignee: "Mei" }));
  assert.deepEqual(second.state.tasks, [firstTask, secondTask]);
});

test("native localStorage restores copied assignments and the active issue across Node processes", () => {
  const dir = mkdtempSync(join(process.cwd(), ".desk-test-"));
  const moduleUrl = new URL("../desk.js", import.meta.url).href;
  const setup = 'import { EditorialDesk } from ' + JSON.stringify(moduleUrl) + ';' +
    'const desk = new EditorialDesk(localStorage); desk.reload();';
  const execute = code => execFileSync(process.execPath, [
    "--localstorage-file=" + join(dir, "desk.sqlite"), "--input-type=module", "-e", setup + code
  ], { encoding: "utf8" });
  try {
    const first = execute('desk.save(' + JSON.stringify(assignment({ status: "done" })) + ');' +
      'desk.duplicateWeek(); console.log(JSON.stringify(desk.state));');
    const next = execute('console.log(JSON.stringify(desk.state));');
    assert.deepEqual(JSON.parse(next), JSON.parse(first));
    const state = JSON.parse(next);
    assert.equal(state.selectedWeek, "2026-W51");
    assert.equal(state.tasks[0].status, "done");
    assert.equal(state.tasks[1].status, "planned");
    assert.notEqual(state.tasks[0].id, state.tasks[1].id);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
