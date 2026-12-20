import {readdir,stat,rm,readFile,writeFile} from 'node:fs/promises';
import {spawnSync} from 'node:child_process';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
const base=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const evidenceFile=path.join(base,'reports','git-evidence-archiving.json');
let records=[];
try{records=JSON.parse(await readFile(evidenceFile,'utf8'));}catch(error){if(error.code!=='ENOENT')throw error;}
for(const name of await readdir(path.join(base,'results'))){
 for(const snapshot of ['artifact','artifact-at-abort']){
 const result=path.join(base,'results',name),artifact=path.join(result,snapshot),git=path.join(artifact,'.git');
 try{if(!(await stat(git)).isDirectory())continue;await stat(path.join(result,snapshot==='artifact'?'trial.json':'aborted.json'));}catch{continue;}
 const basename=snapshot==='artifact'?'project-history':'project-history-at-abort';
 const bundle=path.join(result,basename+'.bundle');
 const r=spawnSync('git',['bundle','create',bundle,'--all'],{cwd:artifact,encoding:'utf8'});
 if(r.status!==0){records.push({trial:name,archived:false,error:r.stderr});continue;}
 const verified=spawnSync('git',['bundle','verify',bundle],{cwd:artifact,encoding:'utf8'});
 if(verified.status!==0)throw new Error(verified.stderr);
 const history=spawnSync('git',['log','--all','--format=%H %ad %s','--date=iso-strict'],{cwd:artifact,encoding:'utf8'});
 await writeFile(path.join(result,basename+'.txt'),history.stdout);
 await rm(git,{recursive:true});
 records.push({trial:name,snapshot,archived:true,bundle,verified:true,reason:'Keep the copied product as ordinary source files; preserve real experimental Git history in a verified bundle. Live execution repository is untouched.'});
 }
}
await writeFile(evidenceFile,JSON.stringify(records,null,2));
console.log(JSON.stringify(records.map(r=>({trial:r.trial,archived:r.archived}))));
