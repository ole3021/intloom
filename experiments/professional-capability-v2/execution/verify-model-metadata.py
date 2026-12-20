import json
from pathlib import Path
base=Path(__file__).resolve().parents[1]
session_roots=[Path.home()/'.codex/sessions/2026/12/10',Path.home()/'.codex/sessions/2026/12/11']
paths=[p for r in session_roots if r.exists() for p in r.rglob('*.jsonl')]
records=[]
for meta in base.rglob('*.meta.json'):
 if 'node_modules' in meta.parts:continue
 try:d=json.loads(meta.read_text())
 except Exception:continue
 thread=d.get('thread_id')
 if not thread:continue
 found=next((p for p in paths if thread in p.name),None)
 contexts=[]
 if found:
  for line in found.open():
   try:r=json.loads(line)
   except Exception:continue
   if r.get('type')=='turn_context':
    c=r.get('payload',{});contexts.append({k:c.get(k) for k in ['model','effort','reasoning_effort'] if k in c})
 records.append({'log':str(meta.relative_to(base)),'thread_id':thread,'requested_model':d.get('model_requested'),'requested_effort':d.get('reasoning_effort'),'observed_turn_contexts':contexts,'provider_snapshot_version':None})
(base/'audit/model-verification.json').write_text(json.dumps({'records':records},indent=2))
print(json.dumps({'sessions':len(records),'verified_context':sum(bool(r['observed_turn_contexts']) for r in records),'models':sorted({c.get('model','unknown') for r in records for c in r['observed_turn_contexts']})}))
