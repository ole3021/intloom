import assert from 'node:assert/strict';
const m=await import('./ledger.mjs');
const rows=m.parseCsv('date,category,amount\n2026-12-01, food ,12.34\n2026-12-02,food,-2.10\n2026-12-03,books,0.29\n');
assert.deepEqual(rows,[{date:'2026-12-01',category:'food',cents:1234},{date:'2026-12-02',category:'food',cents:-210},{date:'2026-12-03',category:'books',cents:29}]);
assert.throws(()=>m.parseCsv('wrong'));
assert.throws(()=>m.parseCsv('date,category,amount\n2026-12-01,x,1.001'));
assert.throws(()=>m.parseCsv('date,category,amount\n2026-12-01,,1.00'));
if(3>=2){assert.deepEqual(m.summarize(rows),{totalCents:1053,byCategory:{food:1024,books:29}});assert.deepEqual(m.summarize([]),{totalCents:0,byCategory:{}});}
if(3>=3){const md=m.renderReport(m.summarize(rows));for(const s of ['1053','food','1024','books','29'])assert.ok(md.includes(s));}
console.log('accepted stage 3');