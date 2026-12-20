import { mkdir, readFile, writeFile, readdir, cp, mkdtemp, lstat } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';

const here = path.dirname(fileURLToPath(import.meta.url));
const base = path.resolve(here, '../../../..');
const distribution = path.join(base, 'distribution');
const baseline = JSON.parse(await readFile(path.join(distribution, 'inventory.json'), 'utf8'));
const groups = ['original', 'skill', 'loom'];
const version = '1.0.1';
const hash = data => createHash('sha256').update(data).digest('hex');
const json = (file, data) => writeFile(file, JSON.stringify(data, null, 2));
await mkdir(path.join(here, 'archives'), { recursive: true });
await mkdir(path.join(here, 'build-logs'), { recursive: true });

function command(binary, args, cwd, label, allowed = [0]) {
  const start = Date.now();
  const result = spawnSync(binary, args, { cwd, encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 });
  if (result.error) throw result.error;
  if (!allowed.includes(result.status)) throw new Error(`${label}: ${binary} exited ${result.status}: ${result.stderr}`);
  return { ...result, durationMs: Date.now() - start };
}

async function files(root, relative = '') {
  const items = [];
  for (const name of await readdir(path.join(root, relative))) {
    const rel = path.join(relative, name), file = path.join(root, rel), stat = await lstat(file);
    if (stat.isSymbolicLink()) throw new Error('Unexpected package symlink: ' + file);
    if (stat.isDirectory()) items.push(...await files(root, rel));
    else { const data = await readFile(file); items.push({ file: rel, bytes: data.length, sha256: hash(data) }); }
  }
  return items.sort((a, b) => a.file.localeCompare(b.file));
}

const appendix = '\n\nCase C execution environment (identical host support for every role): The parent Node.js harness manages browser capture using the installed Brave browser. After generation and each correction, the Evaluator receives those screenshots and observations. This nested workspace-write session has no supported interactive browser launcher. Use Node.js for local software tests. Do not launch Python ctypes, JXA, WebKit bridges or additional browser processes from this nested session, retry browser startup crashes, or change sandbox, approval or browser security settings. State missing interaction evidence as a limitation; do not claim unexecuted tests passed or infer a product defect solely from unavailable tooling. Preserve the task, role handoffs and acceptance requirements.';
await writeFile(path.join(here, 'environment-appendix.txt'), appendix.trim() + '\n');

const mimeBefore = "({'.html':'text/html','.css':'text/css','.js':'text/javascript','.mjs':'text/javascript','.json':'application/json'})[path.extname(file)]";
const mimeAfter = "({'.html':'text/html','.css':'text/css','.js':'text/javascript','.mjs':'text/javascript','.json':'application/json','.svg':'image/svg+xml','.png':'image/png','.jpg':'image/jpeg','.jpeg':'image/jpeg','.webp':'image/webp','.gif':'image/gif','.avif':'image/avif','.ico':'image/x-icon','.woff':'font/woff','.woff2':'font/woff2','.ttf':'font/ttf','.otf':'font/otf'})[path.extname(file).toLowerCase()]";
const afterSave = "      await page.getByTestId('save-task').click();";
const storageBefore = "      const beforeSave=await page.evaluate(()=>JSON.stringify(Object.keys(localStorage).sort().map(key=>[key,localStorage.getItem(key)])));\n";
const saveWait = "\n      await page.waitForFunction(before=>{const stored=JSON.stringify(Object.keys(localStorage).sort().map(key=>[key,localStorage.getItem(key)])),cards=document.querySelectorAll('[data-testid=\"task-card\"]'),capacity=document.querySelector('[data-testid=\"capacity-Alex\"]');return stored!==before&&cards.length===1&&cards[0].textContent.includes('Release readiness')&&capacity?.getAttribute('data-load')==='30'&&capacity?.getAttribute('data-overloaded')==='true';},beforeSave,{timeout:5000});";
const afterReload = "      await page.reload({waitUntil:'networkidle'});";
const reloadWait = "\n      await page.waitForFunction(()=>{const cards=document.querySelectorAll('[data-testid=\"task-card\"]'),capacity=document.querySelector('[data-testid=\"capacity-Alex\"]');return cards.length===1&&cards[0].textContent.includes('Release readiness')&&capacity?.getAttribute('data-load')==='30'&&capacity?.getAttribute('data-overloaded')==='true';},null,{timeout:5000});";
function replaceOnce(text, from, to) { if (text.split(from).length !== 2) throw new Error('Patch anchor was not unique'); return text.replace(from, to); }

