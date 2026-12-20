import { spawn } from 'node:child_process';
import { mkdir, writeFile, readFile } from 'node:fs/promises';
import { createWriteStream } from 'node:fs';
import path from 'node:path';

export async function agent({cwd, prompt, logs, name, model = 'gpt-6.2-astra', effort = 'xhigh', images = [], signal}) {
  await mkdir(logs, { recursive: true });
  const prefix = path.join(logs, name);
  const instructions = `Work only in the supplied project workspace. This is an isolated software engineering experiment. Do not access other experiment groups, external evaluator source, prior experiments, credentials, account files or unrelated projects. Do not send messages, publish, buy services or use paid APIs. Do not create git commits (the harness manages authorized experimental history). Do the requested engineering work and run meaningful tests. Do not replace the project with mock output. No external dependencies unless the task requires them.\n\n${prompt}`;
  await writeFile(`${prefix}.prompt.txt`, instructions);
  const args = ['exec','--ignore-user-config','--skip-git-repo-check','--sandbox','danger-full-access','-c','approval_policy="never"','-m',model,'-c',`model_reasoning_effort="${effort}"`,'--json','--color','never','-C',cwd,'-o',`${prefix}.last.txt`];
  for (const img of images) args.push('--image',img);
  args.push('-');
  const start = Date.now();
  const child = spawn('codex', args, {cwd, stdio:['pipe','pipe','pipe'],signal});
  const out = createWriteStream(`${prefix}.jsonl`), err = createWriteStream(`${prefix}.stderr`);
  await writeFile(`${prefix}.started.json`,JSON.stringify({pid:child.pid,model,effort,startedAt:new Date(start).toISOString(),cwd}));
  let stdout = '', stderr = '';
  child.stdout.on('data',d=>{ stdout += d; out.write(d); });
  child.stderr.on('data',d=>{ stderr += d; err.write(d); });
  child.stdin.end(instructions);
  const exitCode = await new Promise((resolve,reject)=>{child.once('error',reject);child.once('close',resolve);});
  await Promise.all([new Promise(r=>out.end(r)),new Promise(r=>err.end(r))]);
  const events = stdout.split('\n').filter(Boolean).flatMap(line=>{try{return [JSON.parse(line)]}catch{return []}});
  const turns = events.filter(e=>e.type==='turn.completed');
  const usage = turns.length ? turns.reduce((total,e)=>{for(const [k,v] of Object.entries(e.usage??{})) if(typeof v==='number') total[k]=(total[k]??0)+v; return total;},{}) : null;
  const tools = events.filter(e=>e.type==='item.completed' && ['command_execution','mcp_tool_call','web_search','file_change'].includes(e.item?.type));
  let final = ''; try{final=await readFile(`${prefix}.last.txt`,'utf8')}catch{}
  const result = {name,model_requested:model,model_version:null,reasoning_effort:effort,execution_type:'real_model',started_at:new Date(start).toISOString(),duration_ms:Date.now()-start,exit_code:exitCode,thread_id:events.find(e=>e.type==='thread.started')?.thread_id??null,completed_turns:turns.length,model_requests:null,tool_calls:tools.length,usage,final,errors:events.filter(e=>e.type==='error'||e.type==='turn.failed')};
  await writeFile(`${prefix}.meta.json`,JSON.stringify(result,null,2));
  if(exitCode!==0 || !turns.length) throw new Error(`Agent ${name} failed; see ${prefix}.meta.json`);
  return result;
}
