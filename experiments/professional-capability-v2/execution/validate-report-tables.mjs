#!/usr/bin/env node
import { readFile, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const base = fileURLToPath(new URL('..', import.meta.url));
const snapshot = '2026-12-10T19:29:13.332Z';
if (process.argv.length !== 2) throw new Error('Usage: bun execution/validate-report-tables.mjs');
const inputs = new Map();
const hash = value => createHash('sha256').update(value).digest('hex');
async function text(file) {
  const absolute = path.resolve(base, file);
  if (!inputs.has(absolute)) {
    const contents = await readFile(absolute, 'utf8');
    inputs.set(absolute, { contents, sha256: hash(contents) });
  }
  return inputs.get(absolute).contents;
}
const json = async file => JSON.parse(await text(file));
const raw = await json('results/raw-results.json');
const aggregate = await json('reports/aggregate.json');
const report = await json('reports/comparison-tables.json');
const markdown = await text('reports/comparison-tables.zh.md');
const policy = await json('evaluation/blind/cohort-policy.json');
const fields = ['input_tokens', 'cached_input_tokens', 'cache_write_input_tokens', 'output_tokens', 'reasoning_output_tokens'];
const dimensions = {
  A: ['api_diagnostics', 'module_cohesion', 'readme_usability', 'regression_tests'],
  B: ['issue_dependency_semantics', 'persistent_progress', 'readme_usability', 'regression_tests'],
  C: ['professional', 'visual', 'usability'],
};
const cohort = trial => trial.cohort ?? trial.batch ?? 'initial-baseline';
const sum = values => {
  const known = values.filter(Number.isFinite);
  return known.length ? known.reduce((total, value) => total + value, 0) : null;
};
function stats(values) {
  const known = values.filter(Number.isFinite);
  return { n: known.length, mean: known.length ? sum(known) / known.length : null, range: known.length ? [Math.min(...known), Math.max(...known)] : null };
}
const seconds = value => Number.isFinite(value) ? value / 1000 : null;
const checks = [];
let active;
let markdownTables = 0, markdownRows = 0, assertions = 0;
function requireCondition(condition, label) {
  assertions++;
  if (!condition) active.errors.push(label);
}
function equal(actual, expected, label) {
  if (Number.isFinite(expected)) {
    // The aggregate averages milliseconds before division; tables average seconds.
    requireCondition(Number.isFinite(actual) && Math.abs(actual - expected) <= 1e-9 * Math.max(1, Math.abs(expected)), `${label}: expected ${expected}, received ${actual}`);
  } else if (Array.isArray(expected)) {
    requireCondition(Array.isArray(actual) && actual.length === expected.length, `${label}: array length differs`);
    expected.forEach((value, index) => equal(actual?.[index], value, `${label}[${index}]`));
  } else if (expected !== null && typeof expected === 'object') {
    requireCondition(actual !== null && typeof actual === 'object', `${label}: object missing`);
    for (const [key, value] of Object.entries(expected)) equal(actual?.[key], value, `${label}.${key}`);
  } else requireCondition(actual === expected, `${label}: expected ${JSON.stringify(expected)}, received ${JSON.stringify(actual)}`);
}
const sameIDs = (actual, expected, label) => equal([...actual].sort(), [...expected].sort(), label);
async function check(name, run) {
  active = { name, passed: false, errors: [] };
  const before = assertions;
  try { active.details = await run(); } catch (error) { active.errors.push(String(error.stack ?? error)); }
  active.assertions = assertions - before;
  active.passed = active.errors.length === 0;
  if (active.passed) delete active.errors;
  checks.push(active);
}

function tokens(rows) {
  const result = { mean_reported_tokens: {}, mean_observed_reported_token_lower_bounds: {}, token_mean_coverage: {}, by_field: {} };
  for (const field of fields) {
    const observed = rows.filter(row => Number.isFinite(row.token_usage?.[field]));
    const complete = observed.filter(row => row.token_usage_field_coverage?.[field]?.complete === true);
    const partial = observed.filter(row => row.token_usage_field_coverage?.[field]?.complete !== true);
    result.mean_reported_tokens[field] = stats(complete.map(row => row.token_usage[field])).mean;
    result.mean_observed_reported_token_lower_bounds[field] = stats(observed.map(row => row.token_usage[field])).mean;
    result.token_mean_coverage[field] = { total_runs: rows.length, reported_runs: observed.length, complete_runs: complete.length, partial_or_missing_runs: rows.length - complete.length };
    result.by_field[field] = {
      complete: stats(complete.map(row => row.token_usage[field])),
      partial_observed_lower_bound: stats(partial.map(row => row.token_usage[field])),
      missing_runs: rows.length - observed.length,
      session_coverage: {
        fully_reported: sum(rows.map(row => row.token_usage_field_coverage?.[field]?.fully_reported_sessions)),
        started: sum(rows.map(row => row.token_usage_field_coverage?.[field]?.started_sessions)),
      },
    };
  }
  return result;
}
function metrics(rows, caseID) {
  const evaluated = rows.filter(row => typeof row.acceptance?.passed === 'boolean');
  const counted = rows.filter(row => Number.isFinite(row.acceptance?.passed_checks) && Number.isFinite(row.acceptance?.total_checks));
  const reviewed = rows.filter(row => row.independent_subjective_evaluation?.status === 'completed' && row.independent_subjective_evaluation?.assessable === true);
  return {
    n: rows.length, trial_ids: rows.map(row => row.id), cohorts: [...new Set(rows.map(cohort))],
    independent_evaluated: evaluated.length, independent_successes: evaluated.filter(row => row.acceptance.passed).length,
    checks: { passed: sum(counted.map(row => row.acceptance.passed_checks)), total: sum(counted.map(row => row.acceptance.total_checks)), measured_runs: counted.length },
    runtime_successes: rows.filter(row => row.runtime_reported_success === true).length,
    runtime_measured: rows.filter(row => typeof row.runtime_reported_success === 'boolean').length,
    execution_seconds: stats(rows.map(row => seconds(row.execution_duration_ms))),
    end_to_end_seconds: stats(rows.map(row => seconds(row.duration_ms))),
    outside_session_seconds: stats(rows.map(row => seconds(row.outside_codex_session_ms))),
    sessions_started: sum(rows.map(row => row.started_agent_sessions)), sessions_completed: sum(rows.map(row => row.completed_agent_sessions)),
    session_count_coverage: rows.filter(row => Number.isFinite(row.started_agent_sessions) && Number.isFinite(row.completed_agent_sessions)).length,
    tokens: tokens(rows), tool_calls: sum(rows.map(row => row.tool_calls)), tool_calls_measured_runs: rows.filter(row => Number.isFinite(row.tool_calls)).length,
    tool_calls_incomplete_runs: rows.filter(row => row.tool_calls_completeness !== 'complete_observed_cli_events').length,
    subjective_completed: rows.filter(row => row.independent_subjective_evaluation?.status === 'completed').length,
    subjective_assessable: reviewed.length,
    subjective_dimensions: Object.fromEntries(dimensions[caseID].map(dimension => [dimension, stats(reviewed.map(row => row.independent_subjective_evaluation.scores?.[dimension]))])),
    critical_defects: sum(reviewed.map(row => row.independent_subjective_evaluation.critical_defect_count)),
    critical_defect_samples: reviewed.filter(row => Number.isFinite(row.independent_subjective_evaluation.critical_defect_count)).length,
    human_interventions: null, actual_api_requests: null,
  };
}
function aggregateMetrics(summary, rows) {
  const calculated = metrics(rows, summary.case_id);
  equal(summary, {
    n: calculated.n, independent_evaluations: calculated.independent_evaluated, independent_successes: calculated.independent_successes,
    runtime_successes: calculated.runtime_successes, mean_execution_seconds: calculated.execution_seconds.mean,
    range_execution_seconds: calculated.execution_seconds.range, execution_time_samples: calculated.execution_seconds.n,
    mean_end_to_end_seconds: calculated.end_to_end_seconds.mean, end_to_end_time_samples: calculated.end_to_end_seconds.n,
    mean_outside_codex_seconds: calculated.outside_session_seconds.mean, outside_codex_samples: calculated.outside_session_seconds.n,
    mean_reported_tokens: calculated.tokens.mean_reported_tokens,
    mean_observed_reported_token_lower_bounds: calculated.tokens.mean_observed_reported_token_lower_bounds,
    token_mean_coverage: calculated.tokens.token_mean_coverage,
    started_agent_sessions: calculated.sessions_started, completed_agent_sessions: calculated.sessions_completed,
    completed_agent_turns: sum(rows.map(row => row.completed_agent_turns)),
    terminal_agent_metadata_records: sum(rows.map(row => row.terminal_agent_metadata_records)),
    tool_calls: calculated.tool_calls, tool_calls_incomplete_runs: calculated.tool_calls_incomplete_runs,
    usage_incomplete_runs: rows.filter(row => row.token_usage_completeness !== 'complete_cli_reported_sessions').length,
  }, `aggregate ${summary.execution_type}/${summary.case_id}/${summary.group_id}`);
  sameIDs(summary.trial_ids, rows.map(row => row.id), 'aggregate trial IDs');
}
const formal = report.formal.map(entry => ({ entry, rows: raw.trials.filter(row => row.execution_type === 'real_model' && policy.expected_trial_cohorts[row.id]?.case_id === entry.case_id && policy.expected_trial_cohorts[row.id]?.group_id === entry.group_id && cohort(row) === policy.expected_trial_cohorts[row.id].cohort) }));
const expectedIDs = Object.keys(policy.expected_trial_cohorts);
const formalIDs = formal.flatMap(({ rows }) => rows.map(row => row.id));
const primaryPaths = ['reports/aggregate.json', 'results/raw-results.json', 'reports/comparison-tables.json', 'reports/comparison-tables.zh.md'];
const unknown = '未测量';
const number = (value, precision = 1) => Number.isFinite(value) ? value.toLocaleString('en-US', { maximumFractionDigits: precision }) : unknown;
const yes = value => value === true ? '是' : value === false ? '否' : unknown;
const display = (stat, precision = 1) => stat.n ? `${number(stat.mean, precision)} [${stat.range.map(value => number(value, precision)).join('–')}]; n=${stat.n}` : unknown;
const label = row => `${row.case_id} / ${{ original: 'Original', skill: 'Skill', loom: 'Loom' }[row.group_id]}`;
const counts = (passed, total) => Number.isFinite(passed) && Number.isFinite(total) ? `${passed}/${total}` : unknown;
const safe = value => String(value ?? unknown).replaceAll('|', '\\|').replaceAll('\n', '<br>');
const rowLine = values => '| ' + values.map(safe).join(' | ') + ' |';
const lines = markdown.split('\n');
function markdownTable(headers, rows) {
  const header = rowLine(headers);
  const matches = lines.flatMap((line, index) => line === header ? [index] : []);
  equal(matches.length, 1, `Markdown unique table: ${headers.join('/')}`);
  if (matches.length !== 1) return;
  const index = matches[0];
  equal(lines[index + 1], rowLine(headers.map(() => '---')), 'Markdown table separator');
  const actual = [];
  for (let i = index + 2; lines[i]?.startsWith('| '); i++) actual.push(lines[i]);
  equal(actual, rows.map(rowLine), `Markdown rows: ${headers.join('/')}`);
  markdownTables++;
  markdownRows += rows.length;
}
async function phaseEvidence(trial) {
  const file = path.join(trial.artifacts?.logs ?? path.join(base, 'results', trial.id, 'logs'), 'phases.jsonl');
  let contents;
  try { contents = await text(file); } catch (error) {
    if (error.code === 'ENOENT') return { measured: false, roles: {}, issue: 'missing phase log' };
    throw error;
  }
  const roles = {};
  for (const line of contents.split('\n').filter(line => line.trim())) {
    const event = JSON.parse(line);
    if (!event.role) continue;
    const role = roles[event.role] ??= { started: 0, completed: 0, skipped_committed: 0 };
    if (event.event === 'start') role.started++;
    if (event.event === 'complete') role.completed++;
    if (event.event === 'skip_committed') role.skipped_committed++;
  }
  const selected = prefix => Object.entries(roles).filter(([role]) => role.startsWith(prefix)).map(([, counts]) => counts);
  return {
    measured: true, roles, errors: [],
    evaluator_rounds: selected('evaluator-').filter(counts => counts.started > 0).length,
    correction_rounds: selected('correction-').filter(counts => counts.started > 0).length,
    evaluator_sessions_started: sum(selected('evaluator-').map(counts => counts.started)) ?? 0,
    correction_sessions_started: sum(selected('correction-').map(counts => counts.started)) ?? 0,
  };
}
function evaluationCounts(evaluation, label) {
  const passed = evaluation.checks.filter(check => check.passed === true).length;
  const failed = evaluation.checks.filter(check => check.passed === false).length;
  equal(evaluation, { passedChecks: passed, total: evaluation.checks.length, failed, passed: evaluation.checks.length > 0 && failed === 0 }, label);
}

await check('All fixed source hashes unchanged', async () => {
  for (const [file, expectedHash] of Object.entries(report.source_sha256)) equal(hash(await text(file)), expectedHash, `declared SHA256 ${file}`);
  equal(raw.generated_at, snapshot, 'fixed final raw snapshot');
  equal(aggregate.generated_at, snapshot, 'fixed final aggregate snapshot');
  equal(report.source_snapshot_at, snapshot, 'fixed final table snapshot');
  equal(report.metrics_revision, raw.metrics_revision, 'table/raw metrics revision');
  equal(aggregate.metrics_revision, raw.metrics_revision, 'aggregate/raw metrics revision');
  equal(report.authoritative_blind_cohort, raw.authoritative_blind_cohort, 'table/raw blind cohort');
  equal(aggregate.authoritative_blind_cohort, raw.authoritative_blind_cohort, 'aggregate/raw blind cohort');
  requireCondition(markdown.includes(`源快照：${snapshot}。数据口径：${raw.metrics_revision}。表格生成：${report.generated_at}。`), 'Markdown snapshot metadata');
  requireCondition(markdown.includes(`独立主观评价来源：${raw.authoritative_blind_cohort}；`), 'Markdown authoritative blind cohort');
  equal(report.model_calls, 0, 'table model calls');
  return { declared_source_hashes: Object.keys(report.source_sha256).length, source_snapshot: snapshot };
});

await check('Formal completed inventories agree with policy and raw', async () => {
  equal(policy.accepted_current_run, { total: 27, initial_baseline_AB: 18, browser_opera_v2_C: 9 }, 'formal policy counts');
  equal(expectedIDs.length, 27, 'policy formal count');
  equal(report.formal.length, 9, 'formal table groups');
  const explicitIDs = ['A', 'B', 'C'].flatMap(caseID => ['original', 'skill', 'loom'].flatMap(group => [1, 2, 3].map(repetition => `formal-${caseID}-${group}-${caseID === 'C' ? 200 + repetition : String(repetition).padStart(2, '0')}`)));
  sameIDs(expectedIDs, explicitIDs, '18 initial A/B plus C201..203');
  sameIDs(formalIDs, expectedIDs, 'selected formal inventory');
  sameIDs(raw.trials.filter(row => row.execution_type === 'real_model').map(row => row.id), expectedIDs, 'raw formal inventory');
  sameIDs(aggregate.summary.flatMap(row => row.trial_ids), raw.trials.map(row => row.id), 'aggregate/raw whole inventory');
  equal(new Set(raw.trials.map(row => row.id)).size, raw.trials.length, 'raw IDs unique');
  for (const { entry, rows } of formal) {
    const planned = Object.entries(policy.expected_trial_cohorts).filter(([, value]) => value.case_id === entry.case_id && value.group_id === entry.group_id).map(([id]) => id);
    sameIDs(entry.planned_ids, planned, `${label(entry)} planned IDs`);
    sameIDs(entry.trial_ids, rows.map(row => row.id), `${label(entry)} completed IDs`);
    equal(entry.expected_n, 3, `${label(entry)} planned n`);
    equal(entry.n, rows.length, `${label(entry)} completed n`);
    for (const row of rows) {
      equal(cohort(row), row.case_id === 'C' ? 'browser-opera-v2' : 'initial-baseline', `${row.id} cohort`);
      const external = await json(row.artifacts.external_evaluation);
      evaluationCounts(external, `${row.id} retained external checks`);
      equal(row.acceptance, { passed: external.passed, passed_checks: external.passedChecks, total_checks: external.total }, `${row.id} acceptance`);
    }
  }
  for (const key of ['missing_formal', 'unselected_formal', 'unselected_reuse', 'incomplete_attempts', 'unevaluated_trials', 'failures']) equal(report[key], [], key);
  equal(raw.incomplete_attempts, [], 'raw incomplete');
  equal(aggregate.incomplete_attempts, [], 'aggregate incomplete');
  markdownTable(['Case / 组', '完成 n / 计划', '检查通过/总数', '外验成功/已验', 'runtime 成功/有记录', '执行时间秒', '端到端秒'], formal.map(({ entry, rows }) => {
    const value = metrics(rows, entry.case_id);
    return [label(entry), `${value.n}/${entry.expected_n}`, counts(value.checks.passed, value.checks.total), `${value.independent_successes}/${value.independent_evaluated}`, `${value.runtime_successes}/${value.runtime_measured}`, display(value.execution_seconds), display(value.end_to_end_seconds)];
  }));
  markdownTable(['失败 ID', '类型 / cohort', 'runtime / 外验', '原因 / 失败检查'], []);
  markdownTable(['正式计划尚未完成 ID', 'cohort', '状态'], []);
  for (const sentence of ['源快照进行中：无。', '有 trial 但外验未测量：无。', '正式完成但不在当前 cohort：无。', '复用完成但不在当前 cohort：无。']) requireCondition(markdown.includes(sentence), sentence);
  return { formal: 27, initial_AB: 18, browser_opera_v2_C: 9, groups: 9, missing: 0 };
});

await check('Per-case group time and complete token mean agree with canonical aggregate', async () => {
  for (const summary of aggregate.summary) aggregateMetrics(summary, raw.trials.filter(row => row.execution_type === summary.execution_type && row.case_id === summary.case_id && row.group_id === summary.group_id));
  for (const { entry, rows } of formal) equal(entry, metrics(rows, entry.case_id), label(entry));
  for (const row of [...raw.trials, ...raw.aborted_attempts]) {
    for (const field of fields) {
      const coverage = row.token_usage_field_coverage[field];
      equal(coverage.started_sessions, row.started_agent_sessions, `${row.id}/${field} started coverage`);
      equal(coverage.unknown_sessions, Math.max(0, row.started_agent_sessions - coverage.fully_reported_sessions), `${row.id}/${field} missing coverage`);
      requireCondition(!coverage.complete || (coverage.started_sessions > 0 && coverage.fully_reported_sessions === coverage.started_sessions && Number.isFinite(row.token_usage?.[field])), `${row.id}/${field} complete field is observed`);
    }
    requireCondition(row.completed_agent_sessions <= row.started_agent_sessions, `${row.id} completed/started sessions`);
  }
  markdownTable(['Case / 组', 'sessions started/completed', '会话计数覆盖', '工具 calls', '工具计数不完整 run', 'session 外秒'], formal.map(({ entry, rows }) => {
    const value = metrics(rows, entry.case_id);
    return [label(entry), `${number(value.sessions_started, 0)}/${number(value.sessions_completed, 0)}`, `${value.session_count_coverage}/${value.n}`, number(value.tool_calls, 0), `${value.tool_calls_incomplete_runs}/${value.n}`, display(value.outside_session_seconds)];
  }));
  markdownTable(['Case / 组', '字段', '完整均值 [范围]; n', '部分观测下界均值 [范围]; n', '缺字段 run', '完整会话/启动会话'], formal.flatMap(({ entry, rows }) => fields.map(field => {
    const value = tokens(rows).by_field[field];
    return [label(entry), field, display(value.complete, 0), display(value.partial_observed_lower_bound, 0), `${value.missing_runs}/${rows.length}`, `${number(value.session_coverage.fully_reported, 0)}/${number(value.session_coverage.started, 0)}`];
  })));
  for (const { entry, rows } of formal.filter(({ entry }) => entry.case_id === 'C')) {
    const phases = await Promise.all(rows.map(async row => ({ id: row.id, ...await phaseEvidence(row) })));
    equal(entry.phase_evidence, phases, `${label(entry)} phase evidence`);
    equal(entry.evaluator_rounds, stats(phases.map(phase => phase.evaluator_rounds)), `${label(entry)} evaluator rounds`);
    equal(entry.correction_rounds, stats(phases.map(phase => phase.correction_rounds)), `${label(entry)} correction rounds`);
  }
  markdownTable(['Case / 组', '评审轮次均值 [范围]; n', '纠正轮次均值 [范围]; n'], report.formal.filter(entry => entry.case_id === 'C').map(entry => [label(entry), display(entry.evaluator_rounds), display(entry.correction_rounds)]));
  const smoke = raw.trials.filter(row => row.execution_type === 'real_model_smoke');
  sameIDs(report.smoke.map(row => row.id), smoke.map(row => row.id), 'smoke inventory');
  for (const entry of report.smoke) equal(entry.metrics, metrics([smoke.find(row => row.id === entry.id)], entry.case_id), `${entry.id} metrics`);
  markdownTable(['ID', 'cohort', '执行秒', 'sessions started/completed', '工具 calls', 'runtime'], report.smoke.map(entry => [entry.id, entry.cohort, display(entry.metrics.execution_seconds), `${number(entry.metrics.sessions_started, 0)}/${number(entry.metrics.sessions_completed, 0)}`, number(entry.metrics.tool_calls, 0), `${entry.metrics.runtime_successes}/${entry.metrics.runtime_measured}`]));
  return { aggregate_groups: aggregate.summary.length, formal_groups: formal.length, token_fields_per_group: fields.length, smoke_records: smoke.length, sessions_and_tools_checked: true };
});

await check('Interrupted B usage retained as partial lower bound', async () => {
  const interrupted = raw.trials.filter(row => row.execution_type === 'real_model' && row.case_id === 'B');
  equal(interrupted.length, 9, 'B interrupted formal count');
  for (const row of interrupted) {
    equal(row.recovery, { injected: true, runtime_resumed: true, independently_verified: true }, `${row.id} recovery`);
    equal(row.started_agent_sessions, 5, `${row.id} started sessions`);
    equal(row.completed_agent_sessions, 4, `${row.id} completed sessions`);
    equal(row.outside_codex_session_ms, null, `${row.id} incomplete outside-session time`);
    for (const field of fields) equal(row.token_usage_field_coverage[field], { fully_reported_sessions: 4, started_sessions: 5, unknown_sessions: 1, complete: false }, `${row.id}/${field} interrupted coverage`);
  }
  for (const { entry } of formal.filter(({ entry }) => entry.case_id === 'B')) for (const field of fields) {
    equal(entry.tokens.by_field[field].complete, { n: 0, mean: null, range: null }, `${label(entry)}/${field} no complete-cost mean`);
    equal(entry.tokens.by_field[field].partial_observed_lower_bound.n, 3, `${label(entry)}/${field} lower-bound n`);
    equal(entry.tokens.by_field[field].session_coverage, { fully_reported: 12, started: 15 }, `${label(entry)}/${field} session coverage`);
  }
  const recoveryRows = raw.trials.filter(row => row.case_id === 'B' && row.execution_type !== 'real_model_smoke');
  sameIDs(report.recovery.map(row => row.id), recoveryRows.map(row => row.id), 'recovery inventory');
  for (const entry of report.recovery) {
    const row = recoveryRows.find(row => row.id === entry.id);
    equal(entry, { injected: row.recovery?.injected ?? null, kind: row.recovery?.kind ?? null, processes_proven_absent: row.recovery?.stop_proof?.filter(proof => proof.absent === true).length ?? null, process_proofs: row.recovery?.stop_proof?.length ?? null, runtime_resumed: row.recovery?.runtime_resumed ?? null, independently_verified: row.recovery?.independently_verified ?? null, phases: await phaseEvidence(row), duplicate_business_side_effects: null }, `${entry.id} recovery evidence`);
  }
  markdownTable(['ID', '注入终止', 'absent 进程证据/总数', 'runtime 续跑', '独立验证', '阶段 started/completed/skipped'], report.recovery.map(entry => [entry.id, yes(entry.injected), `${number(entry.processes_proven_absent, 0)}/${number(entry.process_proofs, 0)}`, yes(entry.runtime_resumed), yes(entry.independently_verified), entry.phases.measured ? Object.entries(entry.phases.roles).map(([role, value]) => `${role}:${value.started}/${value.completed}/${value.skipped_committed}`).join('; ') : unknown]));
  return { interrupted_formal_runs: 9, groups: 3, per_group_complete_runs: 0, per_group_partial_runs: 3, per_group_fully_reported_sessions: 12, per_group_started_sessions: 15 };
});

await check('Actual blind-review statistics and missing values remain consistent', async () => {
  equal(raw.authoritative_blind_cohort, 'blind-v2', 'authoritative executable-preserving cohort');
  equal(report.pending_blind_reviews, [], 'pending blind reviews');
  let dimensionCells = 0;
  for (const { entry, rows } of formal) {
    const calculated = metrics(rows, entry.case_id);
    const summary = aggregate.summary.find(item => item.execution_type === 'real_model' && item.case_id === entry.case_id && item.group_id === entry.group_id);
    equal(entry.subjective_completed, 3, `${label(entry)} completed blind reviews`);
    equal(entry.subjective_assessable, 3, `${label(entry)} assessable blind reviews`);
    equal(entry.subjective_dimensions, calculated.subjective_dimensions, `${label(entry)} blind n/mean/range`);
    equal(summary, { independent_subjective_reviews: calculated.subjective_completed, subjective_assessable_reviews: calculated.subjective_assessable, critical_defects: calculated.critical_defects, critical_defect_count_samples: calculated.critical_defect_samples }, `${label(entry)} aggregate blind counts`);
    for (const row of rows) {
      const review = row.independent_subjective_evaluation;
      equal(review.cohort, 'blind-v2', `${row.id} blind cohort`);
      const assessment = await json(review.assessment_path);
      equal(review, { opaque_id: assessment.opaque_id, assessable: assessment.assessable, scores: assessment.scores, critical_defect_count: assessment.critical_defects?.length ?? null }, `${row.id} retained assessment`);
      for (const dimension of dimensions[row.case_id]) requireCondition(review.scores?.[dimension] == null || (Number.isFinite(review.scores[dimension]) && review.scores[dimension] >= 0 && review.scores[dimension] <= 5), `${row.id}/${dimension} score bounds`);
    }
    for (const [dimension, statistic] of Object.entries(calculated.subjective_dimensions)) {
      equal(summary.mean_subjective_dimensions[dimension], statistic.mean, `${label(entry)}/${dimension} aggregate mean`);
      equal(summary.subjective_dimension_samples[dimension], statistic.n, `${label(entry)}/${dimension} aggregate n`);
      if (statistic.n === 0) equal(statistic, { n: 0, mean: null, range: null }, `${label(entry)}/${dimension} missing scores`);
      dimensionCells++;
    }
    const composites = rows.map(row => dimensions[row.case_id].every(dimension => Number.isFinite(row.independent_subjective_evaluation.scores?.[dimension])) ? stats(dimensions[row.case_id].map(dimension => row.independent_subjective_evaluation.scores[dimension])).mean : null);
    const composite = stats(composites);
    equal(summary, { mean_subjective_composite: composite.mean, range_subjective_composite: composite.range, subjective_composite_samples: composite.n }, `${label(entry)} descriptive composite`);
  }
  markdownTable(['Case / 组', '已完成/可评', '维度', '分数均值 [范围]; n', '严重缺陷数/有记录 n'], formal.flatMap(({ entry, rows }) => {
    const value = metrics(rows, entry.case_id);
    return Object.entries(value.subjective_dimensions).map(([dimension, statistic]) => [label(entry), `${value.subjective_completed}/${value.subjective_assessable}`, dimension, display(statistic, 2), `${number(value.critical_defects, 0)}/${value.critical_defect_samples}`]);
  }));
  requireCondition(markdown.includes('待完成盲评：无已完成正式 trial 待评。'), 'Markdown pending review state');
  return { authoritative_cohort: 'blind-v2', completed: 27, assessable: 27, dimension_statistics: dimensionCells, pending: 0 };
});

await check('Human interventions and API requests remain unknown', async () => {
  const allMetrics = [...report.formal, ...report.reuse.map(row => row.metrics), ...report.aborted_attempts.map(row => row.metrics), ...report.smoke.map(row => row.metrics), ...report.unselected_formal.map(row => row.metrics), ...report.unselected_reuse.map(row => row.metrics), ...report.failures.map(row => row.metrics)];
  for (const [index, value] of allMetrics.entries()) equal(value, { human_interventions: null, actual_api_requests: null }, `table metrics ${index}`);
  for (const summary of aggregate.summary) equal(summary, { human_interventions: null, actual_model_requests: null }, `aggregate ${summary.execution_type}/${summary.case_id}/${summary.group_id}`);
  for (const row of [...raw.trials, ...raw.aborted_attempts]) equal(row.actual_model_request_count, null, `${row.id} actual API requests`);
  requireCondition(markdown.includes('API 请求数和人工介入总次数均未测量，不以 runner 的零初值代替。'), 'Markdown unknown-count boundary');
  return { table_metric_records: allMetrics.length, aggregate_groups: aggregate.summary.length, raw_records: raw.trials.length + raw.aborted_attempts.length, inferred_zeros: 0 };
});

await check('Aborted C diagnostic outcomes excluded from formal success', async () => {
  sameIDs(raw.aborted_attempts.map(row => row.id), ['formal-C-original-01', 'formal-C-skill-01', 'reuse-C-original-01'], 'fixed aborted inventory');
  sameIDs(report.aborted_attempts.map(row => row.id), raw.aborted_attempts.map(row => row.id), 'table/raw abort inventory');
  equal(aggregate.aborted_attempts, raw.aborted_attempts, 'aggregate/raw abort records');
  const classifications = { total_records: raw.aborted_attempts.length, model_started_aborts: 0, zero_model_administrative_transitions: 0, unclassified: 0 };
  for (const entry of report.aborted_attempts) {
    const row = raw.aborted_attempts.find(row => row.id === entry.id);
    const kind = row.started_agent_sessions > 0 ? 'model_started_abort' : row.started_agent_sessions === 0 && row.abort?.classification?.startsWith('administrative_') ? 'zero_model_administrative_transition' : 'unclassified';
    classifications[kind === 'model_started_abort' ? 'model_started_aborts' : kind === 'zero_model_administrative_transition' ? 'zero_model_administrative_transitions' : 'unclassified']++;
    requireCondition(!formalIDs.includes(row.id) && !raw.trials.some(trial => trial.id === row.id), `${row.id} excluded from completed trials`);
    equal(entry, { attempt_kind: kind, classification: row.abort.classification, reason: row.abort.reason, duration_until_abort_seconds: seconds(row.duration_until_abort_ms), professional_outcome: null, counts_as_formal_sample: false, metrics: metrics([row], row.case_id), phases: await phaseEvidence(row) }, `${row.id} abort metrics`);
    if (kind === 'model_started_abort') {
      const diagnostic = await json(row.diagnostic_evaluation);
      equal(entry.diagnostic, diagnostic, `${row.id} retained diagnosis`);
      evaluationCounts(diagnostic, `${row.id} diagnostic checks`);
    } else equal(entry.diagnostic, null, `${row.id} unmeasured administrative diagnosis`);
  }
  equal(classifications, { total_records: 3, model_started_aborts: 2, zero_model_administrative_transitions: 1, unclassified: 0 }, 'abort classification totals');
  equal(report.aborted_record_counts, classifications, 'reported abort classification totals');
  markdownTable(['ID', '性质 / 原分类', '中止秒', 'sessions started/completed', '已观测 input/output（下界）', '字段完整会话/启动', '工具 calls', '评审/纠正轮次', '中间产物诊断'], report.aborted_attempts.map(entry => {
    const value = entry.metrics.tokens.by_field;
    return [entry.id, `${{ model_started_abort: '真实模型中止', zero_model_administrative_transition: '零模型行政切换', unclassified: '未分类' }[entry.attempt_kind]} / ${entry.classification ?? unknown}`, number(entry.duration_until_abort_seconds), `${number(entry.metrics.sessions_started, 0)}/${number(entry.metrics.sessions_completed, 0)}`, `${number(value.input_tokens.partial_observed_lower_bound.mean ?? value.input_tokens.complete.mean, 0)} / ${number(value.output_tokens.partial_observed_lower_bound.mean ?? value.output_tokens.complete.mean, 0)}`, `${number(value.input_tokens.session_coverage.fully_reported, 0)}/${number(value.input_tokens.session_coverage.started, 0)}`, number(entry.metrics.tool_calls, 0) + (entry.metrics.tool_calls_incomplete_runs ? '（不完整）' : ''), entry.phases.measured ? `${entry.phases.evaluator_rounds}/${entry.phases.correction_rounds}` : unknown, counts(entry.diagnostic?.passedChecks, entry.diagnostic?.total)];
  }));
  requireCondition(markdown.includes('共 3 条终止记录：2 个已启动真实模型的 C 中止尝试、1 个零模型行政调度切换；未分类 0 条。'), 'Markdown abort classification counts');
  return classifications;
});

await check('Reuse table contains nine tasks with actual baseline and incremental results', async () => {
  const expectedReuse = Object.entries(policy.expected_trial_cohorts).filter(([, value]) => value.repetition === 1).map(([id]) => id.replace(/^formal-/, 'reuse-'));
  sameIDs(report.reuse.map(row => row.id), expectedReuse, 'nine planned reuse tasks');
  sameIDs(raw.trials.filter(row => row.execution_type === 'real_model_reuse').map(row => row.id), expectedReuse, 'raw reuse inventory');
  equal(report.reuse.length, 9, 'reuse count');
  for (const entry of report.reuse) {
    const row = raw.trials.find(row => row.id === entry.id && row.execution_type === 'real_model_reuse');
    equal(entry.cohort, cohort(row), `${entry.id} cohort`);
    equal(entry.state, 'completed_record', `${entry.id} completed record`);
    equal(entry.metrics, metrics([row], row.case_id), `${entry.id} metrics`);
    const external = await json(row.artifacts.external_evaluation);
    evaluationCounts(external, `${entry.id} retained reuse checks`);
    equal(entry, { baseline: external.baseline ?? null, incremental: external.incremental ?? null, baseline_skipped: external.baselineSkipped ?? null }, `${entry.id} retained reuse result`);
    for (const [field, scope] of [['baseline', 'frozen-baseline'], ['incremental', 'reuse-increment']]) {
      const scoped = external.checks.filter(check => check.scope === scope);
      const passed = scoped.filter(check => check.passed === true).length;
      const failed = scoped.filter(check => check.passed === false).length;
      equal(external[field], { passedChecks: passed, total: scoped.length, failed, passed: scoped.length > 0 && failed === 0 }, `${entry.id}/${field} actual scoped checks`);
    }
    const baseline = await json(external.baseline.path);
    evaluationCounts(baseline, `${entry.id} retained baseline checks`);
    equal(external.baseline, { passed: baseline.passed, passedChecks: baseline.passedChecks, total: baseline.total, failed: baseline.failed }, `${entry.id} baseline file matches reuse summary`);
    const verified = typeof external.baseline?.passed === 'boolean' && typeof external.incremental?.passed === 'boolean' ? external.baselineSkipped === false && external.baseline.passed && external.incremental.passed : null;
    equal(entry.full_reuse_verified, verified, `${entry.id} full reuse gate`);
    equal(entry.metrics.subjective_completed, 0, `${entry.id} no reuse blind review`);
    for (const [dimension, statistic] of Object.entries(entry.metrics.subjective_dimensions)) equal(statistic, { n: 0, mean: null, range: null }, `${entry.id}/${dimension} missing subjective score`);
  }
  markdownTable(['Case / 组', 'ID / 状态', 'baseline', '新增检查', '完整复用通过', 'runtime', '执行秒', 'sessions started/completed', '工具 calls / 完整性'], report.reuse.map(entry => [label(entry), `${entry.id} / 已有完成记录`, counts(entry.baseline?.passedChecks, entry.baseline?.total), counts(entry.incremental?.passedChecks, entry.incremental?.total), yes(entry.full_reuse_verified), entry.metrics.runtime_measured ? `${entry.metrics.runtime_successes}/${entry.metrics.runtime_measured}` : unknown, display(entry.metrics.execution_seconds), `${number(entry.metrics.sessions_started, 0)}/${number(entry.metrics.sessions_completed, 0)}`, `${number(entry.metrics.tool_calls, 0)} / ${entry.metrics.tool_calls_incomplete_runs ? '不完整' : '完整可见事件'}`]));
  markdownTable(['复用 ID', '字段', '完整均值 [范围]; n', '部分下界均值 [范围]; n', '完整会话/启动'], report.reuse.flatMap(entry => fields.map(field => {
    const value = entry.metrics.tokens.by_field[field];
    return [entry.id, field, display(value.complete, 0), display(value.partial_observed_lower_bound, 0), `${number(value.session_coverage.fully_reported, 0)}/${number(value.session_coverage.started, 0)}`];
  })));
  return { planned: 9, completed: report.reuse.filter(row => row.state === 'completed_record').length, baseline_and_incremental_verified: report.reuse.filter(row => row.full_reuse_verified === true).length, baseline_skipped: report.reuse.filter(row => row.baseline_skipped === true).length, missing_incremental: report.reuse.filter(row => row.incremental === null).length };
});

// Inputs are checked again after all read-only comparisons, before writing the sole output.
active = checks[0];
active.errors ??= [];
for (const [file, initial] of inputs) requireCondition(hash(await readFile(file, 'utf8')) === initial.sha256, `Source changed during validation: ${path.relative(base, file)}`);
active.assertions += inputs.size;
active.passed = active.errors.length === 0;
active.details.all_read_inputs_unchanged = active.passed;
active.details.read_input_count = inputs.size;
if (active.passed) delete active.errors;
const sourceHashes = Object.fromEntries(primaryPaths.map(file => [file, inputs.get(path.resolve(base, file)).sha256]));
const result = {
  schema: 'intloom-v2-comparison-tables-validation/1',
  at: new Date().toISOString(), source_snapshot: snapshot,
  metrics_revision: raw.metrics_revision, authoritative_blind_cohort: raw.authoritative_blind_cohort,
  validator: 'execution/validate-report-tables.mjs', validator_sha256: hash(await readFile(fileURLToPath(import.meta.url))),
  command: 'bun execution/validate-report-tables.mjs', model_calls: 0, browser_calls: 0,
  passed: checks.every(check => check.passed), checks,
  markdown_validation: { tables: markdownTables, data_rows: markdownRows },
  source_sha256: sourceHashes,
  validated_input_sha256: Object.fromEntries([...inputs].map(([file, value]) => [path.relative(base, file), value.sha256])),
  notes: 'Final-snapshot consistency validation only. Means, ranges, coverage and counts are independently recomputed from retained raw rows; retained evaluation and phase files are read but never executed. Only this validation JSON is written. No aggregate, table, mechanism, model, browser or product tests run.',
};
await writeFile(path.join(base, 'reports/comparison-tables.validation.json'), JSON.stringify(result, null, 2) + '\n');
console.log(JSON.stringify({ passed: result.passed, source_snapshot: snapshot, checks: checks.map(({ name, passed, errors }) => ({ name, passed, ...(errors ? { errors } : {}) })), markdown_validation: result.markdown_validation, source_sha256: sourceHashes }));
if (!result.passed) process.exitCode = 1;
