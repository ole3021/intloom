#!/usr/bin/env node
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { meanFinite, rangeFinite, summarizeTokenRows } from './reporting-metrics.mjs';

const base = path.resolve(fileURLToPath(new URL('..', import.meta.url)));
const args = process.argv.slice(2);
if (args.length) throw new Error('Usage: node execution/report-tables.mjs (run aggregate.mjs first, sequentially)');
const hashes = {};
const sha = text => createHash('sha256').update(text).digest('hex');
async function input(file, optional = false) {
  try { const text = await readFile(file, 'utf8'); hashes[path.relative(base, file)] = sha(text); return JSON.parse(text); }
  catch (error) { if (optional && error.code === 'ENOENT') return null; throw error; }
}
const rawPath = path.join(base, 'results/raw-results.json');
const aggregatePath = path.join(base, 'reports/aggregate.json');
const raw = await input(rawPath), aggregate = await input(aggregatePath);
if (raw.generated_at !== aggregate.generated_at || raw.metrics_revision !== aggregate.metrics_revision) throw new Error('Mixed aggregate snapshots: run aggregate.mjs then report-tables.mjs sequentially.');
if (raw.authoritative_blind_cohort !== aggregate.authoritative_blind_cohort) throw new Error('Mixed subjective evaluation cohorts');
const rawIDs = raw.trials.map(t => t.id).sort();
const aggregateIDs = aggregate.summary.flatMap(s => s.trial_ids).sort();
if (JSON.stringify(rawIDs) !== JSON.stringify(aggregateIDs)) throw new Error('aggregate/raw trial inventories disagree');
const policy = await input(path.join(base, 'evaluation/blind/cohort-policy.json'));
const expected = policy.expected_trial_cohorts;
const dimensions = {
  A: ['api_diagnostics', 'module_cohesion', 'readme_usability', 'regression_tests'],
  B: ['issue_dependency_semantics', 'persistent_progress', 'readme_usability', 'regression_tests'],
  C: ['professional', 'visual', 'usability'],
};
const fields = ['input_tokens', 'cached_input_tokens', 'cache_write_input_tokens', 'output_tokens', 'reasoning_output_tokens'];
const groupNames = { original: 'Original', skill: 'Skill', loom: 'Loom' };
const cohort = t => t.cohort ?? t.batch ?? 'initial-baseline';
const stat = values => ({ n: values.filter(Number.isFinite).length, mean: meanFinite(values), range: rangeFinite(values) });
const observedSum = values => { const v = values.filter(Number.isFinite); return v.length ? v.reduce((a, b) => a + b, 0) : null; };
const seconds = v => Number.isFinite(v) ? v / 1000 : null;
const issues = [...(raw.aggregation_issues ?? [])];
const supplementReadAt = new Date().toISOString();

