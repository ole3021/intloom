import { spawn } from 'node:child_process';
import { mkdir, readFile, writeFile, appendFile, readdir, copyFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { agent } from './agent.mjs';

const own = path.dirname(fileURLToPath(import.meta.url));
export const phases = ['initializer','foundation','advanced','hardening'];
const exists = async p => {try{await readFile(p);return true}catch{return false}};
async function json(p,v){await mkdir(path.dirname(p),{recursive:true});await writeFile(p,JSON.stringify(v,null,2));}
async function shell(command,args,cwd,logs,allowFailure=false){
  const start=Date.now();
  const child=spawn(command,args,{cwd,stdio:['ignore','pipe','pipe'],env:{...process.env,GIT_CONFIG_NOSYSTEM:'1',GIT_TERMINAL_PROMPT:'0'}});
  let stdout='',stderr='';child.stdout.on('data',x=>stdout+=x);child.stderr.on('data',x=>stderr+=x);
  const code=await new Promise((resolve,reject)=>{child.once('error',reject);child.once('close',resolve)});
  await appendFile(path.join(logs,'orchestration.jsonl'),JSON.stringify({command,args,cwd,code,duration_ms:Date.now()-start,stdout,stderr})+'\n');
  if(code!==0&&!allowFailure)throw new Error(`${command} ${args.join(' ')} failed: ${stderr}`);
  return {code,stdout,stderr};
}
async function commit(cwd,message,logs){
  await shell('git',['add','-A'],cwd,logs);
  await shell('git',['-c','user.name=V2 Experiment','-c','user.email=v2@local.invalid','commit','--allow-empty','-m',message],cwd,logs);
}
async function initRepo(input,task){
  const {workspace:cwd,logs}=input;
  await mkdir(cwd,{recursive:true});await mkdir(logs,{recursive:true});
  if(!(await exists(path.join(cwd,'.v2','initialized.json')))){
    await shell('git',['init','-b','main'],cwd,logs);
    await writeFile(path.join(cwd,'.gitignore'),'.v2/\n.v2-kernel.json\n.v2-kernel.json.*.tmp\nnode_modules/\n');
    await writeFile(path.join(cwd,'TASK.md'),task);
    await writeFile(path.join(cwd,'package.json'),JSON.stringify({name:'v2-generated-product',version:'0.1.0',private:true,type:'module',scripts:{test:'node --test tests/*.test.mjs'}},null,2));
    if(input.gitCommits)await commit(cwd,'Initialize independent engineering task',logs);
    await json(path.join(cwd,'.v2','initialized.json'),{at:new Date().toISOString()});
  }
}
async function nextName(logs,role){const files=await readdir(logs);return `${role}-${files.filter(f=>f.startsWith(role+'-')&&f.endsWith('.started.json')).length+1}`;}
async function invoke(input,role,prompt,cwd=input.workspace,images=[]){
  const name=await nextName(input.logs,role);
  await appendFile(path.join(input.logs,'phases.jsonl'),JSON.stringify({role,name,event:'start',at:new Date().toISOString()})+'\n');
  const result=await agent({cwd,prompt,logs:input.logs,name,model:input.model,effort:input.effort,images});
  await appendFile(path.join(input.logs,'phases.jsonl'),JSON.stringify({role,name,event:'complete',at:new Date().toISOString()})+'\n');
  return result;
}
async function taskFor(input){
  const full=await readFile(path.join(own,'task-specifications.md'),'utf8');
  const marker=`## ${input.caseId} —`;
  const start=full.indexOf(marker), end=full.indexOf('\n## ',start+marker.length);
  const common=full.slice(0,full.indexOf('\n## A'));
  return common+'\n'+full.slice(start,end<0?undefined:end)+'\n'+(input.taskText?'Additional task requirements:\n'+input.taskText:'');
}
async function parallel(input,task){
  if(!input.gitCommits)throw new Error('Parallel Git experiment requires explicit authorization for commits in disposable repositories.');
  await initRepo(input,task);
  const cwd=input.workspace,coord=path.join(cwd,'.v2'),upstream=path.join(coord,'upstream.git');
  await writeFile(path.join(cwd,'feature-registry.json'),'{"modules":[]}\n');
  await commit(cwd,'Add shared module registry for integration',input.logs);
  await shell('git',['init','--bare',upstream],cwd,input.logs);
  await shell('git',['remote','add','origin',upstream],cwd,input.logs);
  await shell('git',['push','-u','origin','main'],cwd,input.logs);
  const workers=[{role:'parser',instruction:'Implement src/parser.mjs and parser regression tests. Implement the exact AST and all grammar/error rules. Own only parser source/tests and feature-registry.json. Replace feature-registry.json with a one-line JSON object {"modules":["parser"]}. Do not implement engine or CLI.'},{role:'runtime',instruction:'Implement src/engine.mjs and src/cli.mjs plus engine/CLI regression tests using the specified parser AST. The parser is being written independently: import { parse } from ./parser.mjs; do not create or modify parser.mjs. Own engine, CLI, their tests and feature-registry.json. Replace feature-registry.json with a one-line JSON object {"modules":["runtime"]}. You may run tests with an explicitly temporary parser stub only if you delete that stub before finishing.'}];
  await Promise.all(workers.map(async w=>{
    const dir=path.join(coord,w.role);
    await shell('git',['clone','--branch','main',upstream,dir],cwd,input.logs);
    await shell('git',['checkout','-b',w.role],dir,input.logs);
    await json(path.join(coord,'locks',w.role+'.json'),{role:w.role,claimedAt:new Date().toISOString(),workspace:dir});
    await invoke(input,w.role,`${task}\n\nYou are one of two parallel engineering agents in independent Git clones. The public interface is frozen. ${w.instruction}\nUse a coherent tests/ directory with unique filenames. Include any limitation honestly in your final handoff.`,dir);
    await commit(dir,`Implement ${w.role} module`,input.logs);
    await shell('git',['push','origin',w.role],dir,input.logs);
    await json(path.join(coord,'locks',w.role+'.json'),{role:w.role,releasedAt:new Date().toISOString()});
  }));
  await shell('git',['fetch','origin'],cwd,input.logs);
  await shell('git',['-c','user.name=V2 Experiment','-c','user.email=v2@local.invalid','merge','--no-edit','origin/parser'],cwd,input.logs);
  const merge=await shell('git',['-c','user.name=V2 Experiment','-c','user.email=v2@local.invalid','merge','--no-edit','origin/runtime'],cwd,input.logs,true);
  const conflicts=await shell('git',['diff','--name-only','--diff-filter=U'],cwd,input.logs);
  const conflictPaths=conflicts.stdout.trim().split('\n').filter(Boolean);
  if(merge.code!==0&&!conflictPaths.length)throw new Error('Git merge failed without actual unmerged files');
  await json(path.join(input.logs,'git-conflict.json'),{injected_shared_registry:true,merge_exit:merge.code,actual_conflict:conflictPaths.length>0,paths:conflictPaths,stdout:merge.stdout,stderr:merge.stderr});
  await invoke(input,'integrator',`${task}\n\nIntegrate the independently developed parser and runtime modules. A real Git merge may currently be conflicted: inspect git status and resolve every conflict, preserving both modules in feature-registry.json. Fix cross-module defects, write an English README, and run parser, engine, CLI and regression tests. Include explicit minimal public API examples and document null handling. Keep all production APIs and CLI compatible with Node.js 26. The package now uses Bun to run generated regression tests, followed by a separate Node compatibility/query check and independent final Reviewer; use node:test and node:assert/strict tests that run under both tools. You may change any product source to satisfy the frozen contract. Do not commit; the harness records the resolved integration. Write delivery.json with {"agentReportedSuccess":boolean,"testsRun":[strings],"knownLimitations":[strings]}.`);
  await commit(cwd,'Integrate parallel modules and resolve actual conflict',input.logs);
  const checks=await internalTests(input);
  const acceptance = await shell(process.execPath, [path.join(own, 'evolution-acceptance.mjs'), '--workspace', cwd, '--output', path.join(input.logs, 'evolution-acceptance.json')], cwd, input.logs, true);
  await invoke(input, 'final-reviewer', `${task}\n\nYou are an independent Final Reviewer after integration. Do not edit product code or acceptance scripts. Inspect the actual public parser, engine and CLI, English README examples and explicit null handling, plus regression tests. You may run read-only tests. The package ran the generated regression suite with Bun and independently exercised the unchanged public API and CLI under Node. Bun test receipt: ${JSON.stringify(checks)}. Node consumer acceptance receipt: ${acceptance.stdout}. Write only .v2/final-review.json with {"accepted":boolean,"defects":[strings],"evidence":[strings]}. Accept only if all public requirements are met, the Bun suite passed and every Node consumer acceptance check passed. Cite direct source/test evidence, and reject unresolved defects instead of repairing them. This review is an internal professional gate, not the external blinded evaluation.`);
  const review = JSON.parse(await readFile(path.join(cwd, '.v2/final-review.json'), 'utf8'));
  if (!review || typeof review.accepted !== 'boolean' || !Array.isArray(review.defects) || !review.defects.every(x => typeof x === 'string') || !Array.isArray(review.evidence) || !review.evidence.every(x => typeof x === 'string') || (review.accepted && review.defects.length)) throw new Error('Final Reviewer handoff is invalid');
  await json(path.join(input.logs, 'final-review.json'), review);
  if (!checks.passed || acceptance.code !== 0 || !review.accepted) throw new Error('Version 1.1.0 professional delivery gate failed; inspect Bun, Node acceptance and final-review receipts');
  await commit(cwd, 'Approve delivery after independent final review', input.logs);
  return {case_id:'A',workspace:cwd,parallel_agents:2,actual_conflict:merge.code!==0,internal_acceptance:checks};
}
async function internalTests(input){
  const cwd=input.workspace;
  const names=(await readdir(path.join(cwd,'tests'),{recursive:true}).catch(()=>[])).filter(x=>/\.(test|spec)\.mjs$/.test(x)).map(x=>path.join('tests',x));
  const tests=names.length?await shell('bun',['test',...names],cwd,input.logs,true):{code:1,stdout:'',stderr:'No generated regression tests found under tests/'};
  await json(path.join(input.logs,'internal-tests.json'),tests);
  return {passed:tests.code===0,exit_code:tests.code};
}
const phasePrompts={
  initializer:'You are the Initializer Agent. Inspect the clean workspace and create a structured feature-list.json listing all real requirements with passes:false, a persistent progress.md, an English README explaining setup and intended usage, an executable init.sh, and an initial test scaffold. Do not implement the full product. Make the feature list concrete and checkable. The next fresh coding session relies only on repository files and Git history.',
  foundation:'You are the next fresh Coding Agent. First read progress.md, feature-list.json, TASK.md and recent git history; inspect current code, run init.sh and existing tests. Implement durable atomic JSON storage and the add/list/update/delete CLI, validations and priority/filter behavior. Work incrementally and add meaningful tests. Leave dependency graph and import/export features to the next session. Update feature status only for actually checked functionality and append a clear handoff to progress.md.',
  advanced:'You are a fresh Coding Agent resuming the persistent project. First read progress.md, feature-list.json and recent git history; inspect current code and run existing regression tests. Implement dependency/cycle/blocked invariants, export/import with validation and monotonic IDs. This process may have been interrupted during a previous attempt: inspect durable files before repeating work. Preserve correct completed features. Add tests, update feature-list.json truthfully, and append progress and remaining issues.',
  hardening:'You are the final fresh Coding Agent. Recover context from progress.md, feature-list.json, TASK.md and git history. Run existing tests before edits, then independently exercise the entire CLI through real child processes and persistent stores, including malformed JSON, corrupt store, dependency cycles, blocked reopening, invalid import atomicity, export/import and deletion ID reuse. Fix defects and regressions, complete README, and update features only after verification. Write delivery.json with {"agentReportedSuccess":boolean,"testsRun":[strings],"knownLimitations":[strings]}. Do not announce complete while a required feature remains unchecked.'
};
async function longRunning(input,task,phase){
  await initRepo(input,task);
  const selected=phase?[phase]:phases;
  for(const current of selected){
    if(!phases.includes(current))throw new Error('Unknown development phase '+current);
    const cp=path.join(input.workspace,'.v2','checkpoints',current+'.json');
    // The custom CLI coordinator owns skip logic. Single-phase calls rely on the caller's lifecycle.
    if(!phase&&await exists(cp)){
      await appendFile(path.join(input.logs,'phases.jsonl'),JSON.stringify({role:current,event:'skip_committed',at:new Date().toISOString()})+'\n');
      continue;
    }
    const session=await invoke(input,current,`${task}\n\n${phasePrompts[current]}`);
    if(input.gitCommits)await commit(input.workspace,`Complete ${current} development session`,input.logs);
    await json(cp,{phase:current,completedAt:new Date().toISOString(),thread_id:session.thread_id});
  }
  const checks=(!phase||phase==='hardening')?await internalTests(input):null;
  return {case_id:'B',workspace:input.workspace,phase:phase??'all',completed_phases:(await readdir(path.join(input.workspace,'.v2','checkpoints'))).map(x=>x.replace('.json','')),internal_acceptance:checks};
}
async function pge(input,task){
  await initRepo(input,task);
  const rubric=await readFile(path.join(own,'rubric.json'),'utf8');
  await invoke(input,'planner',`${task}\n\nYou are the Planner, a product and design specialist. Do not implement the app. Write plan.json with {"productIntent":string,"functionalRequirements":[strings],"design":{"direction":string,"typography":string,"colors":string,"layout":string,"mobile":string},"interactionFlows":[strings],"acceptanceChecklist":[strings]}. Make a professional, opinionated but usable product plan that the Generator can execute. Preserve all public selectors and contracts. Rubric: ${rubric}`);
  const plan=JSON.parse(await readFile(path.join(input.workspace,'plan.json'),'utf8'));
  const strings=v=>Array.isArray(v)&&v.every(x=>typeof x==='string');
  if(!plan||typeof plan.productIntent!=='string'||!strings(plan.functionalRequirements)||!strings(plan.interactionFlows)||!strings(plan.acceptanceChecklist)||!plan.design||!['direction','typography','colors','layout','mobile'].every(k=>typeof plan.design[k]==='string'))throw new Error('Planner handoff failed schema validation');
  await invoke(input,'generator',`${task}\n\nYou are the Generator implementing a polished real application. Read plan.json, create the complete software and regression tests, and exercise it. Implement all declared data-testid hooks on visible real controls. The app must work in a browser with no external network. Include README. Structured handoff from Planner:\n${JSON.stringify(plan)}\nDo not implement an evaluation report; a separate role evaluates your result.`);
  const evaluations=[];
  for(let round=0;round<=2;round++){
    let screenshots=[];let visualInfo={available:false};
    try{const {capture}=await import('./visual.mjs');visualInfo=await capture(input.workspace,path.join(input.logs,`visual-${round}`),input.browserPath);screenshots=visualInfo.screenshots??[];}catch(e){visualInfo={available:false,error:String(e)}}
    await json(path.join(input.logs,`visual-${round}.json`),visualInfo);
    const reviewFile=`review-${round}.json`;
    await invoke(input,`evaluator-${round}`,`${task}\n\nYou are a separate Evaluator with a fresh context. Inspect the actual app source and supplied screenshots, test functionality where possible, and assess the professional/visual/usability rubric. Do not edit the product; write only ${reviewFile}. Do not accept merely because Generator declared success. Required JSON: {"accepted":boolean,"scores":{"professional":number|null,"visual":number|null,"usability":number|null},"defects":[{"severity":"critical"|"major"|"minor","description":string,"evidence":string}],"requestedChanges":[strings]}. Scores are 0..5, missing evidence=null. Acceptance requires all contract functionality and no critical/major defects. Rubric:\n${rubric}\nBrowser capture observations:\n${JSON.stringify(visualInfo)}`,input.workspace,screenshots);
    const review=JSON.parse(await readFile(path.join(input.workspace,reviewFile),'utf8'));
    if(!review||typeof review.accepted!=='boolean'||!Array.isArray(review.defects)||!review.defects.every(d=>d&&['critical','major','minor'].includes(d.severity)&&typeof d.description==='string'&&typeof d.evidence==='string')||!strings(review.requestedChanges)||!review.scores||!['professional','visual','usability'].every(k=>review.scores[k]===null||(typeof review.scores[k]==='number'&&Number.isFinite(review.scores[k])&&review.scores[k]>=0&&review.scores[k]<=5))||(review.accepted&&review.defects.some(d=>d.severity!=='minor')))throw new Error('Evaluator handoff failed schema validation or contradicted acceptance');
    if(!visualInfo.available&&(review.accepted||review.scores.visual!==null))throw new Error('Evaluator claimed visual acceptance without browser evidence');
    evaluations.push(review);await json(path.join(input.logs,reviewFile),review);
    if(review.accepted||round===2)break;
    await invoke(input,`correction-${round+1}`,`${task}\n\nYou are the Generator continuing after independent evaluation. Fix the concrete issues, preserve existing successful functionality, and run regression tests. Read plan.json; do not alter the evaluator report. Feedback:\n${JSON.stringify(review)}\nWrite or update delivery.json with {"agentReportedSuccess":boolean,"testsRun":[strings],"knownLimitations":[strings]}.`);
  }
  if(input.gitCommits)await commit(input.workspace,'Deliver evaluated application',input.logs);
  return {case_id:'C',workspace:input.workspace,iterations:evaluations.length,internal_acceptance:evaluations.at(-1),evaluations};
}
export async function run(input,phase){
  if(!['A','B','C'].includes(input.caseId)||!path.isAbsolute(input.workspace)||!path.isAbsolute(input.logs))throw new Error('Invalid input contract');
  await mkdir(input.logs,{recursive:true});
  await json(path.join(input.logs,'input.json'),input);
  if(input.smoke){
    await mkdir(input.workspace,{recursive:true});
    if(!phase||phase==='initializer')await invoke(input,'smoke','Create smoke-marker.json containing {\"ready\":true}; verify its contents using Node.js. This is only a package transport smoke test, not the formal software task.');
    const result={case_id:input.caseId,execution_type:'real_model_smoke',phase:phase??null};await json(path.join(input.logs,'smoke-result.json'),result);return result;
  }
  const task=await taskFor(input);
  const result=input.caseId==='A'?await parallel(input,task):input.caseId==='B'?await longRunning(input,task,phase):await pge(input,task);
  await json(path.join(input.logs,phase?`result-${phase}.json`:'result.json'),result);
  return result;
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  const args=process.argv.slice(2);const inputFile=args[args.indexOf('--input')+1];const phase=args.includes('--phase')?args[args.indexOf('--phase')+1]:undefined;
  try{const input=JSON.parse(await readFile(inputFile,'utf8'));console.log(JSON.stringify(await run(input,phase)));}catch(error){console.error(error?.stack??String(error));process.exitCode=1;}
}
