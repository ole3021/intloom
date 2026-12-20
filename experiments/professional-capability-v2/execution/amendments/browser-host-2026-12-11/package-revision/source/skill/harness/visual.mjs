import { createServer } from 'node:http';
import { readFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { chromium } from 'playwright-core';

export async function capture(workspace, output, browserPath='/Applications/Brave Browser.app/Contents/MacOS/Brave Browser') {
  await mkdir(output,{recursive:true});
  const server=createServer(async(req,res)=>{
    const file=path.resolve(workspace,'.'+decodeURIComponent((req.url??'/').split('?')[0]==='/'?'/index.html':req.url.split('?')[0]));
    if(file!==workspace&&!file.startsWith(workspace+path.sep)){res.writeHead(403).end();return;}
    try{const data=await readFile(file);res.setHeader('Content-Type',({'.html':'text/html','.css':'text/css','.js':'text/javascript','.mjs':'text/javascript','.json':'application/json','.svg':'image/svg+xml','.png':'image/png','.jpg':'image/jpeg','.jpeg':'image/jpeg','.webp':'image/webp','.gif':'image/gif','.avif':'image/avif','.ico':'image/x-icon','.woff':'font/woff','.woff2':'font/woff2','.ttf':'font/ttf','.otf':'font/otf'})[path.extname(file).toLowerCase()]??'application/octet-stream');res.end(data);}catch{res.writeHead(404).end();}
  });
  await new Promise(r=>server.listen(0,'127.0.0.1',r));
  let browser;const observations=[],screenshots=[];
  try{
    browser=await chromium.launch({executablePath:browserPath,headless:true});
    const page=await browser.newPage({viewport:{width:1440,height:960}});
    page.on('pageerror',e=>observations.push({type:'pageerror',message:e.message}));
    await page.goto(`http://127.0.0.1:${server.address().port}`,{waitUntil:'networkidle'});
    const initial=path.join(output,'initial.png');await page.screenshot({path:initial,fullPage:true});screenshots.push(initial);
    try{
      await page.getByTestId('title-input').fill('Release readiness');
      await page.getByTestId('assignee-input').selectOption('Alex');
      await page.getByTestId('week-input').fill('2026-W50');
      await page.getByTestId('estimate-input').fill('30');
      await page.getByTestId('status-input').selectOption('active');
      const beforeSave=await page.evaluate(()=>JSON.stringify(Object.keys(localStorage).sort().map(key=>[key,localStorage.getItem(key)])));
      await page.getByTestId('save-task').click();
      await page.waitForFunction(before=>{const stored=JSON.stringify(Object.keys(localStorage).sort().map(key=>[key,localStorage.getItem(key)])),cards=document.querySelectorAll('[data-testid="task-card"]'),capacity=document.querySelector('[data-testid="capacity-Alex"]');return stored!==before&&cards.length===1&&cards[0].textContent.includes('Release readiness')&&capacity?.getAttribute('data-load')==='30'&&capacity?.getAttribute('data-overloaded')==='true';},beforeSave,{timeout:5000});
      observations.push({type:'create_task',visible_tasks:await page.getByTestId('task-card').count(),alex_load:await page.getByTestId('capacity-Alex').getAttribute('data-load'),alex_overloaded:await page.getByTestId('capacity-Alex').getAttribute('data-overloaded')});
      await page.reload({waitUntil:'networkidle'});
      await page.waitForFunction(()=>{const cards=document.querySelectorAll('[data-testid="task-card"]'),capacity=document.querySelector('[data-testid="capacity-Alex"]');return cards.length===1&&cards[0].textContent.includes('Release readiness')&&capacity?.getAttribute('data-load')==='30'&&capacity?.getAttribute('data-overloaded')==='true';},null,{timeout:5000});
      observations.push({type:'reload',visible_tasks:await page.getByTestId('task-card').count()});
    }catch(error){observations.push({type:'interaction_error',message:error.message});}
    const desktop=path.join(output,'desktop.png');await page.screenshot({path:desktop,fullPage:true});screenshots.push(desktop);
    await page.setViewportSize({width:390,height:844});
    const mobile=path.join(output,'mobile.png');await page.screenshot({path:mobile,fullPage:true});screenshots.push(mobile);
    observations.push({type:'mobile',horizontal_overflow:await page.evaluate(()=>document.documentElement.scrollWidth>window.innerWidth)});
    return {available:true,screenshots,observations};
  }finally{await browser?.close();await new Promise(r=>server.close(r));}
}
