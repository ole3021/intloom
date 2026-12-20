import json,time
from pathlib import Path
base=Path(__file__).resolve().parents[1]
seen=set()
while True:
 for name in ['formal-suite','reuse-suite']:
  p=base/'logs'/(name+'.jsonl')
  for line in p.read_text().splitlines() if p.exists() else []:
   try:r=json.loads(line)
   except Exception:continue
   key=(name,r.get('id'),r.get('event'))
   if key in seen:continue
   seen.add(key)
   if r.get('event')=='trial_end':print(json.dumps(r,ensure_ascii=False),flush=True)
 formal=len(list((base/'results').glob('formal-*/trial.json')))
 reuse=len(list((base/'results').glob('reuse-*/trial.json')))
 try:blind=json.loads((base/'evaluation/blind/summary.json').read_text()).get('terminal',0)
 except Exception:blind=0
 status=(formal,reuse,blind)
 if status!=globals().get('previous'):
  print(json.dumps({'event':'completion_counts','formal':formal,'formal_target':27,'reuse':reuse,'reuse_target':9,'blind':blind,'blind_target':27}),flush=True);previous=status
 if formal>=27 and reuse>=9 and blind>=27:break
 time.sleep(5)
