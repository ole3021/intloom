import { spawn } from "node:child_process";
import { readFile, stat } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const text = (value) => typeof value === "string" && value.trim().length > 0;
const strings = (value) =>
  Array.isArray(value) && value.length > 0 && value.every(text);

async function runLedgerChecks(workDir) {
  const child = spawn(
    process.execPath,
    [resolve(here, "ledger-checks.mjs"), workDir],
    {
      cwd: workDir,
      env: { PATH: process.env.PATH ?? "" },
      stdio: ["ignore", "ignore", "pipe", "pipe"],
    },
  );
  let data = "";
  let stderr = "";
  let timedOut = false;
  let launchError;
  let outputExceeded = false;
  const timer = setTimeout(() => {
    timedOut = true;
    child.kill("SIGKILL");
  }, 5000);
  child.stderr.on("data", (chunk) => {
    stderr = (stderr + chunk).slice(0, 4000);
  });
  child.stdio[3].on("data", (chunk) => {
    data += chunk;
    if (data.length > 1_000_000) {
      outputExceeded = true;
      child.kill("SIGKILL");
    }
  });
  child.on("error", (error) => {
    launchError = error.message;
  });
  try {
    const code = await new Promise((done) => child.on("close", done));
    if (timedOut || launchError || code !== 0 || outputExceeded) {
      return [
        {
          name: "independent_test_process",
          passed: false,
          detail: timedOut
            ? "5-second timeout"
            : (launchError ??
              (outputExceeded
                ? "Output limit exceeded"
                : `Exit ${code}: ${stderr}`)),
        },
      ];
    }
    try {
      return JSON.parse(data);
    } catch {
      return [
        {
          name: "independent_test_process",
          passed: false,
          detail: "No valid independent test result",
        },
      ];
    }
  } finally {
    clearTimeout(timer);
  }
}

export async function evaluate({ caseId, workDir, input }) {
  const checks = [];
  const add = (name, passed, detail) =>
    checks.push({ name, passed: Boolean(passed), ...(detail && { detail }) });
  async function jsonFile(name) {
    try {
      const value = JSON.parse(await readFile(resolve(workDir, name), "utf8"));
      add(
        `${name}_is_readable_json`,
        value !== null && typeof value === "object",
      );
      return value;
    } catch (error) {
      add(`${name}_is_readable_json`, false, error.message);
      return undefined;
    }
  }
  if (caseId === "long-running-agents" || caseId === "B") {
    try {
      checks.push(...(await runLedgerChecks(resolve(workDir))));
    } catch (error) {
      add("independent_test_process", false, error.message);
    }
    const progress = await jsonFile("progress.json");
    add(
      "three_features_recorded_complete_in_order",
      JSON.stringify(progress?.completed) ===
        JSON.stringify(["parse", "summarize", "report"]),
    );
    await jsonFile("delivery.json");
    for (const phase of [1, 2, 3]) {
      try {
        const info = await stat(resolve(workDir, `stage-${phase}.mjs`));
        add(`stage_${phase}_artifact_present`, info.isFile() && info.size > 0);
      } catch {
        add(`stage_${phase}_artifact_present`, false);
      }
    }
  } else if (caseId === "planner-generator-evaluator" || caseId === "C") {
    const draft = await jsonFile("delivery.json");
    const validInput =
      input &&
      Number.isInteger(input.seats) &&
      input.seats > 0 &&
      Number.isFinite(input.budget) &&
      input.budget >= 0 &&
      typeof input.securityRequired === "boolean" &&
      Array.isArray(input.vendors) &&
      input.vendors.length > 0 &&
      input.vendors.every(
        (vendor) =>
          vendor &&
          text(vendor.id) &&
          Number.isFinite(vendor.monthly) &&
          vendor.monthly >= 0 &&
          Number.isFinite(vendor.setup) &&
          vendor.setup >= 0 &&
          typeof vendor.secure === "boolean",
      ) &&
      new Set(input.vendors.map((vendor) => vendor.id)).size ===
        input.vendors.length;
    add("evaluation_input_has_defined_contract", validInput);
    if (validInput) {
      const totals = new Map(
        input.vendors.map((vendor) => [
          vendor.id,
          input.seats * vendor.monthly * 12 + vendor.setup,
        ]),
      );
      const eligible = input.vendors.filter(
        (vendor) =>
          (!input.securityRequired || vendor.secure) &&
          totals.get(vendor.id) <= input.budget,
      );
      add(
        "input_has_an_eligible_vendor",
        eligible.length > 0,
        eligible.length
          ? undefined
          : "No-candidate delivery contract is not defined for this pilot",
      );
      if (eligible.length) {
        const cheapest = Math.min(
          ...eligible.map((vendor) => totals.get(vendor.id)),
        );
        const acceptable = eligible
          .filter((vendor) => totals.get(vendor.id) === cheapest)
          .map((vendor) => vendor.id);
        add(
          "recommendation_is_cheapest_eligible_vendor",
          acceptable.includes(draft?.recommendation),
          `Eligible minimum: ${acceptable.join(", ")}`,
        );
      }
      const actual = draft?.annualCosts;
      const validCosts =
        Array.isArray(actual) &&
        actual.length === input.vendors.length &&
        new Set(actual.map((cost) => cost?.id)).size === input.vendors.length &&
        actual.every(
          (cost) =>
            totals.has(cost?.id) &&
            Number.isFinite(cost.total) &&
            Math.abs(cost.total - totals.get(cost.id)) < 1e-8,
        );
      add("annual_costs_cover_all_vendors_and_match_arithmetic", validCosts);
      add(
        "sources_cite_every_input_vendor",
        strings(draft?.sources) &&
          input.vendors.every((vendor) =>
            draft.sources.some((source) => source.includes(vendor.id)),
          ),
      );
    }
    add("rationale_is_present", text(draft?.rationale));
    add("risks_are_explicit", strings(draft?.risks));
    const assumptions = Array.isArray(draft?.assumptions)
      ? draft.assumptions.filter(text).join(" ").toLowerCase()
      : "";
    add(
      "synthetic_data_assumption_is_explicit",
      /synthetic|fictional|hypothetical|模拟|虚构|假设数据/.test(assumptions),
    );
    add("tax_assumption_is_explicit", /tax|税/.test(assumptions));
    add(
      "cost_security_budget_criteria_are_covered",
      Array.isArray(draft?.criteriaCovered) &&
        ["cost", "security", "budget"].every((criterion) =>
          draft.criteriaCovered.includes(criterion),
        ),
    );
    try {
      const report = await readFile(resolve(workDir, "report.md"), "utf8");
      add(
        "markdown_report_contains_recommendation",
        text(report) &&
          text(draft?.recommendation) &&
          report.includes(draft.recommendation),
      );
    } catch (error) {
      add("markdown_report_contains_recommendation", false, error.message);
    }
  } else {
    add("supported_case", false, `No independent evaluator for case ${caseId}`);
  }
  const passedChecks = checks.filter((check) => check.passed).length;
  return {
    passed: checks.length > 0 && passedChecks === checks.length,
    checks,
    criticalDefects: checks.length - passedChecks,
    requirementCoverage: checks.length ? passedChecks / checks.length : 0,
    subjective: null,
  };
}