async function phases(t) {
  const file = path.join(t.artifacts?.logs ?? path.join(base, 'results', t.id, 'logs'), 'phases.jsonl');
  let text;
  try { text = await readFile(file, 'utf8'); } catch (e) { if (e.code === 'ENOENT') return { measured: false, roles: {}, issue: 'missing phase log' }; throw e; }
  hashes[path.relative(base, file)] = sha(text);
  const roles = {};
  const errors = [];
  for (const [i, line] of text.split('\n').entries()) {
    if (!line.trim()) continue;
    let event;
    try { event = JSON.parse(line); } catch { errors.push('invalid JSONL at line ' + (i + 1)); continue; }
    if (!event.role) continue;
    const counts = roles[event.role] ??= { started: 0, completed: 0, skipped_committed: 0 };
    if (event.event === 'start') counts.started++;
    if (event.event === 'complete') counts.completed++;
    if (event.event === 'skip_committed') counts.skipped_committed++;
  }
  if (errors.length) issues.push({ id: t.id, file, errors });
  const matching = prefix => Object.entries(roles).filter(([role]) => role.startsWith(prefix));
  const rounds = prefix => matching(prefix).filter(([, n]) => n.started > 0).length;
  return { measured: true, roles, errors, evaluator_rounds: rounds('evaluator-'), correction_rounds: rounds('correction-'), evaluator_sessions_started: observedSum(matching('evaluator-').map(([, n]) => n.started)) ?? 0, correction_sessions_started: observedSum(matching('correction-').map(([, n]) => n.started)) ?? 0 };
}
function tokenStats(rows) {
  const canonical = summarizeTokenRows(rows);
  const byField = Object.fromEntries(fields.map(field => {
    const complete = rows.filter(t => t.token_usage_field_coverage?.[field]?.complete === true && Number.isFinite(t.token_usage?.[field]));
    const partial = rows.filter(t => t.token_usage_field_coverage?.[field]?.complete !== true && Number.isFinite(t.token_usage?.[field]));
    return [field, { complete: stat(complete.map(t => t.token_usage[field])), partial_observed_lower_bound: stat(partial.map(t => t.token_usage[field])), missing_runs: rows.filter(t => !Number.isFinite(t.token_usage?.[field])).length, session_coverage: { fully_reported: observedSum(rows.map(t => t.token_usage_field_coverage?.[field]?.fully_reported_sessions)), started: observedSum(rows.map(t => t.token_usage_field_coverage?.[field]?.started_sessions)) } }];
  }));
  return { ...canonical, by_field: byField };
}
function metrics(rows, caseID) {
  const evaluated = rows.filter(t => typeof t.acceptance?.passed === 'boolean');
  const numericChecks = rows.filter(t => Number.isFinite(t.acceptance?.passed_checks) && Number.isFinite(t.acceptance?.total_checks));
  const reviews = rows.filter(t => t.independent_subjective_evaluation?.status === 'completed' && t.independent_subjective_evaluation?.assessable === true);
  return {
    n: rows.length, trial_ids: rows.map(t => t.id), cohorts: [...new Set(rows.map(cohort))],
    independent_evaluated: evaluated.length, independent_successes: evaluated.filter(t => t.acceptance.passed).length,
    checks: { passed: observedSum(numericChecks.map(t => t.acceptance.passed_checks)), total: observedSum(numericChecks.map(t => t.acceptance.total_checks)), measured_runs: numericChecks.length },
    runtime_successes: rows.filter(t => t.runtime_reported_success === true).length,
    runtime_measured: rows.filter(t => typeof t.runtime_reported_success === 'boolean').length,
    execution_seconds: stat(rows.map(t => seconds(t.execution_duration_ms))), end_to_end_seconds: stat(rows.map(t => seconds(t.duration_ms))),
    outside_session_seconds: stat(rows.map(t => seconds(t.outside_codex_session_ms))),
    sessions_started: observedSum(rows.map(t => t.started_agent_sessions)), sessions_completed: observedSum(rows.map(t => t.completed_agent_sessions)),
    session_count_coverage: rows.filter(t => Number.isFinite(t.started_agent_sessions) && Number.isFinite(t.completed_agent_sessions)).length,
    tokens: tokenStats(rows), tool_calls: observedSum(rows.map(t => t.tool_calls)), tool_calls_measured_runs: rows.filter(t => Number.isFinite(t.tool_calls)).length,
    tool_calls_incomplete_runs: rows.filter(t => t.tool_calls_completeness !== 'complete_observed_cli_events').length,
    subjective_completed: rows.filter(t => t.independent_subjective_evaluation?.status === 'completed').length,
    subjective_assessable: reviews.length,
    subjective_dimensions: Object.fromEntries(dimensions[caseID].map(d => [d, stat(reviews.map(t => t.independent_subjective_evaluation.scores?.[d]))])),
    critical_defects: observedSum(reviews.map(t => t.independent_subjective_evaluation.critical_defect_count)),
    critical_defect_samples: reviews.filter(t => Number.isFinite(t.independent_subjective_evaluation.critical_defect_count)).length,
    human_interventions: null, actual_api_requests: null,
  };
}
const formal = [];
for (const caseID of ['A', 'B', 'C']) for (const groupID of ['original', 'skill', 'loom']) {
  const ids = Object.entries(expected).filter(([, v]) => v.case_id === caseID && v.group_id === groupID).map(([id]) => id);
  const rows = raw.trials.filter(t => t.execution_type === 'real_model' && ids.includes(t.id) && cohort(t) === expected[t.id].cohort);
  const entry = { case_id: caseID, group_id: groupID, expected_n: ids.length, planned_ids: ids, ...metrics(rows, caseID) };
  if (caseID === 'C') {
    entry.phase_evidence = await Promise.all(rows.map(async t => ({ id: t.id, ...await phases(t) })));
    entry.evaluator_rounds = stat(entry.phase_evidence.map(p => p.measured ? p.evaluator_rounds : null));
    entry.correction_rounds = stat(entry.phase_evidence.map(p => p.measured ? p.correction_rounds : null));
  }
  formal.push(entry);
}
const incomplete = new Set(raw.incomplete_attempts ?? []);
const formalIDs = new Set(formal.flatMap(s => s.trial_ids));
const missingFormal = Object.entries(expected).filter(([id]) => !formalIDs.has(id)).map(([id, item]) => ({ id, ...item, state: incomplete.has(id) ? 'in_progress_at_snapshot' : 'not_completed_at_snapshot' }));
const unselectedFormal = raw.trials.filter(t => t.execution_type === 'real_model' && !formalIDs.has(t.id)).map(t => ({ id: t.id, cohort: cohort(t), reason: 'Not in current expected cohort; excluded from primary table', metrics: metrics([t], t.case_id) }));
const reuse = [];
for (const caseID of ['A', 'B', 'C']) for (const groupID of ['original', 'skill', 'loom']) {
  const target = Object.entries(expected).find(([, v]) => v.case_id === caseID && v.group_id === groupID && v.repetition === 1);
  const id = target[0].replace(/^formal-/, 'reuse-');
  const row = raw.trials.find(t => t.id === id && t.execution_type === 'real_model_reuse' && cohort(t) === target[1].cohort);
  const external = row?.artifacts?.external_evaluation ? await input(row.artifacts.external_evaluation, true) : null;
  reuse.push({ id, case_id: caseID, group_id: groupID, cohort: target[1].cohort, state: row ? 'completed_record' : incomplete.has(id) ? 'in_progress_at_snapshot' : 'not_completed_at_snapshot', metrics: metrics(row ? [row] : [], caseID), baseline: external?.baseline ?? null, incremental: external?.incremental ?? null, baseline_skipped: external?.baselineSkipped ?? null, full_reuse_verified: typeof external?.baseline?.passed === 'boolean' && typeof external?.incremental?.passed === 'boolean' ? external?.baselineSkipped === false && external.baseline.passed && external.incremental.passed : null });
}
const recovery = await Promise.all(raw.trials.filter(t => t.case_id === 'B' && t.execution_type !== 'real_model_smoke').map(async t => ({ id: t.id, execution_type: t.execution_type, cohort: cohort(t), injected: t.recovery?.injected ?? null, kind: t.recovery?.kind ?? null, processes_proven_absent: t.recovery?.stop_proof?.filter(p => p.absent === true).length ?? null, process_proofs: t.recovery?.stop_proof?.length ?? null, runtime_resumed: t.recovery?.runtime_resumed ?? null, independently_verified: t.recovery?.independently_verified ?? null, phases: await phases(t), duplicate_business_side_effects: null })));
const aborted = await Promise.all((raw.aborted_attempts ?? []).map(async t => ({ id: t.id, case_id: t.case_id, group_id: t.group_id, cohort: cohort(t), reason: t.abort?.reason ?? null, classification: t.abort?.classification ?? null, attempt_kind: t.started_agent_sessions > 0 ? 'model_started_abort' : t.started_agent_sessions === 0 && t.abort?.classification?.startsWith('administrative_') ? 'zero_model_administrative_transition' : 'unclassified', duration_until_abort_seconds: seconds(t.duration_until_abort_ms), metrics: metrics([t], t.case_id), phases: await phases(t), diagnostic: t.diagnostic_evaluation ? await input(t.diagnostic_evaluation, true) : null, professional_outcome: null, counts_as_formal_sample: false })));
const abortCounts = { total_records: aborted.length, model_started_aborts: aborted.filter(t => t.attempt_kind === 'model_started_abort').length, zero_model_administrative_transitions: aborted.filter(t => t.attempt_kind === 'zero_model_administrative_transition').length, unclassified: aborted.filter(t => t.attempt_kind === 'unclassified').length };
const failureRows = [];
for (const t of raw.trials) {
  if (!t.failure_reason && t.runtime_reported_success !== false && t.acceptance?.passed !== false) continue;
  const ext = t.artifacts?.external_evaluation ? await input(t.artifacts.external_evaluation, true) : null;
  failureRows.push({ id: t.id, execution_type: t.execution_type, cohort: cohort(t), reason: t.failure_reason ?? null, metrics: metrics([t], t.case_id), runtime_reported_success: t.runtime_reported_success ?? null, acceptance: t.acceptance ?? null, failed_checks: ext?.checks?.filter(c => c.passed === false).map(c => ({ name: c.name ?? c.id, error: c.error ?? c.detail ?? null })) ?? [] });
}
const unselectedReuse = raw.trials.filter(t => t.execution_type === 'real_model_reuse' && !reuse.some(r => r.id === t.id && r.cohort === cohort(t))).map(t => ({ id: t.id, cohort: cohort(t), metrics: metrics([t], t.case_id) }));
const unevaluated = raw.trials.filter(t => typeof t.acceptance?.passed !== 'boolean').map(t => t.id);
const blindPending = raw.trials.filter(t => formalIDs.has(t.id) && t.independent_subjective_evaluation?.status !== 'completed').map(t => ({ id: t.id, state: t.independent_subjective_evaluation?.status ?? 'not_evaluated' }));
const smoke = raw.trials.filter(t => t.execution_type === 'real_model_smoke').map(t => ({ id: t.id, cohort: cohort(t), case_id: t.case_id, group_id: t.group_id, metrics: metrics([t], t.case_id) }));
for (const file of [rawPath, aggregatePath]) if (sha(await readFile(file, 'utf8')) !== hashes[path.relative(base, file)]) throw new Error('Source snapshot changed while reporting. Rerun after aggregate finishes.');
const report = { schema: 'intloom-v2-comparison-tables/1', generated_at: new Date().toISOString(), source_snapshot_at: raw.generated_at, supplemental_read_at: supplementReadAt, metrics_revision: raw.metrics_revision, source_sha256: hashes, formal, reuse, recovery, aborted_attempts: aborted, aborted_record_counts: abortCounts, smoke, failures: failureRows, incomplete_attempts: [...incomplete], missing_formal: missingFormal, unselected_formal: unselectedFormal, unselected_reuse: unselectedReuse, unevaluated_trials: unevaluated, pending_blind_reviews: blindPending, issues, model_calls: 0, notes: ['All values derive from retained evidence; trial and baseline files unchanged.', 'Input includes cached input; output includes reasoning output. Do not add subfields again.', 'Partial token sums are observed lower bounds, not complete costs.', 'No independent human-intervention ledger or actual API request telemetry; both remain null.', 'Small-sample descriptive statistics, no significance claim.', 'Supplemental phase and external-evaluation files are hashed; active incomplete logs are not counted as complete samples.'] };

