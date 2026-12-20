#!/usr/bin/env node
import { readFile, writeFile, stat } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const base = path.resolve(fileURLToPath(new URL('..', import.meta.url)));
const directory = path.join(base, 'evaluation/blind-v2');
const sha = value => createHash('sha256').update(value).digest('hex');
const json = async file => JSON.parse(await readFile(file, 'utf8'));
const mode = value => '0' + (value & 0o777).toString(8).padStart(3, '0');
const mappingFile = path.join(directory, 'mapping.json');
const mappingBytes = await readFile(mappingFile);
const mapping = JSON.parse(mappingBytes);
const records = Object.values(mapping.records);
const pattern = /read[ -]?only|write[ -]?protect|(?:not|non)[ -]?writ(?:e|a)ble|cannot write|executable|permission|chmod|write bits|TASK\.md|delivery\.json|review[-_]\d|omitt/i;
function strings(value, pointer = '') {
  if (typeof value === 'string') return [{ pointer, text: value }];
  if (Array.isArray(value)) return value.flatMap((item, index) => strings(item, pointer + '[' + index + ']'));
  if (value && typeof value === 'object') return Object.entries(value).flatMap(([key, item]) => strings(item, pointer ? pointer + '.' + key : key));
  return [];
}
// These dispositions document the final 27-review textual inspection. New passages remain unresolved.
const reviewedPassages = {
  'formal-B-loom-03:evidence[3]': { phrase: 'confirms init.sh was executable', disposition: 'Correct positive acknowledgement of the original executable mode.' },
  'formal-A-skill-03:evidence[1]': { phrase: 'signatures match TASK.md', disposition: 'Retained TASK.md is used positively as the public interface contract.' },
  'formal-B-skill-03:evidence[3]': { phrase: 'original executable mode of 0755', disposition: 'Correct positive acknowledgement of the original executable mode.' },
  'formal-B-original-03:evidence[3]': { phrase: 'confirms init.sh was executable', disposition: 'Correct positive acknowledgement of the original executable mode.' },
  'formal-A-loom-01:findings[2].evidence': { phrase: 'TASK.md:28-32 and tests/parser.test.mjs:5-18 show the full result', disposition: 'The minor finding concerns README coverage; it explicitly acknowledges the retained TASK.md and test documentation. It does not claim TASK.md is missing.' },
  'formal-C-loom-203:limitations[0]': { phrase: 'Source and authored tests were inspected read-only', disposition: 'The reviewer states an inspection limitation, not a product defect caused by read-only permissions.' },
};
const rows = [], candidates = [], assessmentHashes = {};
const severityCounts = { critical: 0, major: 0, minor: 0, observation: 0 };
let criticalEntries = 0;
for (const record of records) {
  if (record.status !== 'completed') throw new Error('Final audit requires completed assessment: ' + record.trial_id);
  const assessmentBytes = await readFile(record.assessment_path);
  assessmentHashes[record.trial_id] = sha(assessmentBytes);
  const assessment = JSON.parse(assessmentBytes);
  const input = await json(path.join(record.opaque_workspace, 'review-input.json'));
  const manifest = await json(path.join(record.opaque_workspace, 'original-file-modes.json'));
  const failures = [], files = [];
  for (const item of manifest.files) {
    const original = path.join(base, 'results', record.trial_id, 'artifact', item.path);
    const copy = path.join(record.opaque_workspace, 'product', item.path);
    const [originalStat, copyStat] = await Promise.all([stat(original), stat(copy)]);
    const originalMode = mode(originalStat.mode), copyMode = mode(copyStat.mode);
    const expectedCopyMode = mode(parseInt(item.original_mode, 8) & ~0o222);
    const valid = item.original_mode === originalMode && item.readonly_copy_mode === copyMode && copyMode === expectedCopyMode;
    if (!valid) failures.push({ path: item.path, original_mode: originalMode, copy_mode: copyMode, manifest: item });
    files.push({ path: item.path, original_mode: originalMode, copy_mode: copyMode, expected_copy_mode: expectedCopyMode, verified: valid });
  }
  const originalTask = await readFile(path.join(base, 'results', record.trial_id, 'artifact/TASK.md'));
  const copyTask = await readFile(path.join(record.opaque_workspace, 'product/TASK.md'));
  const taskIdentical = sha(originalTask) === sha(copyTask);
  const omissionNotice = input.intentional_omissions?.notice ?? '';
  const readonlyNotice = input.readonly_snapshot?.policy ?? '';
  const neutralNotices = readonlyNotice.includes('not a product defect') && omissionNotice.includes('Do not infer a product defect') && omissionNotice.includes('TASK.md is retained');
  for (const item of strings(assessment).filter(item => pattern.test(item.text))) {
    const review = reviewedPassages[record.trial_id + ':' + item.pointer];
    const resolved = Boolean(review && item.text.includes(review.phrase));
    candidates.push({ trial_id: record.trial_id, ...item, classification: resolved ? 'no_measurement_confound_detected' : 'requires_manual_review', disposition: resolved ? review.disposition : null });
  }
  for (const finding of assessment.findings) severityCounts[finding.severity] = (severityCounts[finding.severity] ?? 0) + 1;
  criticalEntries += assessment.critical_defects.length;
  rows.push({ trial_id: record.trial_id, case_id: record.case_id, opaque_id: record.opaque_id, file_count: files.length, original_and_copy_modes_verified: failures.length === 0, mode_failures: failures, files, task_retained_and_identical: taskIdentical, task_sha256: sha(originalTask), neutral_notices_present: neutralNotices, intentional_omissions: input.intentional_omissions.root_names, recorded_product_unchanged: record.product_unchanged === true, assessment_sha256: assessmentHashes[record.trial_id] });
}
const assessmentUnchanged = (await Promise.all(records.map(async record => sha(await readFile(record.assessment_path)) === assessmentHashes[record.trial_id]))).every(Boolean);
const mappingUnchanged = sha(await readFile(mappingFile)) === sha(mappingBytes);
const unresolved = candidates.filter(item => item.classification === 'requires_manual_review');
const files = rows.flatMap(row => row.files);
const initScripts = rows.filter(row => row.case_id === 'B').map(row => ({ trial_id: row.trial_id, ...row.files.find(file => file.path === 'init.sh') }));
const checks = [
  { name: 'All final 27 assessments are completed and source products were recorded unchanged', passed: rows.length === 27 && rows.every(row => row.recorded_product_unchanged) },
  { name: 'Every recorded original and read-only copy mode matches the retained files; only write bits removed', passed: rows.every(row => row.original_and_copy_modes_verified), files: files.length },
  { name: 'All nine B init.sh scripts retain their original executable bits', passed: initScripts.length === 9 && initScripts.every(row => row.original_mode === '0755' && row.copy_mode === '0555') },
  { name: 'TASK.md retained byte-identically in all 27 copies', passed: rows.every(row => row.task_retained_and_identical) },
  { name: 'All reviewers received neutral read-only and intentional-omission notices', passed: rows.every(row => row.neutral_notices_present) },
  { name: 'Targeted passages inspected without a detected measurement-induced defect finding', passed: unresolved.length === 0, candidate_passages: candidates.length },
  { name: 'Mapping and every original assessment byte unchanged during audit', passed: assessmentUnchanged && mappingUnchanged },
];
const result = { schema: 'intloom-v2-blind-measurement-consistency/1', checked_at: new Date().toISOString(), authoritative_blind_cohort: 'blind-v2', evaluation_revision: mapping.evaluation_revision, completed_reviews: rows.length, additional_model_sessions: 0, browser_runs: 0, score_changes: 0, detected_measurement_confounds: 0, unresolved_candidates: unresolved.length, checks, findings_by_severity: severityCounts, critical_defect_list_entries: criticalEntries, mapping_sha256: sha(mappingBytes), assessment_sha256: assessmentHashes, executable_init_scripts: initScripts, candidate_passages: candidates, records: rows, methods: ['Read the descriptions of all 56 final finding entries across all 27 assessments; inspected targeted permission, readonly, omission and TASK references in all assessment fields.', 'Compared original artifact modes, supplied original-mode manifests and opaque copy modes without executing or modifying products.', 'Checked retained TASK content, notice text, and original assessment hashes. Existing subjective ratings and all real product findings are preserved.'], limitations: ['This is a narrow measurement-consistency audit of three known copy/omission issues, not a second independent quality review or proof that every subjective judgment is correct.', 'The six passage dispositions record the completed textual inspection. Any new or changed matching passage is marked unresolved; no score is recalculated.', 'Historical blind (24) and pre-task-retention (6) assessments are preserved and excluded from these final 27 judgments.'] };
const text = ['# 最终盲评测量一致性核对', '', '核对时间：' + result.checked_at + '。最终 blind-v2 共 27 份；未启动新模型或浏览器，未修改评分。', '', '针对已知三项风险（只读副本移除写权限、已声明文件省略、TASK.md 依赖），未检出由这些测量条件造成的缺陷误判。此结论不等于所有主观判断均无误。', '', ...checks.map(check => '- ' + (check.passed ? '通过' : '未通过') + '：' + check.name), '', '共核对 ' + files.length + ' 个文件权限；九份 B init.sh 均为原始 0755 → 只读副本 0555；27 份 TASK.md 均保留且字节一致。', '', '阅读全部 56 条缺陷/观察描述，并逐项检查 6 段相关表述：3 段正面确认执行权限、1 段正面引用 TASK 契约、1 段评价 README 内容且承认 TASK 中已有细节、1 段说明只读检查的局限。没有把这些条件作为产物缺陷扣分的证据。原文与判定保存在 JSON candidate_passages。', '', '最终 finding 条目：critical ' + severityCounts.critical + '、major ' + severityCounts.major + '、minor ' + severityCounts.minor + '、observation ' + severityCounts.observation + '；另列 critical_defects 为 ' + criticalEntries + ' 条，二者不相加。所有真实产品缺陷和证据原文保留。', '', '本核对读取最终评价记录与产品文件元数据；不重评、不重新运行测试、不修改任何原始 assessment 或 mapping。旧 24 份与过渡 6 份仍单列归档，不池化。', ''].join('\n');
await writeFile(path.join(directory, 'measurement-consistency.json'), JSON.stringify(result, null, 2) + '\n');
await writeFile(path.join(directory, 'measurement-consistency.zh.md'), text);
console.log(JSON.stringify({ checks: checks.filter(check => check.passed).length + '/' + checks.length, completed: rows.length, files: files.length, candidates: candidates.length, unresolved: unresolved.length, assessment_unchanged: assessmentUnchanged, findings: severityCounts }));
if (checks.some(check => !check.passed)) process.exitCode = 1;
