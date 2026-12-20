import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
const base=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const scheduler=77653;
const log=path.join(base,'logs/reuse-suite.jsonl');
const amendment=path.join(base,'execution/amendments/browser-host-2026-12-11');
const timer=setInterval(()=>{
 const lines=fs.readFileSync(log,'utf8').trim().split('\n').map(x=>JSON.parse(x));
 if(!lines.some(x=>x.event==='trial_end'&&x.id==='reuse-B-loom-01'))return;
 clearInterval(timer);
 const table=execFileSync('ps',['-axo','pid,ppid,pgid,command'],{encoding:'utf8'}).trim().split('\n').slice(1).map(l=>{const m=l.trim().match(/^(\d+)\s+(\d+)\s+(\d+)\s+(.*)$/);return m?{pid:+m[1],ppid:+m[2],pgid:+m[3],command:m[4]}:null}).filter(Boolean);
 const parent=table.find(p=>p.pid===scheduler);
 if(!parent?.command.includes('run-suite.mjs --mode reuse'))throw new Error('Reuse scheduler identity changed');
 process.kill(scheduler,'SIGSTOP');
 const children=table.filter(p=>p.ppid===scheduler&&p.command.includes('reuse-C-'));
 for(const p of children){try{process.kill(-p.pgid,'SIGTERM')}catch(e){if(e.code!=='ESRCH')throw e}}
 process.kill(scheduler,'SIGTERM');process.kill(scheduler,'SIGCONT');
 const record={at:new Date().toISOString(),reason:'Preserve finished initial A/B reuse; route all C reuse to uniformly revised browser-host cohort.',scheduler,stopped_children:children};
 fs.writeFileSync(path.join(amendment,'reuse-transition.json'),JSON.stringify(record,null,2));
 for(const g of ['original','skill','loom']){const d=path.join(base,'results',`reuse-C-${g}-01`);if(fs.existsSync(path.join(d,'started.json')))fs.writeFileSync(path.join(d,'aborted.json'),JSON.stringify({...record,classification:'administrative_transition_before_revised_c'},null,2));}
 console.log(JSON.stringify(record));
},25);