const unknown = '未测量';
const num = (value, precision = 1) => Number.isFinite(value) ? value.toLocaleString('en-US', { maximumFractionDigits: precision }) : unknown;
const yes = value => value === true ? '是' : value === false ? '否' : unknown;
const displayStat = (s, precision = 1) => s.n ? num(s.mean, precision) + ' [' + s.range.map(v => num(v, precision)).join('–') + ']; n=' + s.n : unknown;
const checks = c => Number.isFinite(c?.passed) && Number.isFinite(c?.total) ? c.passed + '/' + c.total : unknown;
const externalChecks = c => Number.isFinite(c?.passedChecks) && Number.isFinite(c?.total) ? c.passedChecks + '/' + c.total : unknown;
const label = r => r.case_id + ' / ' + groupNames[r.group_id];
const safe = v => String(v ?? unknown).replaceAll('|', '\\|').replaceAll('\n', '<br>');
function table(headers, rows) { return '| ' + headers.join(' | ') + ' |\n| ' + headers.map(() => '---').join(' | ') + ' |\n' + rows.map(row => '| ' + row.map(safe).join(' | ') + ' |').join('\n') + '\n'; }
const md = ['# 实验对照数据表（确定性派生）', '', '源快照：' + raw.generated_at + '。数据口径：' + raw.metrics_revision + '。表格生成：' + report.generated_at + '。', '', '本文件只读既有 aggregate/raw-results 与独立证据；零模型调用。JSON 补充为 comparison-tables.json，包含每项来源 SHA256。未完成样本以源快照为准，不代表当前实时进度。', '', '正式计划为 18 个初始 A/B + 9 个 browser-opera-v2 C（能力包 1.0.2，C201–203）。初始中止 C、1.0.1 smoke、其他批次不计入正式质量均值。API 请求数和人工介入总次数均未测量，不以 runner 的零初值代替。', '', '## 正式样本：客观验收与时间', '', 'n 为已有完成 trial 记录；检查通过数不是独立实验样本数。成功分别列外部验收与 runtime 回报，未验不当失败或成功。时间单位秒，格式为均值 [最小–最大]；n 为该指标实测样本数。', '', table(['Case / 组', '完成 n / 计划', '检查通过/总数', '外验成功/已验', 'runtime 成功/有记录', '执行时间秒', '端到端秒'], formal.map(r => [label(r), r.n + '/' + r.expected_n, checks(r.checks), r.independent_successes + '/' + r.independent_evaluated, r.runtime_successes + '/' + r.runtime_measured, displayStat(r.execution_seconds), displayStat(r.end_to_end_seconds)])), '## 会话、工具与时间边界', '', 'completed session 要求至少一个 turn.completed；它不等于实际 API 请求。工具数为 CLI 可见完成事件，部分日志不完整时只表示已观测数量。session 之外时间含 Git、浏览器、测试和生命周期，不能称作纯 Kernel 开销。', '', table(['Case / 组', 'sessions started/completed', '会话计数覆盖', '工具 calls', '工具计数不完整 run', 'session 外秒'], formal.map(r => [label(r), num(r.sessions_started, 0) + '/' + num(r.sessions_completed, 0), r.session_count_coverage + '/' + r.n, num(r.tool_calls, 0), r.n ? r.tool_calls_incomplete_runs + '/' + r.n : unknown, displayStat(r.outside_session_seconds)])), '## Token 完整均值、部分下界与覆盖', '', '完整均值只用该字段所有已启动会话均完整报告的 run；部分下界只用不完整但有数字的 run。input 包含 cached，output 包含 reasoning，禁止重复相加。未测量不是 0；token 不等于金额。', '', table(['Case / 组', '字段', '完整均值 [范围]; n', '部分观测下界均值 [范围]; n', '缺字段 run', '完整会话/启动会话'], formal.flatMap(r => fields.map(f => { const t = r.tokens.by_field[f]; return [label(r), f, displayStat(t.complete, 0), displayStat(t.partial_observed_lower_bound, 0), t.missing_runs + '/' + r.n, num(t.session_coverage.fully_reported, 0) + '/' + num(t.session_coverage.started, 0)]; }))), '## 独立盲评维度', '', '分数范围 0–5，均值 [范围] 与有效 n。仅使用真实独立模型已完成且可评的结果；未评或缺截图维度保持未测量。小样本描述，不能推导统计显著性。', '', table(['Case / 组', '已完成/可评', '维度', '分数均值 [范围]; n', '严重缺陷数/有记录 n'], formal.flatMap(r => Object.entries(r.subjective_dimensions).map(([d, s]) => [label(r), r.subjective_completed + '/' + r.subjective_assessable, d, displayStat(s, 2), num(r.critical_defects, 0) + '/' + r.critical_defect_samples]))), '## C 内部评审与纠正轮次', '', '来自 phases.jsonl 的不同 evaluator/correction role 启动数量。轮次不是模型 API 请求数；逐次 started/completed 保存在 JSON。', '', table(['Case / 组', '评审轮次均值 [范围]; n', '纠正轮次均值 [范围]; n'], formal.filter(r => r.case_id === 'C').map(r => [label(r), displayStat(r.evaluator_rounds, 1), displayStat(r.correction_rounds, 1)])), '## B 实际中断恢复', '', '仅记录真实进程终止证据、runtime 续跑和最终独立验收；没有业务副作用测量，不能推断“零重复副作用”。', '', table(['ID', '注入终止', 'absent 进程证据/总数', 'runtime 续跑', '独立验证', '阶段 started/completed/skipped'], recovery.map(r => [r.id, yes(r.injected), num(r.processes_proven_absent, 0) + '/' + num(r.process_proofs, 0), yes(r.runtime_resumed), yes(r.independently_verified), r.phases.measured ? Object.entries(r.phases.roles).map(([role, p]) => role + ':' + p.started + '/' + p.completed + '/' + p.skipped_committed).join('; ') : unknown])), '## 九个复用任务', '', '完整复用成功要求 baseline 与 incremental 均实际通过且未跳过 baseline。保留 runtime 与业务验收的区分；复用未进行独立主观盲评。', '', table(['Case / 组', 'ID / 状态', 'baseline', '新增检查', '完整复用通过', 'runtime', '执行秒', 'sessions started/completed', '工具 calls / 完整性'], reuse.map(r => [label(r), r.id + ' / ' + ({ completed_record: '已有完成记录', in_progress_at_snapshot: '进行中', not_completed_at_snapshot: '未完成记录' }[r.state]), externalChecks(r.baseline), externalChecks(r.incremental), r.state === 'completed_record' && r.incremental ? yes(r.full_reuse_verified) : unknown, r.metrics.runtime_measured ? r.metrics.runtime_successes + '/' + r.metrics.runtime_measured : unknown, displayStat(r.metrics.execution_seconds), num(r.metrics.sessions_started, 0) + '/' + num(r.metrics.sessions_completed, 0), num(r.metrics.tool_calls, 0) + ' / ' + (r.metrics.n ? (r.metrics.tool_calls_incomplete_runs ? '不完整' : '完整可见事件') : unknown)])), '', table(['复用 ID', '字段', '完整均值 [范围]; n', '部分下界均值 [范围]; n', '完整会话/启动'], reuse.flatMap(r => fields.map(f => { const t = r.metrics.tokens.by_field[f]; return [r.id, f, displayStat(t.complete, 0), displayStat(t.partial_observed_lower_bound, 0), num(t.session_coverage.fully_reported, 0) + '/' + num(t.session_coverage.started, 0)]; }))), '## 中止 C 与零模型行政切换的独立成本', '', '共 ' + abortCounts.total_records + ' 条终止记录：' + abortCounts.model_started_aborts + ' 个已启动真实模型的 C 中止尝试、' + abortCounts.zero_model_administrative_transitions + ' 个零模型行政调度切换；未分类 ' + abortCounts.unclassified + ' 条。行政切换未开始专业生成，不是失败的专业实验。', '', '原 reason 中 Node/Brave 是当时计划的历史记录，保持原文；最终统一选用 Opera，详见 browser-opera-v2 修订。', '', '模型中止记录包含中间产物和环境修订，不是正式完成样本。修后确定性诊断只区分测量问题与当时产物功能，不替代正式 trial，不进入盲评，也不反馈给新模型。耗时为启动至中止。', '', table(['ID', '性质 / 原分类', '中止秒', 'sessions started/completed', '已观测 input/output（下界）', '字段完整会话/启动', '工具 calls', '评审/纠正轮次', '中间产物诊断'], aborted.map(r => { const t = r.metrics.tokens.by_field; return [r.id, ({ model_started_abort: '真实模型中止', zero_model_administrative_transition: '零模型行政切换', unclassified: '未分类' }[r.attempt_kind]) + ' / ' + (r.classification ?? unknown), num(r.duration_until_abort_seconds), num(r.metrics.sessions_started, 0) + '/' + num(r.metrics.sessions_completed, 0), num(t.input_tokens.partial_observed_lower_bound.mean ?? t.input_tokens.complete.mean, 0) + ' / ' + num(t.output_tokens.partial_observed_lower_bound.mean ?? t.output_tokens.complete.mean, 0), num(t.input_tokens.session_coverage.fully_reported, 0) + '/' + num(t.input_tokens.session_coverage.started, 0), num(r.metrics.tool_calls, 0) + (r.metrics.tool_calls_incomplete_runs ? '（不完整）' : ''), r.phases.measured ? r.phases.evaluator_rounds + '/' + r.phases.correction_rounds : unknown, externalChecks(r.diagnostic)]; })), '', ...aborted.map(r => '- ' + r.id + '：' + r.reason), '', '## 失败、未验与未完成记录', '', table(['失败 ID', '类型 / cohort', 'runtime / 外验', '原因 / 失败检查'], failureRows.map(r => [r.id, r.execution_type + ' / ' + r.cohort, yes(r.runtime_reported_success) + ' / ' + yes(r.acceptance?.passed), r.reason ?? (r.failed_checks.length ? JSON.stringify(r.failed_checks) : '详见原始记录')])), '', '源快照进行中：' + ([...incomplete].join('、') || '无') + '。', '', '有 trial 但外验未测量：' + (unevaluated.join('、') || '无') + '。', '', '待完成盲评：' + (blindPending.map(r => r.id + '（' + r.state + '）').join('、') || '无已完成正式 trial 待评') + '。', '', table(['正式计划尚未完成 ID', 'cohort', '状态'], missingFormal.map(r => [r.id, r.cohort, r.state === 'in_progress_at_snapshot' ? '进行中' : '尚无完成记录'])), '', '正式完成但不在当前 cohort：' + (unselectedFormal.map(r => r.id).join('、') || '无') + '。', '', '复用完成但不在当前 cohort：' + (unselectedReuse.map(r => r.id).join('、') || '无') + '。', '', '## Smoke 记录（单列，不纳入正式 n）', '', table(['ID', 'cohort', '执行秒', 'sessions started/completed', '工具 calls', 'runtime'], smoke.map(r => [r.id, r.cohort, displayStat(r.metrics.execution_seconds), num(r.metrics.sessions_started, 0) + '/' + num(r.metrics.sessions_completed, 0), num(r.metrics.tool_calls, 0), r.metrics.runtime_successes + '/' + r.metrics.runtime_measured])), '', '原始聚合问题与 JSONL 读取问题：' + (issues.length ? JSON.stringify(issues) : '无已记录问题') + '。', '', '复跑顺序：先 node execution/aggregate.mjs，再 node execution/report-tables.mjs；禁止并行生成两个源快照。此 helper 不运行模型、不改 trial、不修改 baseline。', ''];
await mkdir(path.join(base, 'reports'), { recursive: true });
report.authoritative_blind_cohort = raw.authoritative_blind_cohort ?? null;
md.splice(4, 0, '独立主观评价来源：' + (report.authoritative_blind_cohort ?? '未指定') + '；旧 blind 与 pre-task-retention 留档不池化。', '');
await writeFile(path.join(base, 'reports/comparison-tables.json'), JSON.stringify(report, null, 2) + '\n');
await writeFile(path.join(base, 'reports/comparison-tables.zh.md'), md.join('\n'));
console.log(JSON.stringify({ source_snapshot: raw.generated_at, formal_completed: formal.reduce((n, r) => n + r.n, 0), formal_planned: Object.keys(expected).length, reuse_completed: reuse.filter(r => r.state === 'completed_record').length, aborted_records: abortCounts, files: ['reports/comparison-tables.zh.md', 'reports/comparison-tables.json'] }));
