import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const base = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const readJSON = async file => JSON.parse(await readFile(path.join(base, file), 'utf8'));
const reportPath = path.join(base, 'reports/final-report.zh.md');
const report = await readFile(reportPath, 'utf8');
const raw = await readJSON('results/raw-results.json');
const aggregate = await readJSON('reports/aggregate.json');
const tables = await readJSON('reports/comparison-tables.json');
const blind = await readJSON('evaluation/blind-v2/mapping.json');
const checks = [];
function check(name, run) { run(); checks.push(name); }

check('complete report without draft placeholders', () => {
  assert(report.startsWith('# Interloom 专业 AI 工程能力对照实验 V2 — 最终报告'));
  assert(!/@@[A-Z_]+@@|<!-- DRAFT|质量部分尚未定稿/.test(report));
});
check('exact 18 numbered sections', () => {
  assert.deepEqual([...report.matchAll(/^## (\d+)\. /gm)].map(m => Number(m[1])), Array.from({ length: 18 }, (_, i) => i + 1));
});
const requiredRows = ['专业能力承载完整性', '实际模型运行次数', '独立验收通过率', '专业成果质量', '执行可靠性', '执行时间', 'Token', '模型调用次数', '人工干预次数', '故障恢复表现', '开发与封装成本', '通用治理代码', '自定义', '安装与消费成本', '复用成本', '扩展性限制'];
for (const section of [4, 5, 6]) check(`Case ${section - 3}: eight subsections and 16 comparison dimensions`, () => {
  const body = report.split(`## ${section}. `)[1]?.split(/^## /m)[0];
  assert(body);
  const headings = [...body.matchAll(/^### (\d+)\.(\d+) /gm)].map(m => [Number(m[1]), Number(m[2])]);
  assert.deepEqual(headings, Array.from({ length: 8 }, (_, i) => [section, i + 1]));
  const comparison = body.split(`### ${section}.6 `)[1]?.split(`### ${section}.7 `)[0];
  for (const label of requiredRows) assert(comparison.includes(label), `Missing ${label}`);
});
check('shared final aggregate snapshot and authoritative blind cohort', () => {
  assert.equal(raw.generated_at, aggregate.generated_at);
  assert.equal(raw.generated_at, tables.source_snapshot_at);
  for (const value of [raw, aggregate, tables]) assert.equal(value.authoritative_blind_cohort, 'blind-v2');
  assert.equal(raw.aggregation_issues.length, 0);
  assert.equal(raw.incomplete_attempts.length, 0);
  assert.equal(tables.pending_blind_reviews.length, 0);
  assert.equal(tables.missing_formal.length, 0);
});
check('27 formal, nine reuse, 15 smoke real-model trials', () => {
  for (const [type, count] of [['real_model', 27], ['real_model_reuse', 9], ['real_model_smoke', 15]]) {
    const rows = raw.trials.filter(t => t.execution_type === type);
    assert.equal(rows.length, count);
    assert(rows.every(t => typeof t.acceptance?.passed === 'boolean'));
  }
  for (const c of ['A', 'B', 'C']) for (const g of ['original', 'skill', 'loom']) {
    const rows = raw.trials.filter(t => t.execution_type === 'real_model' && t.case_id === c && t.group_id === g);
    assert.equal(rows.length, 3);
    if (c === 'C') assert(rows.every(t => t.distribution?.version === '1.0.2'));
  }
});
check('27 uniform terminal blind records; historical cohorts excluded', () => {
  assert.equal(Object.keys(blind.records).length, 27);
  assert(Object.values(blind.records).every(r => ['completed', 'review_failed'].includes(r.status)));
  for (const t of raw.trials.filter(t => t.execution_type === 'real_model')) {
    assert.equal(t.independent_subjective_evaluation.cohort, 'blind-v2');
    assert.equal(t.independent_subjective_evaluation.opaque_id, blind.records[t.id].opaque_id);
  }
});
check('retained aborted attempts and unknown request count', () => {
  assert.equal(raw.aborted_attempts.length, 3);
  assert.equal(tables.aborted_record_counts.model_started_aborts, 2);
  assert.equal(tables.aborted_record_counts.zero_model_administrative_transitions, 1);
  assert(aggregate.summary.every(s => s.actual_model_requests === null && s.human_interventions === null));
});
const result = { generated_at: new Date().toISOString(), report_sha256: createHash('sha256').update(report).digest('hex'), source_snapshot_at: raw.generated_at, checks, passed: true, scope: 'Structure, final cohort completeness and machine-data consistency. Prose claims still require independent human/agent review.', new_model_calls: 0 };
await writeFile(path.join(base, 'reports/final-report.validation.json'), JSON.stringify(result, null, 2) + '\n');
console.log(JSON.stringify({ passed: true, checks: checks.length, report_sha256: result.report_sha256 }));
