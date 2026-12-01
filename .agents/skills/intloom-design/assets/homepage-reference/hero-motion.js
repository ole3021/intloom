// Packet Loom: preserve the approved v10/v11 signal generation and timing.
// Brand geometry follows the user's supplied raster reference. Replace these
// polygons with the repository's original SVG contours during integration.
export const SHAPES = [
  [[0,121],[121,0],[203,0],[203,53],[89,168],[0,168]],
  [[171,100],[272,0],[354,0],[354,53],[240,168],[171,168]],
  [[321,100],[422,0],[504,0],[504,53],[390,168],[321,168]],
];
const W=1000;
const clamp=(v,a=0,b=1)=>Math.max(a,Math.min(b,v));
const mix=(a,b,f)=>a+(b-a)*f;
const mod=(a,b)=>((a%b)+b)%b;
const smooth=x=>{x=clamp(x);return x*x*(3-2*x)};
const hash=(a,b=0)=>{const n=Math.sin(a*127.1+b*311.7)*43758.5453123;return n-Math.floor(n)};
const reflect=(v,max)=>{if(max<=0)return 0;const q=mod(v,max*2);return q<=max?q:max*2-q};
function intersection(poly,y){const xs=[];for(let i=0;i<poly.length;i++){const a=poly[i],b=poly[(i+1)%poly.length];if((a[1]>y)!==(b[1]>y))xs.push(a[0]+(y-a[1])/(b[1]-a[1])*(b[0]-a[0]));}return xs.sort((a,b)=>a-b)}
export function mountHeroMotion({hero,canvas,state,onTick,onPauseChange,assembleButton,motionButton}){
 const ctx=canvas.getContext('2d');
 if(!ctx){canvas.hidden=true;assembleButton.disabled=true;motionButton.disabled=true;return()=>{}};
 let H=600,cssW=0,cssH=0,dpr=1,scale=1,background=[],fragments=[];
 let t=2.1,progress=0,hover=false,manual=false,followX=0,targetX=0,raf=0,last=0,wordClock=0,visible=true,disposed=false;
 const preference=matchMedia('(prefers-reduced-motion: reduce)');let reduced=preference.matches,paused=reduced;
 function layout(){
  const w=canvas.clientWidth,h=canvas.clientHeight;if(!w||!h)return false;const d=Math.min(devicePixelRatio||1,1.8);
  if(w===cssW&&h===cssH&&d===dpr)return true;cssW=w;cssH=h;dpr=d;scale=w/W;H=h/scale;canvas.width=Math.round(w*d);canvas.height=Math.round(h*d);
  background=[];fragments=[];
  const rows=Math.min(95,Math.max(32,Math.round(H/9.5))),pitch=H/rows;
  for(let r=0;r<rows;r++){
   const n=13+Math.floor(hash(r,17)*13),period=W/n,dir=r%7===0?-1:1;
   for(let j=0;j<n;j++){
    const q=hash(r,j),n2=hash(j,r+99),n3=hash(r+71,j+12),len=period*(.19+q*1.06),a=.1+q*.15+n3*.03;
    background.push({x:(j+hash(r,21))*period,y:r*pitch,w:len,h:pitch*(n3>.78?.72:n3>.43?.43:.22),speed:dir*(14+hash(r,7)*75)*(1+n2*.32),phase:q*Math.PI*2,color:n2>.91?`rgba(30,214,59,${a*.68})`:`rgba(140,140,140,${a})`});
   }
  }
  const bw=Math.min(W*.82,H*1.43),bh=bw/3,s=bw/504,ox=(W-bw)/2,oy=Math.max(8,Math.min(H*.70-bh/2,H-bh-85/scale));
  const stripeRows=29,lp=bh/stripeRows;
  for(let k=0;k<3;k++)for(let r=0;r<stripeRows;r++){
   const xs=intersection(SHAPES[k],(r+.5)*168/stripeRows);if(xs.length<2)continue;
   let x=ox+xs[0]*s,end=ox+xs[1]*s;
   while(x<end-.2){
    const i=fragments.length,q=hash(i,37);let span=Math.min(end-x,12+q*40);if(end-x-span<5)span=end-x;
    const width=Math.max(.5,span-Math.min(1.4,span*.12)),a=.22+hash(i,81)*.19;
    fragments.push({tx:x,ty:oy+r*lp,w:width,h:lp*.72,k,r,q,delay:hash(i,52)*.16,ax:hash(i+17,41),ay:hash(i+17,63),phase:hash(i,23)*Math.PI*2,frequency:.35+hash(i,77)*1.3,amp:60+hash(i,89)*160,color:k===0?`rgba(30,214,59,${a+.035})`:`rgba(224,224,224,${a})`});x+=span;
   }
  }
  return true;
 }
 function paint(){
  if(disposed||!layout())return;
  ctx.setTransform(dpr*scale,0,0,dpr*scale,0,0);ctx.clearRect(0,0,W,H);
  for(const b of background){const x=mod(b.x+t*b.speed+b.w,W+b.w*2)-b.w,y=b.y+Math.sin(t*.65+b.phase)*1.25;ctx.fillStyle=b.color;ctx.fillRect(x,y,b.w,b.h)}
  for(const p of fragments){
   const a=smooth((progress-p.delay)/(1-p.delay)),freeW=p.w*(.76+p.q*.57);
   const fx=reflect(p.ax*W+Math.sin(t*p.frequency*.72+p.phase)*p.amp+Math.sin(t*.39+p.phase*1.8)*45,W-freeW);
   const fy=reflect(p.ay*(H-15)+Math.cos(t*p.frequency*.55+p.phase)*24+Math.sin(t*.38+p.phase*2)*16,H-p.h);
   const microX=Math.sin(t*.72+p.r*.22+p.k*.33)*2.4+Math.sin(t*.38+p.r*.12)*1.1,microY=Math.sin(t*.63+p.r*.16)*.45;
   ctx.fillStyle=p.color;ctx.fillRect(mix(fx,p.tx+followX+microX,a),mix(fy,p.ty+microY,a),mix(freeW,p.w,a),p.h);
  }
 }
 function updateStatus(){const active=hover||manual;const label=active?(progress>=.999?'ASSEMBLED':'WEAVING'):(progress>.001?'DECONSTRUCTING':'AMBIENT');const next=`[ ${label} ]`;if(state.textContent!==next)state.textContent=next;hero.dataset.motionState=label;}
 function draw(now){
  if(disposed)return;const dt=last?Math.min(45,Math.max(0,now-last)):16;last=now;const active=hover||manual;
  if(!paused){t+=dt/1000;progress=clamp(progress+(active?dt/3100:-dt/2300));followX+=(targetX-followX)*Math.min(1,dt*.0045);wordClock+=dt;if(wordClock>=2900){wordClock=0;onTick?.()}}
  paint();updateStatus();if(!paused&&visible&&!document.hidden)raf=requestAnimationFrame(draw);
 }
 function restart(){cancelAnimationFrame(raf);last=0;draw(performance.now())}
 function syncPause(){motionButton.textContent=paused?'[ resume motion ]':'[ pause motion ]';motionButton.setAttribute('aria-pressed',String(paused));document.documentElement.classList.toggle('motion-paused',paused);onPauseChange?.(paused,reduced)}
 function enter(e){if(e.pointerType==='touch')return;hover=true;if(paused){if(reduced)progress=1;restart()}}
 function move(e){if(e.pointerType==='touch')return;hover=true;const b=hero.getBoundingClientRect();targetX=(clamp((e.clientX-b.left)/b.width)-.5)*62;if(paused&&reduced){progress=1;followX=0;restart()}}
 function leave(){hover=false;targetX=0;if(paused){if(reduced)progress=manual?1:0;restart()}}
 function toggleAssembly(){manual=!manual;assembleButton.textContent=manual?'[ release ]':'[ assemble ]';assembleButton.setAttribute('aria-pressed',String(manual));if(paused){progress=manual?1:0;followX=0;restart()}}
 function togglePause(){paused=!paused;syncPause();restart()}
 function visibilityChange(){if(document.hidden)cancelAnimationFrame(raf);else if(visible)restart()}
 function preferenceChange(){reduced=preference.matches;if(reduced)paused=true;syncPause();restart()}
 hero.addEventListener('pointerenter',enter);hero.addEventListener('pointermove',move);hero.addEventListener('pointerleave',leave);assembleButton.addEventListener('click',toggleAssembly);motionButton.addEventListener('click',togglePause);document.addEventListener('visibilitychange',visibilityChange);preference.addEventListener('change',preferenceChange);
 const ro=new ResizeObserver(paint);ro.observe(hero);
 const io=new IntersectionObserver(entries=>{visible=entries[0].isIntersecting;if(visible)restart();else cancelAnimationFrame(raf)});io.observe(hero);
 syncPause();restart();
 return()=>{disposed=true;cancelAnimationFrame(raf);ro.disconnect();io.disconnect();hero.removeEventListener('pointerenter',enter);hero.removeEventListener('pointermove',move);hero.removeEventListener('pointerleave',leave);assembleButton.removeEventListener('click',toggleAssembly);motionButton.removeEventListener('click',togglePause);document.removeEventListener('visibilitychange',visibilityChange);preference.removeEventListener('change',preferenceChange)};
}