const inventory = { createdAt: new Date().toISOString(), version, intervention: 'Uniform case C host-browser support; original archives remain frozen.', modelRuns: 0, packages: [], framework: baseline.framework, agentSandbox: 'unchanged workspace-write / approval_policy=never', environmentAppendixSha256: hash(appendix), consumer: null };
for (const group of groups) {
  const old = baseline.packages.find(p => p.caseId === 'C' && p.group === group);
  const archive = path.join(distribution, old.file);
  if (hash(await readFile(archive)) !== old.sha256) throw new Error('Frozen baseline archive changed: ' + group);
  const pristine = path.join(here, 'pristine', group), source = path.join(here, 'source', group);
  await mkdir(pristine, { recursive: true });
  command('tar', ['-xzf', archive, '-C', pristine, '--strip-components=1'], here, group + '-extract');
  await cp(pristine, source, { recursive: true, errorOnExist: true, force: false });
  const harness = group === 'loom' ? 'resources/harness' : 'harness';
  const mainFile = path.join(source, harness, 'main.mjs');
  const mainBefore = await readFile(mainFile, 'utf8');
  const anchor = '  const name=await nextName(input.logs,role);';
  await writeFile(mainFile, replaceOnce(mainBefore, anchor, `  if(input.caseId==='C')prompt+=${JSON.stringify(appendix)};\n${anchor}`));
  const visualFile = path.join(source, harness, 'visual.mjs');
  let visual = await readFile(visualFile, 'utf8');
  visual = replaceOnce(visual, mimeBefore, mimeAfter);
  visual = replaceOnce(visual, afterSave, storageBefore + afterSave + saveWait);
  visual = replaceOnce(visual, afterReload, afterReload + reloadWait);
  await writeFile(visualFile, visual);
  const manifestFile = path.join(source, 'package.json'), manifest = JSON.parse(await readFile(manifestFile, 'utf8'));
  manifest.version = version; await json(manifestFile, manifest);
  if (group === 'loom') { const file = path.join(source, 'loom.json'), loom = JSON.parse(await readFile(file, 'utf8')); loom.package.version = version; await json(file, loom); }
  const beforeFiles = await files(pristine), afterFiles = await files(source);
  const changed = afterFiles.filter(f => beforeFiles.find(b => b.file === f.file)?.sha256 !== f.sha256);
  const allowed = ['package.json', `${harness}/main.mjs`, `${harness}/visual.mjs`, ...(group === 'loom' ? ['loom.json'] : [])].sort();
  if (JSON.stringify(changed.map(f => f.file).sort()) !== JSON.stringify(allowed)) throw new Error('Unexpected file changes');
  let diff = '';
  for (const item of changed) diff += command('diff', ['-u', path.join(pristine, item.file), path.join(source, item.file)], here, group + '-diff', [1]).stdout;
  await writeFile(path.join(here, 'build-logs', group + '.diff'), diff);
  for (const file of [mainFile, visualFile]) command(process.execPath, ['--check', file], here, group + '-syntax');
  const packed = command('npm', ['pack', '--ignore-scripts', '--json', '--pack-destination', path.join(here, 'archives')], source, group + '-pack');
  await writeFile(path.join(here, 'build-logs', group + '-pack.json'), packed.stdout);
  await writeFile(path.join(here, 'build-logs', group + '-pack.stderr'), packed.stderr);
  const pack = JSON.parse(packed.stdout)[0], data = await readFile(path.join(here, 'archives', pack.filename));
  inventory.packages.push({ caseId: 'C', group, name: manifest.name, version, file: 'archives/' + pack.filename, bytes: data.length, sha256: hash(data), packDurationMs: packed.durationMs, baselineArchive: old.file, baselineSha256: old.sha256, changedFiles: changed, unchangedFiles: afterFiles.filter(f => !changed.some(c => c.file === f.file)), fileInventory: pack.files, sharedResources: afterFiles.filter(f => f.file.startsWith(harness + '/')), source, pristine });
}
const signature = p => JSON.stringify(p.sharedResources.map(f => ({ ...f, file: path.basename(f.file) })));
if (!inventory.packages.every(p => signature(p) === signature(inventory.packages[0]))) throw new Error('Shared resources differ across groups');
for (const fw of baseline.framework) if (hash(await readFile(path.join(distribution, fw.file))) !== fw.sha256) throw new Error('Framework archive changed');
await json(path.join(here, 'inventory.json'), inventory);

const consumer = await mkdtemp('/tmp/intloom-v2-c-host-browser-1.0.1-');
const dependencies = Object.fromEntries(inventory.packages.map(p => [p.name, 'file:' + path.join(here, p.file)]));
const overrides = {};
for (const fw of baseline.framework) { const file = 'file:' + path.join(distribution, fw.file); if (fw.name === '@intloom/cli') dependencies[fw.name] = file; else overrides[fw.name] = file; }
await json(path.join(consumer, 'package.json'), { name: 'professional-v2-c-host-browser-amendment', private: true, type: 'module', dependencies, overrides });
const install = command('npm', ['install', '--ignore-scripts', '--no-audit', '--no-fund'], consumer, 'consumer-install');
await writeFile(path.join(here, 'build-logs', 'consumer-install.stdout'), install.stdout);
await writeFile(path.join(here, 'build-logs', 'consumer-install.stderr'), install.stderr);
inventory.consumer = { directory: consumer, installationDurationMs: install.durationMs, installedAt: new Date().toISOString(), modelRuns: 0 };
const verified = [];
for (const p of inventory.packages) {
  const installed = path.join(consumer, 'node_modules', ...p.name.split('/'));
  if ((await lstat(installed)).isSymbolicLink()) throw new Error('Installed package is a symlink');
  for (const f of [...p.changedFiles, ...p.unchangedFiles]) if (hash(await readFile(path.join(installed, f.file))) !== f.sha256) throw new Error('Installed file differs: ' + f.file);
  verified.push({ group: p.group, package: installed, filesMatched: p.changedFiles.length + p.unchangedFiles.length, entry: path.join(installed, p.group === 'original' ? 'bin/run.mjs' : p.group === 'skill' ? 'scripts/run.mjs' : 'src/main.js'), harness: path.join(installed, p.group === 'loom' ? 'resources/harness' : 'harness') });
}
inventory.installedVerification = verified;
await json(path.join(here, 'inventory.json'), inventory);
console.log(JSON.stringify({ consumer, packages: inventory.packages.map(({ group, file, sha256, bytes }) => ({ group, file, sha256, bytes })), installed: verified }, null, 2));
