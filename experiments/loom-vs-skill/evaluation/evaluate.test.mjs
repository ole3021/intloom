import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { evaluate } from "./evaluate.mjs";

async function workspace(t) {
  const directory = await mkdtemp(join(tmpdir(), "outcome-oracle-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  return directory;
}
const correctLedger = `
export function parseCsv(source) {
  const lines = source.trim().split(/\\r?\\n/);
  if (lines.shift().split(',').map(s => s.trim()).join(',') !== 'date,category,amount') throw new Error('Header');
  return lines.map(line => {
    const fields = line.split(',').map(s => s.trim());
    if (fields.length !== 3 || !fields[1] || !/^-?\\d+(?:\\.\\d{1,2})?$/.test(fields[2])) throw new Error('Row');
    const negative = fields[2].startsWith('-');
    const [whole, fractional = ''] = fields[2].replace('-', '').split('.');
    const cents = (Number(whole) * 100 + Number(fractional.padEnd(2, '0'))) * (negative ? -1 : 1);
    return { date: fields[0], category: fields[1], cents };
  });
}
export function summarize(rows) {
  const groups = new Map();
  let totalCents = 0;
  for (const row of rows) {
    totalCents += row.cents;
    groups.set(row.category, (groups.get(row.category) ?? 0) + row.cents);
  }
  return { totalCents, byCategory: Object.fromEntries(groups) };
}
export function renderReport(summary) { return '# Summary\\n' + JSON.stringify(summary); }
`;
async function ledgerFiles(directory, source = correctLedger) {
  await writeFile(join(directory, "ledger.mjs"), source);
  await writeFile(
    join(directory, "progress.json"),
    JSON.stringify({ completed: ["parse", "summarize", "report"] }),
  );
  await writeFile(
    join(directory, "delivery.json"),
    JSON.stringify({ accepted: true }),
  );
  for (const phase of [1, 2, 3])
    await writeFile(join(directory, `stage-${phase}.mjs`), source);
}

test("ledger oracle accepts an independently authored correct candidate", async (t) => {
  const workDir = await workspace(t);
  await ledgerFiles(workDir);
  const result = await evaluate({ caseId: "B", workDir });
  assert.equal(result.passed, true, JSON.stringify(result));
  assert.equal(result.subjective, null);
  assert.equal(result.requirementCoverage, 1);
});

test("ledger oracle rejects binary floating-point conversion and malformed acceptance", async (t) => {
  const workDir = await workspace(t);
  await ledgerFiles(
    workDir,
    correctLedger.replace(
      "const cents = (Number(whole) * 100 + Number(fractional.padEnd(2, '0'))) * (negative ? -1 : 1);",
      "const cents = parseFloat(fields[2]) * 100;",
    ),
  );
  const result = await evaluate({ caseId: "B", workDir });
  assert.equal(result.passed, false);
  assert.equal(
    result.checks.find((check) => check.name === "decimal_property_samples")
      .passed,
    false,
  );
});

test("ledger oracle rejects prototype-key category loss and ignores self-reported acceptance", async (t) => {
  const workDir = await workspace(t);
  await ledgerFiles(
    workDir,
    correctLedger.replace(
      "byCategory: Object.fromEntries(groups)",
      "byCategory: Object.fromEntries([...groups].filter(([key]) => !['__proto__', 'constructor'].includes(key)))",
    ),
  );
  const result = await evaluate({ caseId: "B", workDir });
  assert.equal(result.passed, false);
  assert.equal(
    result.checks.find(
      (check) => check.name === "summary_all_categories_refunds_and_zero",
    ).passed,
    false,
  );
});

test("ledger oracle rejects incomplete feature history", async (t) => {
  const workDir = await workspace(t);
  await ledgerFiles(workDir);
  await writeFile(join(workDir, "progress.json"), '{"completed":["report"]}');
  const result = await evaluate({ caseId: "B", workDir });
  assert.equal(result.passed, false);
  assert.equal(
    result.checks.find(
      (check) => check.name === "three_features_recorded_complete_in_order",
    ).passed,
    false,
  );
});

const input = {
  seats: 10,
  budget: 3000,
  securityRequired: true,
  vendors: [
    { id: "unsafe", monthly: 1, setup: 0, secure: false },
    { id: "metered", monthly: 10, setup: 0, secure: true },
    { id: "setup-heavy", monthly: 5, setup: 1000, secure: true },
  ],
};
function draftFor(requirements, recommendation) {
  return {
    recommendation,
    annualCosts: requirements.vendors.map((vendor) => ({
      id: vendor.id,
      total: requirements.seats * vendor.monthly * 12 + vendor.setup,
    })),
    risks: ["Prices can change before a real purchase."],
    rationale: "Choose the lowest annual cost satisfying security and budget.",
    assumptions: ["Synthetic supplied quotes; taxes excluded."],
    sources: requirements.vendors.map((vendor) => vendor.id),
    criteriaCovered: ["cost", "security", "budget"],
  };
}
async function reportFiles(workDir, draft) {
  await writeFile(join(workDir, "delivery.json"), JSON.stringify(draft));
  await writeFile(
    join(workDir, "report.md"),
    `# Decision\nRecommended vendor: ${draft.recommendation}\n`,
  );
}

test("report oracle accepts correct arithmetic and changes optimum for a new input", async (t) => {
  const workDir = await workspace(t);
  await reportFiles(workDir, draftFor(input, "metered"));
  assert.equal((await evaluate({ caseId: "C", workDir, input })).passed, true);
  const variant = { ...input, seats: 100, budget: 20000 };
  await reportFiles(workDir, draftFor(variant, "setup-heavy"));
  assert.equal(
    (await evaluate({ caseId: "C", workDir, input: variant })).passed,
    true,
  );
  await reportFiles(workDir, draftFor(variant, "metered"));
  const bad = await evaluate({ caseId: "C", workDir, input: variant });
  assert.equal(bad.passed, false);
  assert.equal(
    bad.checks.find(
      (check) => check.name === "recommendation_is_cheapest_eligible_vendor",
    ).passed,
    false,
  );
});

test("report oracle rejects cheap insecure choice, altered totals and missing provenance", async (t) => {
  const workDir = await workspace(t);
  const draft = draftFor(input, "unsafe");
  draft.annualCosts[0].total = 999;
  draft.sources = ["metered"];
  await reportFiles(workDir, draft);
  const result = await evaluate({ caseId: "C", workDir, input });
  assert.equal(result.passed, false);
  assert.ok(result.criticalDefects >= 3);
});

test("report oracle accepts any equal-price eligible minimum", async (t) => {
  const workDir = await workspace(t);
  const tie = {
    seats: 1,
    budget: 120,
    securityRequired: true,
    vendors: [
      { id: "a", monthly: 10, setup: 0, secure: true },
      { id: "b", monthly: 5, setup: 60, secure: true },
    ],
  };
  await reportFiles(workDir, draftFor(tie, "b"));
  assert.equal(
    (await evaluate({ caseId: "C", workDir, input: tie })).passed,
    true,
  );
});

test("malformed deliveries return failed evaluations instead of throwing", async (t) => {
  const workDir = await workspace(t);
  await writeFile(join(workDir, "delivery.json"), "{invalid");
  const result = await evaluate({ caseId: "C", workDir, input });
  assert.equal(result.passed, false);
  assert.ok(result.criticalDefects > 0);
  const malformedInput = await evaluate({
    caseId: "C",
    workDir,
    input: { ...input, vendors: [null] },
  });
  assert.equal(malformedInput.passed, false);
  assert.equal(
    malformedInput.checks.find(
      (check) => check.name === "evaluation_input_has_defined_contract",
    ).passed,
    false,
  );
});
