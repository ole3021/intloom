import { readdir, readFile, writeFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { meanFinite as mean, rangeFinite as range, readSessionMetrics, summarizeTokenRows } from './reporting-metrics.mjs';
const base = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2), batch = args.includes('--batch') ? args[args.indexOf('--batch') + 1] : '';
if (batch && !/^[A-Za-z0-9_-]+$/.test(batch)) throw new Error('Invalid batch');
const blindDir = args.includes('--blind-dir') ? args[args.indexOf('--blind-dir') + 1] : 'blind-v2';
if (!/^[A-Za-z0-9_-]+$/.test(blindDir ?? '')) throw new Error('Invalid blind directory');
const resultsRoot = path.join(base, 'results', batch), reportsRoot = path.join(base, 'reports', batch);
const dirs = await readdir(resultsRoot), aggregationIssues = [];
let blind = { records: {} };
try { blind = JSON.parse(await readFile(path.join(base, 'evaluation', blindDir, 'mapping.json'), 'utf8')); }
catch (error) { if (error.code !== 'ENOENT') aggregationIssues.push({ source: `${blindDir}/mapping.json`, error: String(error) }); }
const trials = [], incompleteAttempts = [], abortedAttempts = [];
const metricKeys = ['completed_agent_sessions', 'started_agent_sessions', 'actual_model_request_count', 'token_usage', 'token_usage_completeness', 'tool_calls', 'human_intervention', 'runtime_reported_success'];
for (const dir of dirs) {
  let trial;
  try { trial = JSON.parse(await readFile(path.join(resultsRoot, dir, 'trial.json'), 'utf8')); }
  catch (error) {
    if (!['ENOENT', 'ENOTDIR'].includes(error.code)) aggregationIssues.push({ source: path.join(dir, 'trial.json'), error: String(error) });
    try {
      const started = JSON.parse(await readFile(path.join(resultsRoot, dir, 'started.json'), 'utf8'));
      let aborted = null;
      try { aborted = JSON.parse(await readFile(path.join(resultsRoot, dir, 'aborted.json'), 'utf8')); } catch (e) { if (e.code !== 'ENOENT') throw e; }
      if (aborted) {
        const metrics = await readSessionMetrics(path.join(resultsRoot, dir, 'logs'));
        abortedAttempts.push({ ...started, ...metrics, abort: aborted, professional_outcome: null, duration_until_abort_ms: Date.parse(aborted.at) - Date.parse(started.started_at), product_snapshot: path.join(resultsRoot, dir, 'artifact-at-abort'), diagnostic_evaluation: path.join(resultsRoot, dir, 'aborted-diagnostic-evaluation.json'), note: 'Retained attempt stopped during the documented browser-host revision. Excluded from the completed revised-cohort quality average, included in attempted work and observed resource accounting.' });
      } else incompleteAttempts.push(started.id ?? dir);
    } catch (e) { if (!['ENOENT', 'ENOTDIR'].includes(e.code)) aggregationIssues.push({ source: path.join(dir, 'started-or-aborted.json'), error: String(e) }); }
    continue;
  }
  trial.artifacts = { product: path.join(resultsRoot, dir, 'artifact'), logs: path.join(resultsRoot, dir, 'logs'), external_evaluation: path.join(resultsRoot, dir, 'external-evaluation.json') };
  trial.source_record_metrics = Object.fromEntries(metricKeys.map(k => [k, trial[k] ?? null]));
  Object.assign(trial, await readSessionMetrics(trial.artifacts.logs));
  trial.metrics_derivation = 'Recomputed from session started/meta/JSONL logs; original trial.json remains unchanged. Completed sessions require at least one turn.completed.';
  if (Number.isInteger(trial.runtime_exit_code)) trial.runtime_reported_success = trial.runtime_exit_code === 0;
  const outside = Number.isFinite(trial.execution_duration_ms) && Number.isFinite(trial.observed_codex_session_union_ms) ? trial.execution_duration_ms - trial.observed_codex_session_union_ms : null;
  trial.outside_codex_session_ms = trial.all_session_spans_complete && Number.isFinite(outside) && outside >= 0 ? outside : null;
  trial.outside_codex_session_note = 'Includes launch, Git, harness tests, browser capture and lifecycle work; not pure Kernel overhead. Missing with unobserved/interrupted spans; negative intervals stay unknown.';
  trial.human_intervention_metric_note = 'Original runner initializes this counter to zero without an intervention event ledger. Treat as reported per-trial counter, not independently measured total human/developer effort.';
  if (!batch && blind.records[trial.id]) {
    const b = blind.records[trial.id];
    trial.independent_subjective_evaluation = { cohort: blindDir, status: b.status, assessable: b.assessable ?? null, opaque_id: b.opaque_id, scores: b.scores ?? null, critical_defect_count: b.critical_defect_count ?? null, assessment_path: b.assessment_path ?? null };
  }
  trials.push(trial);
}
trials.sort((a, b) => a.id.localeCompare(b.id));
const sumKnown = values => { const v = values.filter(Number.isFinite); return v.length ? v.reduce((a, b) => a + b, 0) : null; };
const explicitPass = r => r.acceptance?.passed === true;
const explicitFail = r => r.acceptance?.passed === false;
const internallyPassed = r => r.case_id === 'C' ? r.internal_acceptance?.accepted === true : r.internal_acceptance?.code === 0;
const summary = [];
for (const type of ['real_model', 'real_model_smoke', 'real_model_reuse']) for (const caseId of ['A', 'B', 'C']) for (const group of ['original', 'skill', 'loom']) {
  const rows = trials.filter(t => t.execution_type === type && t.case_id === caseId && t.group_id === group);
  if (!rows.length) continue;
  const times = rows.map(r => r.execution_duration_ms), endTimes = rows.map(r => r.duration_ms), outside = rows.map(r => r.outside_codex_session_ms);
  const reviewed = rows.filter(r => r.independent_subjective_evaluation?.status === 'completed');
  const scoreKeys = [...new Set(reviewed.flatMap(r => Object.keys(r.independent_subjective_evaluation.scores ?? {})))];
  const dimensionValues = Object.fromEntries(scoreKeys.map(k => [k, reviewed.map(r => r.independent_subjective_evaluation.scores?.[k]).filter(Number.isFinite)]));
  const composite = reviewed.filter(r => r.independent_subjective_evaluation.assessable !== false && scoreKeys.length > 0 && scoreKeys.every(k => Number.isFinite(r.independent_subjective_evaluation.scores?.[k]))).map(r => mean(scoreKeys.map(k => r.independent_subjective_evaluation.scores[k])));
  const critical = reviewed.map(r => r.independent_subjective_evaluation.critical_defect_count).filter(Number.isFinite);
  summary.push({
    execution_type: type, case_id: caseId, group_id: group, n: rows.length,
    cohorts: [...new Set(rows.map(r => r.cohort ?? 'initial'))],
    package_versions: [...new Set(rows.map(r => r.distribution?.version ?? '1.0.0'))],
    independent_evaluations: rows.filter(r => typeof r.acceptance?.passed === 'boolean').length,
    independent_successes: rows.filter(explicitPass).length,
    unevaluated_trial_ids: rows.filter(r => typeof r.acceptance?.passed !== 'boolean').map(r => r.id),
    runtime_successes: rows.filter(r => r.runtime_reported_success === true).length,
    mean_execution_seconds: mean(times) === null ? null : mean(times) / 1000,
    range_execution_seconds: range(times)?.map(v => v / 1000) ?? null,
    execution_time_samples: times.filter(Number.isFinite).length,
    mean_end_to_end_seconds: mean(endTimes) === null ? null : mean(endTimes) / 1000,
    end_to_end_time_samples: endTimes.filter(Number.isFinite).length,
    mean_outside_codex_seconds: mean(outside) === null ? null : mean(outside) / 1000,
    outside_codex_samples: outside.filter(Number.isFinite).length,
    mean_functional_pass_fraction: mean(rows.map(r => Number.isFinite(r.acceptance?.total_checks) && r.acceptance.total_checks > 0 && Number.isFinite(r.acceptance?.passed_checks) ? r.acceptance.passed_checks / r.acceptance.total_checks : null)),
    ...summarizeTokenRows(rows),
    usage_incomplete_runs: rows.filter(r => r.token_usage_completeness !== 'complete_cli_reported_sessions').length,
    completed_agent_sessions: sumKnown(rows.map(r => r.completed_agent_sessions)),
    completed_agent_turns: sumKnown(rows.map(r => r.completed_agent_turns)),
    started_agent_sessions: sumKnown(rows.map(r => r.started_agent_sessions)),
    terminal_agent_metadata_records: sumKnown(rows.map(r => r.terminal_agent_metadata_records)),
    actual_model_requests: null,
    tool_calls: sumKnown(rows.map(r => r.tool_calls)),
    tool_calls_incomplete_runs: rows.filter(r => r.tool_calls_completeness !== 'complete_observed_cli_events').length,
    human_interventions: null,
    reported_runner_human_intervention_counter: sumKnown(rows.map(r => r.human_intervention)),
    human_interventions_note: 'No independent intervention ledger; original zero-initialized counters are retained separately, not a measurement of total effort.',
    planned_interruptions: rows.filter(r => r.recovery?.injected).length,
    recovered_runtime: rows.filter(r => r.recovery?.runtime_resumed).length,
    recovered_independent: rows.filter(r => r.recovery?.independently_verified).length,
    recovery_note: 'Runtime continuation and final independent acceptance counts; phase skip and side-effect behavior require the underlying traces.',
    failures: rows.filter(r => r.failure_reason || explicitFail(r)).map(r => ({ id: r.id, reason: r.failure_reason, acceptance: r.acceptance ?? null })),
    independent_subjective_reviews: reviewed.length,
    subjective_assessable_reviews: reviewed.filter(r => r.independent_subjective_evaluation.assessable === true).length,
    mean_subjective_dimensions: Object.fromEntries(scoreKeys.map(k => [k, mean(dimensionValues[k])])),
    subjective_dimension_samples: Object.fromEntries(scoreKeys.map(k => [k, dimensionValues[k].length])),
    mean_subjective_composite: mean(composite), range_subjective_composite: range(composite), subjective_composite_samples: composite.length,
    subjective_composite_note: 'Equal-weight descriptive average only for fully scored vectors; not a separately validated professional success gate.',
    critical_defects: sumKnown(critical), critical_defect_count_samples: critical.length,
    agent_reported_successes: rows.filter(r => r.agent_reported?.agentReportedSuccess === true).length,
    agent_false_successes: rows.filter(r => r.agent_reported?.agentReportedSuccess === true && explicitFail(r)).length,
    internal_false_acceptances: rows.filter(r => internallyPassed(r) && explicitFail(r)).length,
    internal_false_acceptances_note: 'A/B compare generated-test exit code 0; C compares reviewer accepted=true. Only explicit independent failures count.',
    trial_ids: rows.map(r => r.id),
  });
}
const evidence = { generated_at: new Date().toISOString(), metrics_revision: 'reporting-caveats-v3-executable-preserving-blind', authoritative_blind_cohort: blindDir, previous_blind_note: 'The original blind/ cohort is retained but excluded by default because read-only copying erased executable bits. Use --blind-dir blind only for an explicitly labeled historical diagnostic.', incomplete_attempts: incompleteAttempts, aborted_attempts: abortedAttempts, aggregation_issues: aggregationIssues };
await mkdir(reportsRoot, { recursive: true });
await writeFile(path.join(resultsRoot, 'raw-results.json'), JSON.stringify({ ...evidence, trials }, null, 2));
await writeFile(path.join(reportsRoot, 'aggregate.json'), JSON.stringify({ ...evidence, summary }, null, 2));
const columns = ['id', 'case_id', 'group_id', 'cohort', 'execution_type', 'model', 'reasoning_effort', 'execution_duration_ms', 'duration_ms', 'runtime_reported_success', 'completed_agent_sessions', 'completed_agent_turns', 'started_agent_sessions', 'tool_calls', 'retry_count', 'failure_reason'];
const quote = x => '"' + String(x ?? '').replaceAll('"', '""') + '"';
await writeFile(path.join(resultsRoot, 'raw-results.csv'), [columns.join(','), ...trials.map(r => columns.map(k => quote(r[k])).join(','))].join('\n') + '\n');
console.log(JSON.stringify({ completed_trials: trials.length, incomplete_attempts: incompleteAttempts.length, aggregation_issues: aggregationIssues, summary }, null, 2));
