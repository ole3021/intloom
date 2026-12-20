import { readdir, readFile, writeFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const base=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const args=process.argv.slice(2);const batch=args.includes('--batch')?args[args.indexOf('--batch')+1]:'';
if(batch&&!/^[A-Za-z0-9_-]+$/.test(batch))throw new Error('Invalid batch');
const resultsRoot=path.join(base,'results',batch),reportsRoot=path.join(base,'reports',batch);
const dirs=await readdir(resultsRoot);
let blind={records:{}};try{blind=JSON.parse(await readFile(path.join(base,'evaluation','blind','mapping.json'),'utf8'))}catch{}
const trials=[];
for(const dir of dirs){try{const trial=JSON.parse(await readFile(path.join(resultsRoot,dir,'trial.json'),'utf8'));trial.artifacts={product:path.join(resultsRoot,dir,'artifact'),logs:path.join(resultsRoot,dir,'logs'),external_evaluation:path.join(resultsRoot,dir,'external-evaluation.json')};if(!batch&&blind.records[trial.id]){const b=blind.records[trial.id];trial.independent_subjective_evaluation={status:b.status,opaque_id:b.opaque_id,scores:b.scores??null,critical_defect_count:b.critical_defect_count??null,assessment_path:b.assessment_path??null};}trials.push(trial);}catch{}}
for(const trial of trials){
 const logs=trial.artifacts.logs;const names=(await readdir(logs)).filter(n=>n.endsWith('.meta.json'));
 const sessions=await Promise.all(names.map(async n=>JSON.parse(await readFile(path.join(logs,n),'utf8'))));
 const spans=sessions.filter(m=>m.completed_turns>0).map(m=>[Date.parse(m.started_at),Date.parse(m.started_at)+m.duration_ms]).sort((a,b)=>a[0]-b[0]);
 let occupied=0,start=null,end=null;for(const[a,b]of spans){if(start===null){start=a;end=b;}else if(a<=end){end=Math.max(end,b);}else{occupied+=end-start;start=a;end=b;}}if(start!==null)occupied+=end-start;
 trial.observed_codex_session_union_ms=occupied;
 trial.outside_codex_session_ms=trial.token_usage_completeness==='complete_cli_reported_sessions'&&sessions.every(m=>m.completed_turns>0)?Math.max(0,trial.execution_duration_ms-occupied):null;
 trial.outside_codex_session_note='Includes package launch, Git, harness tests, browser capture and lifecycle work; not a pure Kernel overhead measure. Missing after interruption.';
}
trials.sort((a,b)=>a.id.localeCompare(b.id));
const mean=xs=>xs.length?xs.reduce((a,b)=>a+b,0)/xs.length:null;
const range=xs=>xs.length?[Math.min(...xs),Math.max(...xs)]:null;
const summary=[];
for(const type of ['real_model','real_model_smoke','real_model_reuse'])for(const caseId of ['A','B','C'])for(const group of ['original','skill','loom']){
 const rows=trials.filter(t=>t.execution_type===type&&t.case_id===caseId&&t.group_id===group);if(!rows.length)continue;
 const times=rows.map(r=>r.execution_duration_ms).filter(Number.isFinite);
 const usages=rows.filter(r=>Object.keys(r.token_usage??{}).length).map(r=>r.token_usage);
 const keys=[...new Set(usages.flatMap(u=>Object.keys(u)))];
 const tokenMean=Object.fromEntries(keys.map(k=>[k,mean(usages.map(u=>u[k]??0))]));
 const reviewed=rows.filter(r=>r.independent_subjective_evaluation?.status==='completed');
 const scoreKeys=[...new Set(reviewed.flatMap(r=>Object.keys(r.independent_subjective_evaluation.scores??{})))];
 const subjectiveMeans=Object.fromEntries(scoreKeys.map(k=>[k,mean(reviewed.map(r=>r.independent_subjective_evaluation.scores?.[k]).filter(Number.isFinite))]));
 const composite=reviewed.map(r=>mean(Object.values(r.independent_subjective_evaluation.scores??{}).filter(Number.isFinite))).filter(Number.isFinite);
 summary.push({execution_type:type,case_id:caseId,group_id:group,n:rows.length,independent_successes:rows.filter(r=>r.acceptance?.passed).length,runtime_successes:rows.filter(r=>r.runtime_reported_success).length,mean_execution_seconds:times.length?mean(times)/1000:null,range_execution_seconds:range(times)?.map(v=>v/1000)??null,mean_end_to_end_seconds:mean(rows.map(r=>r.duration_ms))/1000,mean_outside_codex_seconds:mean(rows.map(r=>r.outside_codex_session_ms).filter(Number.isFinite))===null?null:mean(rows.map(r=>r.outside_codex_session_ms).filter(Number.isFinite))/1000,mean_functional_pass_fraction:mean(rows.map(r=>r.acceptance?.total_checks?r.acceptance.passed_checks/r.acceptance.total_checks:null).filter(v=>v!==null)),mean_reported_tokens:tokenMean,usage_incomplete_runs:rows.filter(r=>r.token_usage_completeness!=='complete_cli_reported_sessions').length,completed_agent_sessions:rows.reduce((sum,r)=>sum+r.completed_agent_sessions,0),started_agent_sessions:rows.reduce((sum,r)=>sum+r.started_agent_sessions,0),actual_model_requests:null,tool_calls:rows.reduce((sum,r)=>sum+r.tool_calls,0),human_interventions:rows.reduce((sum,r)=>sum+r.human_intervention,0),planned_interruptions:rows.filter(r=>r.recovery?.injected).length,recovered_runtime:rows.filter(r=>r.recovery?.runtime_resumed).length,recovered_independent:rows.filter(r=>r.recovery?.independently_verified).length,failures:rows.filter(r=>r.failure_reason||!r.acceptance?.passed).map(r=>({id:r.id,reason:r.failure_reason,acceptance:r.acceptance})),independent_subjective_reviews:reviewed.length,mean_subjective_dimensions:subjectiveMeans,mean_subjective_composite:mean(composite),range_subjective_composite:range(composite),critical_defects:reviewed.reduce((sum,r)=>sum+(r.independent_subjective_evaluation.critical_defect_count??0),0),agent_reported_successes:rows.filter(r=>r.agent_reported?.agentReportedSuccess===true).length,agent_false_successes:rows.filter(r=>r.agent_reported?.agentReportedSuccess===true&&!r.acceptance?.passed).length,internal_false_acceptances:rows.filter(r=>r.internal_acceptance?.accepted===true&&!r.acceptance?.passed).length,trial_ids:rows.map(r=>r.id)});
}
await mkdir(reportsRoot,{recursive:true});
await writeFile(path.join(resultsRoot,'raw-results.json'),JSON.stringify({generated_at:new Date().toISOString(),trials},null,2));
await writeFile(path.join(reportsRoot,'aggregate.json'),JSON.stringify({generated_at:new Date().toISOString(),summary},null,2));
const columns=['id','case_id','group_id','execution_type','model','reasoning_effort','execution_duration_ms','duration_ms','runtime_reported_success','completed_agent_sessions','started_agent_sessions','tool_calls','retry_count','human_intervention','failure_reason'];
const quote=x=>'"'+String(x??'').replaceAll('"','""')+'"';
await writeFile(path.join(resultsRoot,'raw-results.csv'),[columns.join(','),...trials.map(r=>columns.map(k=>quote(r[k])).join(','))].join('\n')+'\n');
console.log(JSON.stringify({completed_trials:trials.length,summary},null,2));
