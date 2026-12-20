import assert from 'node:assert/strict';
import {readFile,writeFile} from 'node:fs/promises';
import {createServer} from 'node:http';
import {createHash} from 'node:crypto';
import {chromium} from 'playwright-core';
const base=new URL('./',import.meta.url);
const sources={};
const results={startedAt:new Date().toISOString(),modelCalls:0,fixtureOnly:true,assertionComparisons:{},operations:[]};
function facts(source,file){
 const calls=[];let from=0;
 for(;;){const start=source.indexOf('assert.',from);if(start<0)break;const open=source.indexOf('(',start);let depth=0,quote=null,escape=false,end=open;
  for(;end<source.length;end++){const c=source[end];if(quote){if(escape)escape=false;else if(c==='\\')escape=true;else if(c===quote)quote=null;}else if(c==='"'||c==="'"||c==='\u0060')quote=c;else if(c==='(')depth++;else if(c===')'&&--depth===0){end++;break;}}
  calls.push(source.slice(start,end).replace(/\s+/g,' ').trim());from=end;
 }
 return {calls:calls.sort(),checks:[...source.matchAll(/await check\('([^']+)'/g)].map(x=>x[1])};
}
for(const file of ['evaluate.mjs','evaluate-reuse.mjs']){const before=await readFile(new URL('before/'+file,base),'utf8'),after=await readFile(new URL('../../'+file,base),'utf8');const b=facts(before,file),a=facts(after,file);assert.deepEqual(a,b);results.assertionComparisons[file]={identical:true,assertionCallCount:a.calls.length,checkNames:a.checks};sources[file]=after;}
function extract(source){return source.slice(source.indexOf('    async function expectUI('),source.indexOf('    async function add(',source.indexOf('    async function expectUI(')));}
const helper=extract(sources['evaluate.mjs']);assert.equal(helper,extract(sources['evaluate-reuse.mjs']).split('    async function selectWeek')[0]);results.sharedHelperSha256=createHash('sha256').update(helper).digest('hex');
const html=`<!doctype html><meta charset="utf-8"><title>Bounded asynchronous mutation fixture</title><button id="add">Add</button><button id="edit">Edit</button><button id="duplicate">Duplicate</button><button id="remove">Delete</button><div id="cards"></div><div id="load"></div><script type="module">
let state=JSON.parse(localStorage.getItem('state')??'{"tasks":[],"week":"2026-W50"}');const render=()=>{document.querySelector('#cards').innerHTML=state.tasks.map(t=>'<article data-testid="task-card">'+t.title+'</article>').join('');document.querySelector('#load').textContent=state.tasks.reduce((s,t)=>s+t.hours,0);};render();
for(const id of ['add','edit','duplicate','remove'])document.querySelector('#'+id).onclick=async()=>{await navigator.locks.request('independent-wait-probe',async()=>{await new Promise(done=>setTimeout(done,80));if(id==='add')state.tasks.push({id:'one',title:'Created',hours:1});if(id==='edit'){state.tasks[0].title='Edited';state.tasks[0].hours=2;}if(id==='duplicate'){state.tasks.push({id:'two',title:'Copied',hours:2});state.week='2026-W51';}if(id==='remove')state.tasks.pop();localStorage.setItem('state',JSON.stringify(state));render();});};
</script>`;
await writeFile(new URL('fixture.html',base),html);
const server=createServer((req,res)=>{res.writeHead(200,{'content-type':'text/html'});res.end(html)});await new Promise(done=>server.listen(0,'127.0.0.1',done));
const browser=await chromium.launch({executablePath:'/Applications/Brave Browser.app/Contents/MacOS/Brave Browser',headless:true});
try{const page=await browser.newPage();await page.goto('http://127.0.0.1:'+server.address().port);const {expectUI,clickPersistent}=new Function('page',helper+'\nreturn {expectUI,clickPersistent};')(page);
for(const [action,count,title,load] of [['add',1,'Created','1'],['edit',1,'Edited','2'],['duplicate',2,'Copied','4'],['remove',1,'Edited','2']]){const begin=performance.now();await clickPersistent(page.locator('#'+action));await expectUI(async()=>{assert.equal(await page.getByTestId('task-card').count(),count);assert.ok((await page.locator('#cards').innerText()).includes(title));assert.equal(await page.locator('#load').innerText(),load)});results.operations.push({action,passed:true,elapsedMs:performance.now()-begin});}
const storage=await page.evaluate(()=>localStorage.getItem('state'));await page.reload();await expectUI(async()=>{assert.equal(await page.getByTestId('task-card').count(),1);assert.equal(await page.locator('#load').innerText(),'2');assert.equal(await page.evaluate(()=>localStorage.getItem('state')),storage)});results.reloadPersistence=true;
const at=performance.now();let failure;try{await expectUI(async()=>assert.equal(await page.getByTestId('task-card').count(),99));}catch(error){failure=error.message;}results.negativePostcondition={rejected:!!failure,elapsedMs:performance.now()-at,error:failure};assert.ok(results.negativePostcondition.rejected);assert.ok(results.negativePostcondition.elapsedMs>=4900&&results.negativePostcondition.elapsedMs<5500);
results.browserVersion=browser.version();results.syntheticLatency={kind:'deterministic fixture-only 80ms delay inside real navigator.locks callback',notFormalExperiment:true};results.completedAt=new Date().toISOString();await page.screenshot({path:new URL('fixture-after.png',base).pathname});await writeFile(new URL('validation.json',base),JSON.stringify(results,null,2)+'\n');console.log(JSON.stringify(results));
}finally{await browser.close();await new Promise(done=>server.close(done));}
