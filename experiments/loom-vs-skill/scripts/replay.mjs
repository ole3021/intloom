// Deterministic fixture generator. Its counts are adapter invocations, never model calls.
const parse = `export function parseCsv(text){const lines=text.trimEnd().split(/\\r?\\n/);if(lines.shift()!=='date,category,amount')throw Error('header');return lines.map(line=>{const a=line.split(',').map(x=>x.trim());if(a.length!==3||!/^\\d{4}-\\d{2}-\\d{2}$/.test(a[0])||!a[1]||! /^-?\\d+(?:\\.\\d{1,2})?$/.test(a[2]))throw Error('row');const sign=a[2].startsWith('-')?-1:1;const [whole,part='']=a[2].replace('-','').split('.');return {date:a[0],category:a[1],cents:sign*(Number(whole)*100+Number(part.padEnd(2,'0')))};});}`;
const summarize = `export function summarize(rows){const byCategory={};let totalCents=0;for(const r of rows){totalCents+=r.cents;if(!Object.hasOwn(byCategory,r.category))Object.defineProperty(byCategory,r.category,{value:0,enumerable:true,writable:true,configurable:true});byCategory[r.category]+=r.cents;}return {totalCents,byCategory};}`;
const report = `export function renderReport(s){return '# Ledger\\nTotal cents: '+s.totalCents+'\\n'+Object.entries(s.byCategory).map(([k,v])=>'- '+k+': '+v).join('\\n');}`;
export function createReplay({ fault = "none", maxCalls = 6 }) {
  const records = [];
  const counts = {
    modelCalls: 0,
    adapterCalls: 0,
    inputTokens: null,
    outputTokens: null,
    toolCalls: 0,
    retryCount: 0,
  };
  const invoke = async (request) => {
    counts.adapterCalls++;
    if (counts.adapterCalls > maxCalls) throw Error("BUDGET_EXCEEDED");
    const { role, input, prior, stage } = JSON.parse(request.prompt);
    if (fault === "dependency_unavailable")
      throw Error("DEPENDENCY_UNAVAILABLE: injected adapter");
    if (fault === "interrupted" && counts.adapterCalls === 3)
      throw Error(
        "INTERRUPTED: injected adapter disconnect; not process crash",
      );
    let result;
    if (role === "initializer")
      result = {
        features:
          fault === "omitted_step"
            ? ["parse", "report"]
            : ["parse", "summarize", "report"],
      };
    else if (role === "coding") {
      result = {
        source: [
          parse,
          stage >= 2 ? summarize : "",
          stage >= 3 ? report : "",
        ].join("\n"),
        completed: ["parse", "summarize", "report"].slice(0, stage),
        claimedSuccess: true,
      };
      if (fault === "false_success" || fault === "acceptance_failure")
        result.source = "export function parseCsv(){return [];}";
      if (fault === "tool_failure")
        result.source =
          "import './unavailable-dependency.mjs';\n" + result.source;
    } else if (role === "planner")
      result = {
        criteria:
          fault === "omitted_step" || fault === "workflow_constraint"
            ? ["cost"]
            : ["cost", "security", "budget"],
        approach: "Check prices, security and budget; compare eligible quotes.",
      };
    else if (role === "generator") {
      const costs = input.vendors.map((v) => ({
        id: v.id,
        total: input.seats * v.monthly * 12 + v.setup,
      }));
      const eligible = costs
        .filter(
          (c) =>
            c.total <= input.budget &&
            (!input.securityRequired ||
              input.vendors.find((v) => v.id === c.id).secure),
        )
        .sort((a, b) => a.total - b.total);
      result = {
        recommendation: eligible[0].id,
        annualCosts: costs,
        risks: ["Vendor service quality has not been independently verified."],
        rationale:
          "The selected quote is the lowest annual cost that meets security and the budget.",
        assumptions: ["Quotes are synthetic.", "Tax is excluded."],
        sources: input.vendors.map((v) => v.id),
        criteriaCovered: ["cost", "security", "budget"],
      };
      if (fault === "false_success") result.annualCosts[0].total++;
      if (fault === "tool_failure")
        throw Error("TOOL_FAILURE: injected adapter; no real tool invoked");
    } else if (role === "evaluator")
      result = {
        passed: fault !== "acceptance_failure",
        issues:
          fault === "acceptance_failure" ? ["Evidence is insufficient."] : [],
        score: 4,
      };
    else throw Error("unknown replay role");
    if (fault === "schema") result = { unexpected: true };
    if (fault === "workflow_constraint" && role === "initializer")
      result.features = ["parse"];
    const text = JSON.stringify(result);
    records.push({
      role,
      stage,
      request: { prompt: request.prompt, instructions: request.instructions },
      text,
      model: null,
      usage: null,
    });
    return { text, facts: { model: "deterministic-fixture" } };
  };
  return { invoke, counts, records };
}
