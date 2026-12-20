#!/usr/bin/env node
import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
const directory = path.join(path.dirname(fileURLToPath(import.meta.url)), 'blind-v2');
const mapping = JSON.parse(await readFile(path.join(directory, 'mapping.json'), 'utf8'));
const records = Object.values(mapping.records);
const assessments = [];
for (const record of records.filter(r => r.status === 'completed')) {
  const assessment = JSON.parse(await readFile(record.assessment_path, 'utf8'));
  assessments.push({ trial_id: record.trial_id, case_id: record.case_id, group_id: record.group_id, opaque_id: record.opaque_id, assessable: assessment.assessable, scores: assessment.scores, critical_defects: assessment.critical_defects, findings: assessment.findings, limitations: assessment.limitations, path: record.assessment_path });
}
const stat = values => { const v = values.filter(Number.isFinite); return { n: v.length, mean: v.length ? v.reduce((a,b)=>a+b,0)/v.length : null, min: v.length ? Math.min(...v) : null, max: v.length ? Math.max(...v) : null }; };
const dimensions = { A: ['api_diagnostics','module_cohesion','readme_usability','regression_tests'], B: ['issue_dependency_semantics','persistent_progress','readme_usability','regression_tests'], C: ['professional','visual','usability'] };
function summarize(rows, caseID) {
  return { completed: rows.length, assessable: rows.filter(r=>r.assessable).length, dimensions: Object.fromEntries(dimensions[caseID].map(d=>[d,stat(rows.filter(r=>r.assessable).map(r=>r.scores[d]))])), critical_defect_list_entries: rows.reduce((n,r)=>n+r.critical_defects.length,0), findings_by_severity: Object.fromEntries(['critical','major','minor','observation'].map(s=>[s,rows.reduce((n,r)=>n+r.findings.filter(f=>f.severity===s).length,0)])) };
}
const byCase = Object.keys(dimensions).map(case_id=>({case_id,...summarize(assessments.filter(r=>r.case_id===case_id),case_id)}));
const byGroup = Object.keys(dimensions).flatMap(case_id=>['original','skill','loom'].map(group_id=>({case_id,group_id,...summarize(assessments.filter(r=>r.case_id===case_id&&r.group_id===group_id),case_id)})));
const result = { schema:'intloom-v2-authoritative-blind-score-distributions/1',generated_at:new Date().toISOString(),authoritative_blind_cohort:'blind-v2',evaluation_revision:mapping.evaluation_revision,planned:27,completed:assessments.length,running:records.filter(r=>['preparing','running'].includes(r.status)).length,review_failed:records.filter(r=>r.status==='review_failed').map(r=>({trial_id:r.trial_id,failure:r.failure})),by_case:byCase,by_case_and_group:byGroup,findings_by_severity:Object.fromEntries(['critical','major','minor','observation'].map(s=>[s,assessments.reduce((n,r)=>n+r.findings.filter(f=>f.severity===s).length,0)])),critical_defect_list_entries:assessments.reduce((n,r)=>n+r.critical_defects.length,0),assessments,limitations:['Only final blind-v2 assessments are included; historical 24 and pre-task-retention 6 are excluded.','Severity counts count reviewer finding entries, not independently deduplicated product defects. Critical-defect list entries are reported separately and are not added to severity counts.','No missing score is imputed. These are descriptive single-model independent review judgments, not statistical significance or deterministic functional acceptance.'] };
const cell=x=>String(x??'未测量').replaceAll('|','\\|').replaceAll('\n','<br>');
const table=(head,rows)=>'| '+head.join(' | ')+' |\n| '+head.map(()=> '---').join(' | ')+' |\n'+rows.map(r=>'| '+r.map(cell).join(' | ')+' |').join('\n')+'\n';
const format=s=>s.n?s.mean.toFixed(2)+' ['+s.min+'–'+s.max+']; n='+s.n:'未测量';
const text=['# 最终统一盲评有效分数与缺陷计数','', '快照：'+result.generated_at+'；完成 '+result.completed+'/27，运行 '+result.running+'，评审失败 '+result.review_failed.length+'。只纳入 blind-v2；旧24与过渡6不池化。','', table(['Case','组','维度','均值 [最小–最大]; 有效 n'],byGroup.flatMap(r=>Object.entries(r.dimensions).map(([d,s])=>[r.case_id,r.group_id,d,format(s)]))), '', table(['Case','组','完成/可评','critical_defects条目','findings critical','major','minor','observation'],byGroup.map(r=>[r.case_id,r.group_id,r.completed+'/'+r.assessable,r.critical_defect_list_entries,...['critical','major','minor','observation'].map(s=>r.findings_by_severity[s])])), '', 'findings 总数：'+JSON.stringify(result.findings_by_severity)+'；critical_defects 独立列表 '+result.critical_defect_list_entries+' 条。二者可能描述同一问题，不相加。真实缺陷原文、证据和限制保留在 JSON assessments 与原 assessment.json 中。', '', '评分均为真实独立评审结果；没有补填缺分，也没有因客观检查通过而覆盖主观缺陷。',''];
await writeFile(path.join(directory,'score-distributions.json'),JSON.stringify(result,null,2)+'\n');
await writeFile(path.join(directory,'score-distributions.zh.md'),text.join('\n'));
console.log(JSON.stringify({completed:result.completed,running:result.running,failed:result.review_failed.length,severities:result.findings_by_severity,critical_defect_list_entries:result.critical_defect_list_entries}));
