import {spawn} from 'node:child_process';
import {mkdir,readFile,writeFile,readdir,cp,stat} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {tmpdir} from 'node:os';
import {createHash} from 'node:crypto';
const base=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const args=process.argv.slice(2);const option=(name,fallback)=>args.includes(name)?args[args.indexOf(name)+1]:fallback;
const batch=option('--batch','');if(batch&&!/^[A-Za-z0-9_-]+$/.test(batch))throw new Error('Batch must contain only letters, digits, underscores or hyphens');
const cohort=option('--cohort','initial');if(!/^[A-Za-z0-9_-]+$/.test(cohort))throw new Error('Invalid cohort');
const idOffset=Number(option('--id-offset','0'));if(!Number.isSafeInteger(idOffset)||idOffset<0)throw new Error('Invalid id offset');
const resultsRoot=path.join(base,'results',batch);
const mode=option('--mode','formal');const consumer=path.resolve(option('--consumer',path.join(base,'consumption','installed')));
const selected=option('--cases','ABC').split('');const repeats=Number(option('--repeats','3'));const concurrency=Number(option('--concurrency','2'));
const slugs={A:'parallel-agent-engineering',B:'long-running-agent',C:'planner-generator-evaluator'};
const groups=option('--groups','original,skill,loom').split(',');
const model=option('--model','gpt-6.2-astra'),effort=option('--effort','xhigh');
const browserPath=option('--browser-path',process.env.V2_BROWSER_PATH);
const delay=ms=>new Promise(r=>setTimeout(r,ms));
async function json(p,v){await mkdir(path.dirname(p),{recursive:true});await writeFile(p,JSON.stringify(v,null,2));}
async function readJSON(p){return JSON.parse(await readFile(p,'utf8'));}
const root=await readJSON(path.join(base,'audit/environment.json'));
async function launch(command,argv,cwd,logPrefix){
  const {createWriteStream}=await import('node:fs');const out=createWriteStream(logPrefix+'.stdout'),err=createWriteStream(logPrefix+'.stderr');
  const child=spawn(command,argv,{cwd,detached:true,stdio:['ignore','pipe','pipe']});let stdout='',stderr='';
  child.stdout.on('data',x=>{stdout+=x;out.write(x)});child.stderr.on('data',x=>{stderr+=x;err.write(x)});
  const completed=new Promise((resolve,reject)=>{child.once('error',reject);child.once('close',async(code,signal)=>{await Promise.all([new Promise(r=>out.end(r)),new Promise(r=>err.end(r))]);resolve({code,signal,stdout,stderr});});});
  return {child,completed};
}
function kill(pid,group=false){try{process.kill(group?-pid:pid,'SIGKILL');return {pid,group,sent:true}}catch(e){return {pid,group,sent:false,error:e.code}}}
async function runOne(caseId,group,repetition){
  const id=`${mode}-${caseId}-${group}-${String(repetition+idOffset).padStart(2,'0')}`;
  const resultDir=path.join(resultsRoot,id),logs=path.join(resultDir,'logs');
  try{await stat(path.join(resultDir,'trial.json'));console.log(JSON.stringify({event:'skip_existing',id}));return;}catch{}
  try{await stat(path.join(resultDir,'started.json'));console.log(JSON.stringify({event:'incomplete_attempt_requires_explicit_recovery',id}));return;}catch{}
  await mkdir(logs,{recursive:true});
  const workspace=path.join(tmpdir(),'intloom-professional-v2',root.git_sha.slice(0,8),batch||'initial',id,'project');
  await mkdir(workspace,{recursive:true});
  const dataDir=path.join(path.dirname(workspace),'kernel-data');
  const input={caseId,workspace,logs,model,effort,gitCommits:true,...(caseId==='C'&&browserPath?{browserPath}:{}),...(mode==='smoke'?{smoke:true}:{}),...(mode==='reuse'?{taskText:(await readJSON(path.join(base,'evaluation','reuse-specifications.json'))).cases[caseId].taskText}:{})};
  const inputFile=path.join(resultDir,'input.json');await json(inputFile,input);
  const pkg=path.join(consumer,'node_modules','@professional-v2',slugs[caseId]+'-'+group);
  const manifestBytes=await readFile(path.join(pkg,'package.json'));const manifest=JSON.parse(manifestBytes);
  const resources=path.join(pkg,group==='loom'?'resources/harness':'harness');
  const distribution={name:manifest.name,version:manifest.version,manifest_sha256:createHash('sha256').update(manifestBytes).digest('hex'),harness_sha256:createHash('sha256').update(await readFile(path.join(resources,'main.mjs'))).digest('hex'),visual_sha256:createHash('sha256').update(await readFile(path.join(resources,'visual.mjs'))).digest('hex')};
  const kernelModule=path.join(consumer,'node_modules','@intloom','kernel','dist','index.js');
  const driver=path.join(base,'harness','kernel-driver.mjs');
  const startArgs=group==='loom'?[driver,'start','--built',pkg,'--work-dir',workspace,'--data-dir',dataDir,'--input-file',inputFile,'--kernel-module',kernelModule,'--env','HOME']:[path.join(pkg,group==='skill'?'scripts':'bin','run.mjs'),'--input',inputFile];
  const began=Date.now();const trial={id,case_id:caseId,group_id:group,repetition,cohort,distribution,execution_type:mode==='formal'?'real_model':mode==='smoke'?'real_model_smoke':'real_model_reuse',model,model_version:null,reasoning_effort:effort,started_at:new Date(began).toISOString(),workspace,package:pkg,git_sha:root.git_sha,human_intervention:0,retry_count:0,phases:[],failure_reason:null,recovery:null};
  console.log(JSON.stringify({event:'trial_start',id,workspace}));await json(path.join(resultDir,'started.json'),trial);
  try{
    let active=await launch(process.execPath,startArgs,workspace,path.join(resultDir,'launch-1'));
    let done=false;active.completed.finally(()=>{done=true;});
    if(caseId==='B'&&mode==='formal'){
      while(!done){
        const names=await readdir(logs);
        const advanced=names.find(n=>n.startsWith('advanced-')&&n.endsWith('.started.json'));
        if(advanced){
          const started=await readJSON(path.join(logs,advanced));
          const jsonl=await readFile(path.join(logs,advanced.replace('.started.json','.jsonl')),'utf8').catch(()=>'');
          let alive=true;try{process.kill(started.pid,0)}catch{alive=false}
          const completedMeta=names.includes(advanced.replace('.started.json','.meta.json'));
          if(alive&&!completedMeta&&!jsonl.includes('"turn.completed"')&&jsonl.includes('"turn.started"')&&Date.now()-new Date(started.startedAt).getTime()>10000){
            let snapshot=null;if(group==='loom')snapshot=await readJSON(path.join(workspace,'.v2-kernel.json'));
            await json(path.join(resultDir,'before-interruption.json'),snapshot??{pid:active.child.pid,advanced:started});
            const killed=[kill(active.child.pid,true)];
            if(snapshot)for(const tracked of snapshot.record?.processes??[])killed.push(kill(tracked.pid,tracked.kind==='command'));
            trial.recovery={injected:true,kind:'SIGKILL_live_processes',at:new Date().toISOString(),killed,run_id:snapshot?.runId??null};
            const interrupted=await active.completed;await json(path.join(resultDir,'interrupted-process.json'),interrupted);
            await delay(1000);
            const probes=[{pid:active.child.pid,group:true},{pid:started.pid,group:false},...(snapshot?.record?.processes??[]).map(p=>({pid:p.pid,group:p.kind==='command'}))];
            for(let wait=0;wait<120;wait++){
              for(const probe of probes){try{process.kill(probe.group?-probe.pid:probe.pid,0);probe.absent=false;}catch(e){probe.absent=e.code==='ESRCH';}}
              if(probes.every(p=>p.absent))break;await delay(250);
            }
            trial.recovery.stop_proof=probes;
            if(!probes.every(p=>p.absent))throw new Error('Interrupted processes did not terminate; automatic restart withheld');
            const resumeArgs=group==='loom'?[driver,'resume','--run-id',snapshot.runId,'--work-dir',workspace,'--data-dir',dataDir,'--processes-stopped','--kernel-module',kernelModule,'--env','HOME']:startArgs;
            active=await launch(process.execPath,resumeArgs,workspace,path.join(resultDir,'launch-2'));trial.retry_count=1;
            break;
          }
        }
        await delay(500);
      }
    }
    const exit=await active.completed;trial.execution_duration_ms=Date.now()-began;trial.runtime_exit_code=exit.code;trial.runtime_signal=exit.signal;
    trial.runtime_reported_success=exit.code===0;
    if(exit.code!==0)trial.failure_reason=exit.stderr.slice(-4000)||'Runtime exited unsuccessfully';
    if(trial.recovery)trial.recovery.runtime_resumed=exit.code===0;
    if(group==='loom'){const snapshot=await readJSON(path.join(workspace,'.v2-kernel.json')).catch(()=>null);if(snapshot){await json(path.join(resultDir,'kernel.json'),snapshot);trial.kernel_run_id=snapshot.runId;trial.kernel_status=snapshot.outcome;}}
    if(mode==='smoke'){
      const marker=await readJSON(path.join(workspace,'smoke-marker.json')).catch(()=>null);trial.acceptance={kind:'plumbing_smoke',passed:marker?.ready===true};
    }else{
      const evaluated=await launch(process.execPath,[path.join(base,'evaluation',mode==='reuse'?'evaluate-reuse.mjs':'evaluate.mjs'),'--case',caseId,'--workspace',workspace,'--output',path.join(resultDir,'external-evaluation.json')],base,path.join(resultDir,'external-evaluator'));
      const e=await evaluated.completed;const evaluation=await readJSON(path.join(resultDir,'external-evaluation.json'));
      trial.acceptance={kind:'independent_blackbox',passed:evaluation.passed===true&&e.code===0&&evaluation.total>0,passed_checks:evaluation.passedChecks??(evaluation.total-evaluation.failed),total_checks:evaluation.total,failed_checks:evaluation.failed,evaluator_exit:e.code};
      if(trial.recovery)trial.recovery.independently_verified=trial.acceptance.passed;
    }
    trial.agent_reported=await readJSON(path.join(workspace,'delivery.json')).catch(()=>null);
    trial.internal_acceptance=await readJSON(path.join(logs,'internal-tests.json')).catch(()=>null);
    if(caseId==='C'){const rs=(await readdir(logs)).filter(n=>/^review-\d+\.json$/.test(n)).sort();if(rs.length)trial.internal_acceptance=await readJSON(path.join(logs,rs.at(-1)));}
  }catch(error){trial.failure_reason=error.stack??String(error);trial.runtime_reported_success=false;}
  trial.duration_ms=Date.now()-began;trial.finished_at=new Date().toISOString();
  const files=await readdir(logs);const metas=[];for(const f of files.filter(n=>n.endsWith('.meta.json')))metas.push(await readJSON(path.join(logs,f)));
  trial.completed_agent_sessions=metas.length;trial.started_agent_sessions=files.filter(n=>n.endsWith('.started.json')).length;trial.actual_model_request_count=null;
  trial.token_usage=metas.reduce((acc,m)=>{for(const[k,v]of Object.entries(m.usage??{}))acc[k]=(acc[k]??0)+v;return acc;},{});
  trial.token_usage_completeness=trial.completed_agent_sessions===trial.started_agent_sessions?'complete_cli_reported_sessions':'partial_interrupted_session_usage_unknown';
  trial.tool_calls=metas.reduce((sum,m)=>sum+m.tool_calls,0);
  await json(path.join(resultDir,'trial.json'),trial);
  await cp(workspace,path.join(resultDir,'artifact'),{recursive:true,filter:source=>!source.split(path.sep).includes('node_modules')&&!source.includes(path.sep+'.v2'+path.sep+'upstream.git')&&!source.includes(path.sep+'.v2'+path.sep+'parser')&&!source.includes(path.sep+'.v2'+path.sep+'runtime')});
  console.log(JSON.stringify({event:'trial_end',id,duration_ms:trial.duration_ms,acceptance:trial.acceptance,failure:trial.failure_reason}));
}
const queue=[];for(let rep=1;rep<=repeats;rep++)for(const caseId of selected){const rotated=[...groups.slice((rep-1)%groups.length),...groups.slice(0,(rep-1)%groups.length)];for(const group of rotated)queue.push({caseId,group,repetition:rep});}
await json(path.join(base,'execution',`${batch?batch+'-':''}${cohort!=='initial'?cohort+'-':''}${mode}-schedule.json`),{model,effort,cohort,idOffset,browserPath:browserPath??null,concurrency,queue,created_at:new Date().toISOString(),order:'Latin rotation per repetition; shared-host contention is a limitation'});
let next=0;await Promise.all(Array.from({length:concurrency},async()=>{while(next<queue.length){const item=queue[next++];await runOne(item.caseId,item.group,item.repetition);}}));
