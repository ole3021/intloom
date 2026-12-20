import { readFile, writeFile, mkdir, readdir, cp, lstat, mkdtemp } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';

const here = path.dirname(fileURLToPath(import.meta.url));
const previousRoot = path.resolve(here, '../package-revision');
const base = path.resolve(here, '../../../..');
const distribution = path.join(base, 'distribution');
const previous = JSON.parse(await readFile(path.join(previousRoot, 'inventory.json'), 'utf8'));
const frozen = JSON.parse(await readFile(path.join(distribution, 'inventory.json'), 'utf8'));
const selectedBrowser = '/Applications/Opera.app/Contents/MacOS/Opera';
const hash = value => createHash('sha256').update(value).digest('hex');
const json = (file, value) => writeFile(file, JSON.stringify(value, null, 2));
await mkdir(path.join(here, 'archives'), { recursive: true });
await mkdir(path.join(here, 'build-logs'), { recursive: true });
function command(bin, args, cwd, allowed = [0]) { const began = Date.now(), result = spawnSync(bin, args, { cwd, encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 }); if (result.error) throw result.error; if (!allowed.includes(result.status)) throw new Error(result.stderr || `${bin} exit ${result.status}`); return { ...result, durationMs: Date.now() - began }; }
async function files(root, relative = '') { const result = []; for (const name of await readdir(path.join(root, relative))) { const file = path.join(relative, name), absolute = path.join(root, file), stat = await lstat(absolute); if (stat.isSymbolicLink()) throw new Error('Package symlink: ' + absolute); if (stat.isDirectory()) result.push(...await files(root, file)); else { const bytes = await readFile(absolute); result.push({ file, bytes: bytes.length, sha256: hash(bytes) }); } } return result.sort((a, b) => a.file.localeCompare(b.file)); }
const inventory = { createdAt: new Date().toISOString(), version: '1.0.2', previousVersion: '1.0.1', modelRuns: 0, packages: [], selectedBrowser, browserEvidence: path.join(base, 'diagnostics/browser-create/opera-fallback/results.json'), capturePolicy: 'Capture bytes match finalized 1.0.1; all revised C runs must explicitly pass selectedBrowser as input.browserPath and external V2_BROWSER_PATH.', framework: frozen.framework };
for (const old of previous.packages) {
  const oldArchive = path.join(previousRoot, old.file);
  if (hash(await readFile(oldArchive)) !== old.sha256) throw new Error('Previous archive changed');
  const pristine = path.join(here, 'pristine', old.group), source = path.join(here, 'source', old.group);
  await mkdir(pristine, { recursive: true }); command('tar', ['-xzf', oldArchive, '-C', pristine, '--strip-components=1'], here);
  await cp(pristine, source, { recursive: true, errorOnExist: true, force: false });
  const harness = old.group === 'loom' ? 'resources/harness' : 'harness';
  const main = path.join(source, harness, 'main.mjs'), original = await readFile(main, 'utf8');
  if (original.split('installed Brave browser').length !== 2) throw new Error('Environment instruction anchor mismatch');
  await writeFile(main, original.replace('installed Brave browser', 'parent-selected browser'));
  const packagePath = path.join(source, 'package.json'), manifest = JSON.parse(await readFile(packagePath, 'utf8')); manifest.version = '1.0.2'; await json(packagePath, manifest);
  if (old.group === 'loom') { const f = path.join(source, 'loom.json'), d = JSON.parse(await readFile(f, 'utf8')); d.package.version = '1.0.2'; await json(f, d); }
  const before = await files(pristine), after = await files(source), changed = after.filter(f => before.find(b => b.file === f.file)?.sha256 !== f.sha256);
  const expected = [`${harness}/main.mjs`, 'package.json', ...(old.group === 'loom' ? ['loom.json'] : [])].sort();
  if (JSON.stringify(changed.map(f => f.file).sort()) !== JSON.stringify(expected)) throw new Error('Unexpected changes from finalized 1.0.1');
  let diff = ''; for (const f of changed) diff += command('diff', ['-u', path.join(pristine, f.file), path.join(source, f.file)], here, [1]).stdout;
  await writeFile(path.join(here, 'build-logs', old.group + '.diff'), diff);
  command(process.execPath, ['--check', main], here);
  const pack = command('npm', ['pack', '--ignore-scripts', '--json', '--pack-destination', path.join(here, 'archives')], source);
  await writeFile(path.join(here, 'build-logs', old.group + '-pack.json'), pack.stdout); await writeFile(path.join(here, 'build-logs', old.group + '-pack.stderr'), pack.stderr);
  const metadata = JSON.parse(pack.stdout)[0], data = await readFile(path.join(here, 'archives', metadata.filename));
  inventory.packages.push({ group: old.group, caseId: 'C', name: manifest.name, version: manifest.version, file: 'archives/' + metadata.filename, bytes: data.length, sha256: hash(data), previousArchive: oldArchive, previousSha256: old.sha256, changedFiles: changed, unchangedFiles: after.filter(f => !changed.some(c => c.file === f.file)), sharedResources: after.filter(f => f.file.startsWith(harness + '/')), fileInventory: metadata.files, source, pristine });
}
const resourceSignature = p => JSON.stringify(p.sharedResources.map(f => ({ ...f, file: path.basename(f.file) })));
if (!inventory.packages.every(p => resourceSignature(p) === resourceSignature(inventory.packages[0]))) throw new Error('Group resource mismatch');
await json(path.join(here, 'inventory.json'), inventory);
const consumer = await mkdtemp('/tmp/intloom-v2-c-host-browser-1.0.2-'), dependencies = Object.fromEntries(inventory.packages.map(p => [p.name, 'file:' + path.join(here, p.file)])), overrides = {};
for (const f of frozen.framework) { const archive = path.join(distribution, f.file); if (hash(await readFile(archive)) !== f.sha256) throw new Error('Framework archive changed'); const file = 'file:' + archive; if (f.name === '@intloom/cli') dependencies[f.name] = file; else overrides[f.name] = file; }
await json(path.join(consumer, 'package.json'), { name: 'professional-v2-c-opera-consumer', private: true, type: 'module', dependencies, overrides });
const install = command('npm', ['install', '--ignore-scripts', '--no-audit', '--no-fund'], consumer);
await writeFile(path.join(here, 'build-logs/consumer-install.stdout'), install.stdout); await writeFile(path.join(here, 'build-logs/consumer-install.stderr'), install.stderr);
inventory.consumer = { directory: consumer, installationDurationMs: install.durationMs, installedAt: new Date().toISOString(), modelRuns: 0 };
inventory.installedVerification = [];
for (const p of inventory.packages) { const installed = path.join(consumer, 'node_modules', ...p.name.split('/')); if ((await lstat(installed)).isSymbolicLink()) throw new Error('Installed package symlink'); for (const f of [...p.changedFiles, ...p.unchangedFiles]) if (hash(await readFile(path.join(installed, f.file))) !== f.sha256) throw new Error('Installed mismatch'); inventory.installedVerification.push({ group: p.group, package: installed, filesMatched: p.changedFiles.length + p.unchangedFiles.length, entry: path.join(installed, p.group === 'original' ? 'bin/run.mjs' : p.group === 'skill' ? 'scripts/run.mjs' : 'src/main.js'), harness: path.join(installed, p.group === 'loom' ? 'resources/harness' : 'harness') }); }
await json(path.join(here, 'inventory.json'), inventory);
console.log(JSON.stringify({ consumer, selectedBrowser, packages: inventory.packages.map(({ group, file, bytes, sha256 }) => ({ group, file, bytes, sha256 })) }, null, 2));
