import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const base = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const json = async p => JSON.parse(await readFile(path.join(base, p), 'utf8'));
const raw = await json('results/raw-results.json');
const tables = await json('reports/comparison-tables.json');
const ledger = await json('audit/model-session-inventory.json');
assert.equal(tables.source_snapshot_at, raw.generated_at);
assert.equal(tables.authoritative_blind_cohort, 'blind-v2');
assert.equal(tables.formal.reduce((n, r) => n + r.n, 0), 27);
assert.equal(tables.pending_blind_reviews.length, 0);
assert.equal(ledger.summary.active_or_incomplete, 0);
const names = { original: 'Original', skill: 'Skill', loom: 'Loom' };
const fmt = (n, digits = 0) => Number.isFinite(n) ? n.toLocaleString('en-US', { maximumFractionDigits: digits }) : '未知';
const stat = s => `${fmt(s.mean, 1)} [${s.range.map(v => fmt(v, 1)).join('–')}]`;
const table = (heads, rows) => `| ${heads.join(' | ')} |\n| ${heads.map(() => '---').join(' | ')} |\n${rows.map(r => `| ${r.join(' | ')} |`).join('\n')}`;
const categories = [
  ['正式专业任务', ['core_formal']],
  ['新任务复用', ['core_reuse']],
  ['包 transport smoke', ['core_smoke']],
  ['最终独立盲评', ['blind_authoritative_v2']],
  ['首轮盲评留档', ['blind_legacy_v1']],
  ['过渡盲评留档', ['blind_pre_task_retention']],
  ['两个初始 C 中止', ['core_aborted']],
  ['第二消费者外层', ['second_consumer_initial_outer', 'second_consumer_host_outer']],
  ['第二消费者包内', ['second_consumer_initial_inner', 'second_consumer_host_inner']],
  ['1.0.1 模型切换/可用性', ['evolution_model_availability', 'evolution_model_smoke']],
  ['1.1.0 专业演进', ['evolution_v1_1_professional']],
  ['有限外部 Executor', ['external_executor']],
  ['早期开发 probe/smoke', ['development_model_probe', 'development_agent_smoke']],
];
const used = new Set(categories.flatMap(([, list]) => list));
assert(ledger.category_summary.every(s => used.has(s.category)), 'Unreported model category');
const sum = (rows, key) => rows.reduce((n, r) => n + r[key], 0);
const ledgerRows = categories.map(([label, ids]) => {
  const rows = ledger.category_summary.filter(s => ids.includes(s.category));
  return [label, ...['launch_attempts_lower_bound', 'identified_thread_sessions', 'completed_sessions', 'completed_turns_lower_bound'].map(k => fmt(sum(rows, k)))];
});
const total = ledger.summary;
ledgerRows.push(['合计（持久化 CLI 证据）', fmt(total.launch_attempts_lower_bound), fmt(total.identified_thread_sessions), fmt(total.completed_sessions), fmt(total.completed_turns_lower_bound)]);
const formal = raw.trials.filter(t => t.execution_type === 'real_model');
const reuse = raw.trials.filter(t => t.execution_type === 'real_model_reuse');
const passCount = rows => rows.filter(t => t.acceptance?.passed === true).length;
const checks = rows => [sum(rows.map(t => t.acceptance), 'passed_checks'), sum(rows.map(t => t.acceptance), 'total_checks')];
const ledgerText = `实际完成 **27 次正式专业运行（3 案例×3 组×3 次）、9 次新任务复用、15 次包 transport smoke、27 次最终独立盲评**。正式外验 ${passCount(formal)}/27，检查 ${checks(formal).join('/')}；复用外验 ${passCount(reuse)}/9，检查 ${checks(reuse).join('/')}。另保留两个真实模型初始 C 中止：正式方向总共 29 次尝试，27 次完成、2 次中止，不能把中止质量当成功或失败补分。一个零模型行政切换不计专业尝试。\n\n${table(['工作类别', '可证启动尝试下界', '不同 thread/session', '有 completed turn 的 session', 'completed turns'], ledgerRows)}\n\n这不是底层 API 请求总数。9 个 B 会话被计划 SIGKILL；另有 2 个 C 中止会话未完成，以及 4 次无 thread 的初始化失败。1 个早期 probe 有 completed turn 但缺终止回执及可匹配配置，仍标未知，不能当活跃。总账按 thread 和 turn 去重，不重复计算复制日志。**范围仅限 V2 保存的 CLI 记录，不含根聊天/协作子 Agent 的全部研发对话；后者的调用总数未测。**全账本已观察 input 至少 ${fmt(total.observed_input_token_lower_bound)}、output 至少 ${fmt(total.observed_output_token_lower_bound)}；中止/缺字段使其成为下界，cached 包含在 input、reasoning 包含在 output，不能相加或换算金额。`;
const perfRows = tables.formal.map(r => {
  const partial = r.case_id === 'B';
  const token = f => fmt(r.tokens.by_field[f][partial ? 'partial_observed_lower_bound' : 'complete'].mean);
  return [`${r.case_id}/${names[r.group_id]}`, r.n, `${r.independent_successes}/${r.independent_evaluated}`, stat(r.execution_seconds), `${partial ? '≥' : ''}${token('input_tokens')} / ${partial ? '≥' : ''}${token('output_tokens')}`, `${r.sessions_started}/${r.sessions_completed}`, `${r.tool_calls_incomplete_runs ? '≥' : ''}${fmt(r.tool_calls)}`];
});
const statusRows = ['A', 'B', 'C'].map(c => {
  const rows = formal.filter(t => t.case_id === c);
  const self = rows.filter(t => t.agent_reported?.agentReportedSuccess === true).length;
  const internal = rows.filter(t => c === 'C' ? t.internal_acceptance?.accepted === true : t.internal_acceptance?.code === 0).length;
  return [c, rows.length, `${self}/${rows.length}`, `${rows.filter(t => t.runtime_reported_success === true).length}/${rows.length}`, `${internal}/${rows.length}`, `${passCount(rows)}/${rows.length}`];
});
const performanceText = `以下正式每格 n=3；时间为秒，均值 [最小–最大]。Token 为每次专业运行均值，B 的 ≥ 表示不完整会话日志的已观察下界；其完整均值未知。工具事件数按组累加，不是模型 API 请求数。\n\n${table(['Case/组', 'n', '外验通过', '执行秒', 'input / output tokens 均值', 'session 启动/完成', '工具事件'], perfRows)}\n\n${table(['Case', '正式 n', 'Agent 自报 true', 'Runtime 成功', '内部接受', '独立功能通过'], statusRows)}\n\nA 的自报 false 来自受限 Git 索引操作，父 Harness 完成事务；B 的运行成功包括真实中断后的恢复；C 的内部拒绝主要是交互证据不足，外部固定交互覆盖更多。A/B 的“内部接受”指生成产品自测 exit 0，C 指内部 Reviewer accepted=true，三者不能当作同一种主观评分。没有观察到自报/内部肯定成功而明确外验失败的样本，但这一有限事实不是零错误保证。\n\n独立主观质量使用各案例表列出的完整维度和有效 n，不混成一个跨领域总分，也不拿内部评分代替外部评价。评分者列出的 minor 是审评发现，不能当成实测故障发生率或已穷尽的缺陷清单。各 run 的时间、token 范围和原始结果均保留。`;
const p = path.join(base, 'reports/final-report.zh.md');
let report = await readFile(p, 'utf8');
assert(report.includes('@@FINAL_LEDGER@@') && report.includes('@@FINAL_PERFORMANCE@@'));
report = report.replace('@@FINAL_LEDGER@@', ledgerText).replace('@@FINAL_PERFORMANCE@@', performanceText);
await writeFile(p, report);
await writeFile(path.join(base, 'reports/final-data-provenance.json'), JSON.stringify({ raw_snapshot: raw.generated_at, model_ledger_snapshot: ledger.snapshot_finished_at, authoritative_blind_cohort: 'blind-v2', model_calls: 0, no_source_mutations: true }, null, 2) + '\n');
console.log(JSON.stringify({ formal: formal.length, reuse: reuse.length, ledger: total.identified_thread_sessions, report_characters: report.length }));
