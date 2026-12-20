import assert from "node:assert/strict";
import { parseCsv, summarize, renderReport } from "./ledger.mjs";
const rows = parseCsv(
  "date,category,amount\n2026-12-01, food ,12.34\n2026-12-02,food,-2.10\n2026-12-03,books,0.29\n",
);
assert.deepEqual(rows, [
  { date: "2026-12-01", category: "food", cents: 1234 },
  { date: "2026-12-02", category: "food", cents: -210 },
  { date: "2026-12-03", category: "books", cents: 29 },
]);
assert.throws(() => parseCsv("wrong"));
assert.throws(() => parseCsv("date,category,amount\n2026-12-01,x,1.001"));
assert.throws(() => parseCsv("date,category,amount\n2026-12-01,,1.00"));
const s = summarize(rows);
assert.deepEqual(s, {
  totalCents: 1053,
  byCategory: { food: 1024, books: 29 },
});
assert.deepEqual(summarize([]), { totalCents: 0, byCategory: {} });
const md = renderReport(s);
for (const x of ["1053", "food", "1024", "books", "29"])
  assert.ok(md.includes(x));
console.log("internal acceptance: 8 assertions passed");
