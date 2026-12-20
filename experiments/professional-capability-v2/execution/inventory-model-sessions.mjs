#!/usr/bin/env node
import { readFile, writeFile, mkdir, stat, readdir } from 'node:fs/promises';
import { createReadStream } from 'node:fs';
import { createInterface } from 'node:readline';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import os from 'node:os';

const root = path.resolve(fileURLToPath(new URL('..', import.meta.url)));
const output = path.join(root, 'audit');
const startedAt = new Date().toISOString();
const issues = [], sourceIndex = {}, contexts = new Map();
const sha = x => createHash('sha256').update(x).digest('hex');
const relative = file => path.relative(root, file);
const number = x => Number.isFinite(x) ? x : null;
const unique = values => [...new Set(values.filter(x => x !== null && x !== undefined))];
const sum = values => { const x = values.filter(Number.isFinite); return x.length ? x.reduce((a,b) => a+b,0) : null; };
async function mapLimit(items, fn, limit = 8) { const result = Array(items.length); let next = 0; await Promise.all(Array.from({ length: Math.min(limit, items.length) }, async () => { while (next < items.length) { const i = next++; result[i] = await fn(items[i], i); } })); return result; }
async function json(file) {
  try { const bytes = await readFile(file); sourceIndex[relative(file)] = { sha256: sha(bytes), size: bytes.length }; return JSON.parse(bytes); }
  catch (e) { if (e.code !== 'ENOENT') issues.push({ file: relative(file), error: String(e) }); return null; }
}
const discovery = spawnSync('rg', ['--files', '--hidden', '--no-ignore', root, '-g', '*.jsonl', '-g', '*.ndjson', '-g', '*.started.json', '-g', '*.meta.json', '-g', '*.stdout', '-g', '*.log', '-g', '!**/node_modules/**', '-g', '!**/.git/**', '-g', '!**/.codex/**', '-g', '!**/.cache/**'], { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 });
if (discovery.status !== 0 && discovery.status !== 1) throw Error(discovery.stderr || 'rg discovery failed');
const files = discovery.stdout.split('\n').filter(Boolean).sort();
const metadataFiles = files.filter(f => /\.(started|meta)\.json$/.test(f));
const traceFiles = files.filter(f => /\.(jsonl|ndjson|stdout|log)$/.test(f));
const bundles = new Map();
function bundle(stem) { if (!bundles.has(stem)) bundles.set(stem, { stem, metadata: [], starts: [], traces: [] }); return bundles.get(stem); }
await mapLimit(metadataFiles, async file => {
  const value = await json(file); if (!value) return;
  const stem = file.replace(/\.(started|meta)\.json$/, '');
  if (file.endsWith('.started.json')) bundle(stem).starts.push({ file: relative(file), pid: number(value.pid), cwd: value.cwd ?? null, started_at: value.startedAt ?? value.started_at ?? null, configured_model: value.model ?? null, configured_effort: value.effort ?? null });
  else bundle(stem).metadata.push({ file: relative(file), name: value.name ?? null, thread_id: value.thread_id ?? null, started_at: value.started_at ?? value.startedAt ?? null, duration_ms: number(value.duration_ms), exit_code: number(value.exit_code), signal: value.signal ?? null, configured_model: value.model_requested ?? value.model ?? null, configured_effort: value.reasoning_effort ?? value.effort ?? null, actual_model: value.model_actual ?? null, actual_model_version: value.model_version ?? null, completed_turns: number(value.completed_turns), usage: Object.fromEntries(Object.entries(value.usage ?? {}).filter(([,v]) => Number.isFinite(v))), error_count: Array.isArray(value.errors) ? value.errors.length : null });
});
const nonCLI = [];
await mapLimit(traceFiles, async file => {
  const before = await stat(file).catch(() => null); if (!before) { issues.push({ file: relative(file), error: 'Disappeared after discovery' }); return; }
  const stream = createReadStream(file); const digest = createHash('sha256'); let bytes = 0;
  stream.on('data', chunk => { digest.update(chunk); bytes += chunk.length; });
  const lines = createInterface({ input: stream, crlfDelay: Infinity });
  const threads = new Map(); let active = null, lineNumber = 0, recognized = 0, invalidRelevant = 0;
  function thread(id) { const key = id ?? '__unassigned__'; if (!threads.has(key)) threads.set(key, { thread_id: id, thread_start_events: 0, turn_starts: 0, completed_turns: [], failed_turns: 0, error_events: 0 }); return threads.get(key); }
  try {
    for await (const line of lines) {
      lineNumber++;
      if (!/"type"\s*:\s*"(?:thread\.started|turn\.(?:started|completed|failed)|error)"/.test(line)) continue;
      let event; try { event = JSON.parse(line); } catch { invalidRelevant++; continue; }
      if (!['thread.started','turn.started','turn.completed','turn.failed','error'].includes(event.type)) continue;
      recognized++;
      if (event.type === 'thread.started' && typeof event.thread_id === 'string') { active = event.thread_id; thread(active).thread_start_events++; continue; }
      const t = thread(active);
      if (event.type === 'turn.started') t.turn_starts++;
      if (event.type === 'turn.completed') t.completed_turns.push({ event_id: event.turn_id ?? event.id ?? null, usage: Object.fromEntries(Object.entries(event.usage ?? {}).filter(([,v]) => Number.isFinite(v))) });
      if (event.type === 'turn.failed') t.failed_turns++;
      if (event.type === 'error') t.error_events++;
    }
  } catch (e) { issues.push({ file: relative(file), error: String(e) }); }
  const after = await stat(file).catch(() => null);
  const changed = !after || before.size !== after.size || before.mtimeMs !== after.mtimeMs;
  sourceIndex[relative(file)] = { sha256: digest.digest('hex'), size_read: bytes, changed_during_read: changed };
  if (invalidRelevant) issues.push({ file: relative(file), invalid_relevant_json_lines: invalidRelevant });
  if (recognized) bundle(file.replace(/\.(jsonl|ndjson|stdout|log)$/, '')).traces.push({ file: relative(file), recognized_events: recognized, changed_during_read: changed, threads: [...threads.values()] });
  else nonCLI.push(relative(file));
});
async function contextFor(stem) {
  const rel = relative(stem); const match = rel.match(/^results\/([^/]+)\//);
  if (!match) return null;
  const id = match[1]; if (contexts.has(id)) return contexts.get(id);
  const dir = path.join(root, 'results', id);
  const [trial, started, aborted, interrupted] = await Promise.all(['trial.json','started.json','aborted.json','interrupted-process.json'].map(f => json(path.join(dir,f))));
  const result = { id, execution_type: trial?.execution_type ?? started?.execution_type ?? null, cohort: trial?.cohort ?? started?.cohort ?? null, state: aborted ? 'aborted' : trial ? 'completed_trial_record' : 'active_or_incomplete_at_snapshot', recovery: trial?.recovery ?? null, aborted, interrupted_signal: interrupted?.signal ?? null };
  contexts.set(id,result); return result;
}
function categorize(stem, context) {
  const rel = relative(stem);
  if (context) return context.state === 'aborted' ? 'core_aborted' : context.id.startsWith('formal-') ? 'core_formal' : context.id.startsWith('reuse-') ? 'core_reuse' : context.id.startsWith('smoke-') ? 'core_smoke' : 'unclassified_results';
  if (rel.startsWith('evaluation/blind-v2-pre-task-retention/')) return 'blind_pre_task_retention';
  if (rel.startsWith('evaluation/blind-v2/')) return 'blind_authoritative_v2';
  if (rel.startsWith('evaluation/blind/')) return 'blind_legacy_v1';
  if (rel.startsWith('consumption/second-consumer/')) return (rel.includes('/host-integration/') ? 'second_consumer_host_' : 'second_consumer_initial_') + (rel.includes('/consumer-files/') ? 'inner' : 'outer');
  if (rel.startsWith('evolution/model-probe/')) return 'evolution_model_availability';
  if (rel.startsWith('evolution/v1.1.0/')) return 'evolution_v1_1_professional';
  if (rel.startsWith('evolution/runs/')) return 'evolution_model_smoke';
  if (rel.startsWith('external-executor/')) return 'external_executor';
  if (rel.startsWith('logs/agent-smoke/')) return 'development_agent_smoke';
  if (rel === 'logs/model-probe') return 'development_model_probe';
  return 'unclassified';
}
const records = [];
for (const b of bundles.values()) {
  const context = await contextFor(b.stem), category = categorize(b.stem,context);
  const ids = unique([...b.metadata.map(m => m.thread_id), ...b.traces.flatMap(t => t.threads.map(s => s.thread_id))]);
  if (ids.length > 1) issues.push({ stem: relative(b.stem), issue: 'Multiple thread IDs in one source bundle; per-thread evidence split, launch attribution may be incomplete', thread_ids: ids });
  for (const id of ids.length ? ids : [null]) {
    const metadata = b.metadata.filter(m => m.thread_id === id || (!m.thread_id && ids.length <= 1));
    const traces = b.traces.flatMap(t => t.threads.filter(s => s.thread_id === id || (!s.thread_id && ids.length <= 1)).map(s => ({ file:t.file, changed_during_read:t.changed_during_read, ...s })));
    records.push({ stem: relative(b.stem), category, context, thread_id: id, metadata, starts: ids.length <= 1 ? b.starts : [], traces, evidence_sources: unique([...metadata.map(m=>m.file),...b.starts.map(s=>s.file),...traces.map(t=>t.file)]) });
  }
}
const groups = new Map();
for (const record of records) {
  const m = record.metadata[0], s = record.starts[0];
  const noThreadIdentity = m ? { name:m.name, started_at:m.started_at, duration_ms:m.duration_ms, exit_code:m.exit_code, configured_model:m.configured_model, configured_effort:m.configured_effort } : s ? { pid:s.pid, started_at:s.started_at, configured_model:s.configured_model, cwd:s.cwd } : { trace_hashes:record.traces.map(t=>sourceIndex[t.file]?.sha256).sort() };
  const key = record.thread_id ? 'thread:' + record.thread_id : 'no-thread:' + sha(JSON.stringify(noThreadIdentity));
  const group = groups.get(key) ?? []; group.push(record); groups.set(key,group);
}
const sessions = [];
for (const [key, evidence] of groups) {
  const threadID = evidence[0].thread_id;
  const metadata = evidence.flatMap(r=>r.metadata), starts = evidence.flatMap(r=>r.starts), traces = evidence.flatMap(r=>r.traces);
  const allTurns = new Map();
  for (const trace of traces) { const occurrences = new Map(); for (const turn of trace.completed_turns) { const signature = turn.event_id ? 'id:'+turn.event_id : sha(JSON.stringify(turn.usage)); const index=(occurrences.get(signature)??0)+1; occurrences.set(signature,index); allTurns.set(signature+':'+index,turn); } }
  const observedTurns = allTurns.size;
  const metaTurns = metadata.map(m=>m.completed_turns).filter(Number.isFinite);
  const completedTurns = Math.max(observedTurns,...metaTurns,0);
  const metadataOnlyTurns = Math.max(0,completedTurns-observedTurns);
  const usageFields = unique([...allTurns.values()].flatMap(t=>Object.keys(t.usage)).concat(metadata.flatMap(m=>Object.keys(m.usage))));
  const usage = {}, usageCoverage = {};
  for (const field of usageFields) {
    const reported = [...allTurns.values()].map(t=>t.usage[field]).filter(Number.isFinite);
    const fromMeta = metadata.map(m=>m.usage[field]).filter(Number.isFinite);
    const candidates = [sum(reported), ...fromMeta].filter(Number.isFinite);
    usage[field] = candidates.length ? Math.max(...candidates) : null;
    usageCoverage[field] = { observed_turns_reporting:reported.length, observed_completed_turns:observedTurns, metadata_only_turns:metadataOnlyTurns, reporting_basis:reported.length?'deduplicated CLI completed-turn usage':'metadata fallback', complete:completedTurns>0 && metadata.some(m=>m.exit_code===0) && ((observedTurns===completedTurns && reported.length===completedTurns) || metadata.some(m=>m.completed_turns===completedTurns && Number.isFinite(m.usage[field]) && m.exit_code===0)) };
  }
  const launchIdentities = new Set();
  for (const item of evidence) {
    for (const m of item.metadata) if(m.started_at) launchIdentities.add(JSON.stringify({thread:threadID,start:m.started_at,model:m.configured_model}));
    for (const s of item.starts) if(s.started_at&&!item.metadata.some(m=>m.started_at===s.started_at)) launchIdentities.add(JSON.stringify({thread:threadID,start:s.started_at,model:s.configured_model}));
  }
  const directInterruptions=[];
  for(const item of evidence) {
    for(const m of item.metadata)if(m.signal&&m.signal!=='0')directInterruptions.push({source:m.file,signal:m.signal});
    for(const s of item.starts)if(item.context?.interrupted_signal==='SIGKILL'&&item.context?.recovery?.stop_proof?.some(p=>p.pid===s.pid&&p.absent===true))directInterruptions.push({source:s.file,pid:s.pid,signal:'SIGKILL',evidence:'interrupted-process.json plus matching absent PID stop-proof'});
  }
  const failedTurns=Math.max(0,...traces.map(t=>t.failed_turns));
  const failedTerminal=metadata.some(m=>m.exit_code!==null&&m.exit_code!==0);
  const successfulTerminal=metadata.some(m=>m.exit_code===0);
  const incompleteAborted=!successfulTerminal&&evidence.some(r=>r.context?.state==='aborted');
  const noThreadFailure=!threadID&&failedTerminal;
  const knownModels=unique([...metadata.map(m=>m.configured_model),...starts.map(s=>s.configured_model)]);
  const knownEfforts=unique([...metadata.map(m=>m.configured_effort),...starts.map(s=>s.configured_effort)]);
  const categories=unique(evidence.map(r=>r.category));
  sessions.push({ key, thread_id:threadID, category:categories.length===1?categories[0]:'multiple_categories', categories, launch_attempts_lower_bound:Math.max(launchIdentities.size,1), launch_evidence_basis:launchIdentities.size?'deduplicated recorded launch timestamps':'CLI trace only; at least one launch', completed_session:completedTurns>0, completed_turns_lower_bound:completedTurns, observed_completed_turns:observedTurns, metadata_only_completed_turns:metadataOnlyTurns, terminal_success_observed:successfulTerminal, terminal_failure_observed:failedTerminal, failed_turns_observed:failedTurns, directly_evidenced_interruption:directInterruptions.length>0, interruption_evidence:directInterruptions, incomplete_in_aborted_context:incompleteAborted, no_thread_initialization_failure:noThreadFailure, completed_without_terminal_receipt:completedTurns>0&&!successfulTerminal&&!failedTerminal, active_or_incomplete:completedTurns===0&&!successfulTerminal&&!failedTerminal&&directInterruptions.length===0&&!incompleteAborted, configured_model:knownModels.length===1?knownModels[0]:null, configured_models_observed:knownModels, configured_effort:knownEfforts.length===1?knownEfforts[0]:null, configured_efforts_observed:knownEfforts, actual_models_observed:unique(metadata.map(m=>m.actual_model)), actual_model_versions_observed:unique(metadata.map(m=>m.actual_model_version)), usage, usage_field_coverage:usageCoverage, evidence_bundle_count:evidence.length, evidence_sources:unique(evidence.flatMap(e=>e.evidence_sources)), duplicate_evidence_bundles:evidence.length>1?evidence.map(e=>({stem:e.stem,category:e.category,sources:e.evidence_sources})):[], contexts:unique(evidence.map(e=>e.context?.id)).map(id=>({id,state:contexts.get(id)?.state,cohort:contexts.get(id)?.cohort})), snapshot_trace_changed:traces.some(t=>t.changed_during_read), limitations: unique([...(metadataOnlyTurns?['Some completed turns are known only from terminal metadata.']:[]),...(traces.filter(t=>t.completed_turns.length).length>1&&!traces.some(t=>t.completed_turns.some(x=>x.event_id))?['Copied or segmented turn events lack turn IDs; signatures plus occurrence counts give a conservative deduplicated lower bound.']:[])]) });
}
const contextLookup = { scope: 'Only thread IDs already present in persisted V2 CLI evidence; extract turn_context model/effort/timestamp only.', matched_files: 0, sessions_matched: 0, errors: [] };
const globalListing = spawnSync('rg', ['--files','--hidden',path.join(os.homedir(),'.codex','sessions'),'-g','*.jsonl'], {encoding:'utf8',maxBuffer:32*1024*1024});
const rolloutFiles = globalListing.status === 0 ? globalListing.stdout.split('\n').filter(Boolean) : [];
if(globalListing.status !== 0 && globalListing.status !== 1) contextLookup.errors.push('Could not list matching global session filenames');
for (const session of sessions.filter(s=>s.thread_id)) {
  const matched = rolloutFiles.filter(file=>path.basename(file).endsWith(session.thread_id+'.jsonl'));
  const selected=[];
  for(const file of matched) {
    const found=spawnSync('rg',['--no-filename','"type"\\s*:\\s*"turn_context"',file],{encoding:'utf8',maxBuffer:16*1024*1024});
    if(found.status!==0&&found.status!==1){contextLookup.errors.push({thread_id:session.thread_id,file,error:'turn_context lookup failed'});continue;}
    for(const line of found.stdout.split('\n').filter(Boolean)) {try{const e=JSON.parse(line);if(e.type==='turn_context')selected.push({file,timestamp:e.timestamp??null,model:e.payload?.model??null,effort:e.payload?.effort??e.payload?.reasoning_effort??null});}catch{contextLookup.errors.push({thread_id:session.thread_id,file,error:'Invalid selected turn_context JSON'});}}
  }
  session.turn_context_evidence=selected;
  session.turn_context_selected_fields_sha256=selected.length?sha(JSON.stringify(selected)):null;
  session.configured_model_source=session.configured_model?'CLI metadata/started':null;
  session.configured_effort_source=session.configured_effort?'CLI metadata/started':null;
  const observedModels=unique(selected.map(c=>c.model)),observedEfforts=unique(selected.map(c=>c.effort));
  session.turn_context_models=observedModels;session.turn_context_efforts=observedEfforts;
  session.configuration_matches_context=selected.length?(!session.configured_model||observedModels.every(m=>m===session.configured_model))&&(!session.configured_effort||observedEfforts.every(e=>e===session.configured_effort)):null;
  if(!session.configured_model&&observedModels.length===1){session.configured_model=observedModels[0];session.configured_model_source='Matched retained-thread turn_context';}
  if(!session.configured_effort&&observedEfforts.length===1){session.configured_effort=observedEfforts[0];session.configured_effort_source='Matched retained-thread turn_context';}
  if(selected.length){contextLookup.sessions_matched++;contextLookup.matched_files+=matched.length;}
}
const categories = unique(sessions.map(s=>s.category)).sort();
function totals(rows) { return { evidence_groups:rows.length, launch_attempts_lower_bound:sum(rows.map(s=>s.launch_attempts_lower_bound))??0, identified_thread_sessions:rows.filter(s=>s.thread_id).length, completed_sessions:rows.filter(s=>s.completed_session).length, completed_turns_lower_bound:sum(rows.map(s=>s.completed_turns_lower_bound))??0, terminal_successes:rows.filter(s=>s.terminal_success_observed).length, terminal_failures:rows.filter(s=>s.terminal_failure_observed).length, directly_evidenced_interrupted_sessions:rows.filter(s=>s.directly_evidenced_interruption).length, incomplete_in_aborted_context:rows.filter(s=>s.incomplete_in_aborted_context).length, no_thread_initialization_failures:rows.filter(s=>s.no_thread_initialization_failure).length, no_thread_unresolved:rows.filter(s=>!s.thread_id&&!s.no_thread_initialization_failure).length, completed_without_terminal_receipt:rows.filter(s=>s.completed_without_terminal_receipt).length, active_or_incomplete:rows.filter(s=>s.active_or_incomplete).length, configured_model_unknown_or_conflicting:rows.filter(s=>!s.configured_model).length, configured_effort_unknown_or_conflicting:rows.filter(s=>!s.configured_effort).length, usage_incomplete_sessions:rows.filter(s=>!s.usage_field_coverage.input_tokens?.complete||!s.usage_field_coverage.output_tokens?.complete).length, observed_input_token_lower_bound:sum(rows.map(s=>s.usage.input_tokens)), observed_output_token_lower_bound:sum(rows.map(s=>s.usage.output_tokens)) }; }
const categorySummary = categories.map(category=>({category,...totals(sessions.filter(s=>s.category===category))}));
const relocation = await json(path.join(root,'evaluation/blind-v2-pre-task-retention/relocation.json'));
const relocs = relocation ? [{ original_output_prefix:relocation.original_output_prefix, archive_output_prefix:relocation.archive_output_prefix }] : [];
const resolveHistoricalPath = file => relocs.reduce((p,r)=>p?.startsWith(r.original_output_prefix+path.sep)?r.archive_output_prefix+p.slice(r.original_output_prefix.length):p,file);
const blindCoverage=[];
for(const name of ['blind','blind-v2-pre-task-retention','blind-v2']) {
  const mapping=await json(path.join(root,'evaluation',name,'mapping.json'));if(!mapping)continue;
  const records=Object.values(mapping.records??{});
  blindCoverage.push({directory:name,completed:records.filter(r=>r.status==='completed').length,running:records.filter(r=>['preparing','running'].includes(r.status)).length,review_failed:records.filter(r=>r.status==='review_failed').length,authoritative:name==='blind-v2',historical_path_resolution: name==='blind-v2-pre-task-retention'?records.map(r=>({recorded:r.assessment_path??null,resolved:resolveHistoricalPath(r.assessment_path??null)})):[],does_not_change_original_records:true});
}
const zeroSessionAborts=[];
for(const name of await readdir(path.join(root,'results')))if(/^(formal|reuse|smoke)-/.test(name)&&!sessions.some(s=>s.contexts.some(c=>c.id===name))){const abort=await json(path.join(root,'results',name,'aborted.json'));if(abort)zeroSessionAborts.push({id:name,classification:abort.classification??null,model_session_evidence:0,note:'Aborted run container with no discovered CLI session evidence; not counted as model launch.'});}
const report={schema:'intloom-v2-model-session-inventory/1',snapshot_started_at:startedAt,snapshot_finished_at:new Date().toISOString(),scope_root:root,summary:totals(sessions),category_summary:categorySummary,turn_context_lookup:contextLookup,configured_model_effort_summary:[...new Set(sessions.map(s=>(s.configured_model??'unknown')+' / '+(s.configured_effort??'unknown')))].sort().map(key=>({configuration:key,...totals(sessions.filter(s=>(s.configured_model??'unknown')+' / '+(s.configured_effort??'unknown')===key))})),blind_cohorts:blindCoverage,sessions,unclassified_sources:sessions.filter(s=>s.categories.some(c=>c.startsWith('unclassified'))).map(s=>({key:s.key,sources:s.evidence_sources})),duplicate_evidence:sessions.filter(s=>s.duplicate_evidence_bundles.length).map(s=>({key:s.key,thread_id:s.thread_id,bundles:s.duplicate_evidence_bundles})),zero_session_aborted_containers:zeroSessionAborts,coverage:{candidate_files:files.length,metadata_files:metadataFiles.length,trace_candidates:traceFiles.length,cli_trace_files:traceFiles.length-nonCLI.length,non_cli_trace_files:nonCLI,source_sha256:sourceIndex,changed_during_read:Object.entries(sourceIndex).filter(([,v])=>v.changed_during_read).map(([file])=>file),exclusions:['Main chat and subagent development/reasoning sessions are not inventoried. Only persisted experiment CLI session IDs are counted; unlogged development calls remain unknown.','node_modules, .git, .codex, .cache and credentials are excluded from the experiment scan. A separate narrowly matched retained-thread lookup extracts only model/effort/timestamp from turn_context; no other global rollout content, prompts or reasoning are collected.','Only thread/turn lifecycle, usage and configured-model metadata are extracted. Item/reasoning/final-answer content is not collected.']},issues,actual_underlying_api_requests:null,complete_billing_available:false,new_model_calls:0,new_browser_runs:0,limitations:['This is retained CLI evidence coverage, not an account-wide or provider billing export.','A distinct thread/session is not an underlying API request. Multiple turns may occur in one session.','Launches without a thread are separate failures or unresolved attempts; copied metadata/logs are deduplicated.','Completion means at least one completed turn, separately from process exit success and professional acceptance.','Interrupted or missing usage remains unknown; observed token sums are lower bounds, not complete costs or currency.','Input includes cached tokens and output includes reasoning tokens; do not add subfields twice.','Active files may change during the snapshot; newly created files after discovery are covered by a later rerun.']};
const cell=x=>String(x??'未测量').replaceAll('|','\\|').replaceAll('\n','<br>');
const table=(heads,rows)=>'| '+heads.join(' | ')+' |\n| '+heads.map(()=> '---').join(' | ')+' |\n'+rows.map(r=>'| '+r.map(cell).join(' | ')+' |').join('\n')+'\n';
const md=['# 全实验 CLI 模型会话账本（快照）','', '扫描：'+startedAt+' 至 '+report.snapshot_finished_at+'。仅本实验目录；不含主聊天或协作 Agent 推理。零新模型、零新浏览器。','',table(['口径','数量'],[['启动尝试（去重下界）',report.summary.launch_attempts_lower_bound],['有 thread ID 的不同会话',report.summary.identified_thread_sessions],['至少完成一个 turn 的会话',report.summary.completed_sessions],['完成 turns（去重下界）',report.summary.completed_turns_lower_bound],['直接证据支持的中断会话',report.summary.directly_evidenced_interrupted_sessions],['已中止试验中的未终结会话',report.summary.incomplete_in_aborted_context],['无 thread 初始化失败',report.summary.no_thread_initialization_failures],['无 thread 未定尝试',report.summary.no_thread_unresolved],['底层 API 请求数','unknown'],['可完整计费','否：存在中断、缺失使用量及配置未知来源']]),'## 按来源分类','',table(['类别','启动下界','thread会话','完成会话','完成turns','直接中断','中止上下文未终结','无thread初始化失败','未完成且非已中止','完成turn但无终态回执','usage不完整'],categorySummary.map(r=>[r.category,r.launch_attempts_lower_bound,r.identified_thread_sessions,r.completed_sessions,r.completed_turns_lower_bound,r.directly_evidenced_interrupted_sessions,r.incomplete_in_aborted_context,r.no_thread_initialization_failures,r.active_or_incomplete,r.completed_without_terminal_receipt,r.usage_incomplete_sessions])),'## 盲评批次单列','',table(['目录','完成','运行/准备','失败','权威评分'],blindCoverage.map(r=>[r.directory,r.completed,r.running,r.review_failed,r.authoritative?'是':'否，历史成本单列不池化'])),'## 配置来源','', '配置来自 metadata/started；缺失时只按本账本已知 thread ID 定位匹配 turn_context 的 model/effort 字段，未读取其他会话内容。匹配 '+contextLookup.sessions_matched+' 个会话。provider 实际快照版本仍未知。','',table(['configured model / effort','启动下界','thread会话','完成会话'],report.configured_model_effort_summary.map(r=>[r.configuration,r.launch_attempts_lower_bound,r.identified_thread_sessions,r.completed_sessions])),'## 重复、未归类与覆盖边界','', '同一 thread ID 合并为一个会话；同一无 thread 失败的同名/时间/退出元数据也去重。发现 '+report.duplicate_evidence.length+' 组多份证据来源；完整来源与 SHA 位于 JSON，不重复相加。','',table(['去重键','证据 bundle 数','来源'],report.duplicate_evidence.map(r=>[r.key,r.bundles.length,r.bundles.map(b=>b.stem).join('; ')])),'', '未归类来源：'+JSON.stringify(report.unclassified_sources)+'。','', '零会话中止容器：'+JSON.stringify(zeroSessionAborts)+'。','', '候选文件 '+files.length+'，CLI trace '+report.coverage.cli_trace_files+'；未包含 CLI 生命周期的日志保留在覆盖清单但不计会话。扫描中变化的文件：'+JSON.stringify(report.coverage.changed_during_read)+'。','', '计费不能完整还原：中断或未报告字段保持未知，token 仅为去重已观测下界，不是金额。input 已包含 cached，output 已包含 reasoning。完成会话定义与程序退出成功、产品验收分开；一个 session 不是一个底层 API 请求。历史 relocation 只在本账本解析，不修改旧记录。','', '复跑：node execution/inventory-model-sessions.mjs。最终报告引用 snapshot_finished_at，并在所有执行和重评结束后复跑。',''];
await mkdir(output,{recursive:true});await writeFile(path.join(output,'model-session-inventory.json'),JSON.stringify(report,null,2)+'\n');await writeFile(path.join(output,'model-session-inventory.md'),md.join('\n'));
console.log(JSON.stringify({snapshot:report.snapshot_finished_at,...report.summary,categories:categorySummary.length,duplicates:report.duplicate_evidence.length,unclassified:report.unclassified_sources.length}));
