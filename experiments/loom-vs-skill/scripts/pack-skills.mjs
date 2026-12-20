import {cp,mkdir,mkdtemp,readFile,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';
import {parse} from 'yaml';
import {createHash} from 'node:crypto';
const root=fileURLToPath(new URL('../',import.meta.url));await mkdir(root+'results/skills',{recursive:true});const rows=[];
for(const [path,suffix] of [['cases/parallel-agents/skill',''],['cases/long-running-agents/skill',''],['cases/planner-generator-evaluator/skill',''],['cases/planner-generator-evaluator/revision-v2/skill','-v2'],['executor-skill','']]){
 const source=await readFile(root+path+'/SKILL.md','utf8');const metadata=parse(source.split('---')[1]);const dir=await mkdtemp(join(tmpdir(),'skill-pack-'));
 try{await cp(root+path,dir+'/'+metadata.name,{recursive:true,filter:p=>!p.includes('/node_modules/')&&!p.endsWith('/node_modules')});const archive='results/skills/'+metadata.name+suffix+'.tgz';const r=spawnSync('tar',['-czf',root+archive,'-C',dir,metadata.name]);if(r.status)throw Error('archive failed');rows.push({source:path,name:metadata.name,archive,sha256:createHash('sha256').update(await readFile(root+archive)).digest('hex'),folderMatchesMetadata:true});}
 finally{await rm(dir,{recursive:true,force:true});}
}
await writeFile(root+'results/skills/manifest.json',JSON.stringify(rows,null,2)+'\n');console.log(rows.map(x=>x.archive));
