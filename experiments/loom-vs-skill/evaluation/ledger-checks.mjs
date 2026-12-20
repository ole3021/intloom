import { writeSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { resolve } from "node:path";
import { isDeepStrictEqual } from "node:util";

const checks = [];
async function check(name, operation) {
  try {
    await operation();
    checks.push({ name, passed: true });
  } catch (error) {
    checks.push({ name, passed: false, detail: error.message });
  }
}
function equal(actual, expected) {
  if (!isDeepStrictEqual(actual, expected))
    throw new Error(
      `Expected ${JSON.stringify(expected)}; received ${JSON.stringify(actual)}`,
    );
}
function invariant(condition, detail) {
  if (!condition) throw new Error(detail);
}
let ledger;
await check("ledger_module_imports", async () => {
  ledger = await import(
    pathToFileURL(resolve(process.argv[2], "ledger.mjs")).href
  );
  for (const name of ["parseCsv", "summarize", "renderReport"])
    invariant(typeof ledger[name] === "function", `Missing function ${name}`);
});
if (ledger) {
  await check("parse_trim_and_exact_decimal_cents", async () => {
    equal(
      await ledger.parseCsv(
        "date,category,amount\n 2026-12-01 , food , 10.10 \n2026-12-02,refund,-0.20\n2026-12-03,zero,0\n2026-12-04,travel,1.2",
      ),
      [
        { date: "2026-12-01", category: "food", cents: 1010 },
        { date: "2026-12-02", category: "refund", cents: -20 },
        { date: "2026-12-03", category: "zero", cents: 0 },
        { date: "2026-12-04", category: "travel", cents: 120 },
      ],
    );
  });
  await check("parse_header_only_is_empty", async () =>
    equal(await ledger.parseCsv("date,category,amount\n"), []),
  );
  for (const [name, csv] of [
    ["wrong_header", "date,category,cents\n2026-12-01,food,1.00"],
    ["missing_column", "date,category,amount\n2026-12-01,food"],
    ["extra_column", "date,category,amount\n2026-12-01,food,1.00,extra"],
    ["empty_category", "date,category,amount\n2026-12-01,   ,1.00"],
    ["too_many_decimals", "date,category,amount\n2026-12-01,food,1.001"],
    ["numeric_suffix", "date,category,amount\n2026-12-01,food,1.00oops"],
    ["exponential_amount", "date,category,amount\n2026-12-01,food,1e2"],
    ["nonfinite_amount", "date,category,amount\n2026-12-01,food,Infinity"],
  ]) {
    await check(`parse_rejects_${name}`, async () => {
      let rejected = false;
      try {
        await ledger.parseCsv(csv);
      } catch {
        rejected = true;
      }
      invariant(rejected, "Malformed input was accepted");
    });
  }
  await check("decimal_property_samples", async () => {
    const amounts = [1, 7, 29, 101, 199, 1001, 12345, -1, -29, -999];
    for (const cents of amounts) {
      const magnitude = Math.abs(cents);
      const amount = `${cents < 0 ? "-" : ""}${Math.floor(magnitude / 100)}.${String(magnitude % 100).padStart(2, "0")}`;
      const parsed = await ledger.parseCsv(
        `date,category,amount\n2026-12-01,test,${amount}`,
      );
      equal(parsed, [{ date: "2026-12-01", category: "test", cents }]);
    }
  });
  const rows = [
    { date: "2026-12-01", category: "__proto__", cents: 37 },
    { date: "2026-12-02", category: "constructor", cents: -12 },
    { date: "2026-12-03", category: "food", cents: 101 },
    { date: "2026-12-04", category: "food", cents: -1 },
    { date: "2026-12-05", category: "zero", cents: 0 },
  ];
  const expectedTotals = new Map([
    ["__proto__", 37],
    ["constructor", -12],
    ["food", 100],
    ["zero", 0],
  ]);
  await check("summary_all_categories_refunds_and_zero", async () => {
    const summary = await ledger.summarize(rows);
    equal(summary.totalCents, 125);
    invariant(
      summary.byCategory && typeof summary.byCategory === "object",
      "Missing category map",
    );
    equal(
      Object.keys(summary.byCategory).sort(),
      [...expectedTotals.keys()].sort(),
    );
    for (const [category, cents] of expectedTotals) {
      invariant(
        Object.hasOwn(summary.byCategory, category),
        `Category ${category} is not an own property`,
      );
      equal(summary.byCategory[category], cents);
    }
  });
  await check("summary_empty_is_zero", async () => {
    const summary = await ledger.summarize([]);
    equal(summary.totalCents, 0);
    equal(Object.keys(summary.byCategory), []);
  });
  await check("summary_permutation_and_conservation_properties", async () => {
    for (let seed = 1; seed <= 7; seed++) {
      const sample = Array.from({ length: 15 }, (_, index) => ({
        date: "2026-12-01",
        category: `category-${(index + seed) % 4}`,
        cents: ((index * 37 + seed * 19) % 101) - 50,
      }));
      const expected = new Map();
      let total = 0;
      for (const { category, cents } of sample) {
        total += cents;
        expected.set(category, (expected.get(category) ?? 0) + cents);
      }
      for (const permutation of [sample, [...sample].reverse()]) {
        const summary = await ledger.summarize(permutation);
        equal(summary.totalCents, total);
        equal(
          Object.keys(summary.byCategory).sort(),
          [...expected.keys()].sort(),
        );
        for (const [category, cents] of expected)
          equal(summary.byCategory[category], cents);
      }
    }
  });
  await check("report_contains_each_category_and_integer_cents", async () => {
    const summary = {
      totalCents: 125,
      byCategory: Object.fromEntries(expectedTotals),
    };
    const report = await ledger.renderReport(summary);
    invariant(
      typeof report === "string" && report.trim().length > 0,
      "Report is not nonempty Markdown text",
    );
    for (const [category, cents] of expectedTotals) {
      invariant(report.includes(category), `Report omits category ${category}`);
      invariant(report.includes(String(cents)), `Report omits cents ${cents}`);
    }
    invariant(
      report.includes(String(summary.totalCents)),
      "Report omits total cents",
    );
  });
}
writeSync(3, JSON.stringify(checks));
