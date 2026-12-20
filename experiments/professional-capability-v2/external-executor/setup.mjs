import { mkdtemp, mkdir, readFile, writeFile, cp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
const evidence = fileURLToPath(new URL('.', import.meta.url)), base = path.resolve(evidence, '..');
const inventory = JSON.parse(await readFile(path.join(base, 'distribution/inventory.json'), 'utf8'));
const ability = inventory.packages.find(p => p.caseId === 'A' && p.group === 'loom'), sdk = inventory.framework.find(p => p.name === '@intloom/loom-sdk');
const consumer = await mkdtemp(path.join(tmpdir(), 'intloom-v2-external-executor-'));
await mkdir(path.join(consumer, 'archives')); await mkdir(path.join(consumer, 'public-docs'));
for (const p of [ability, sdk]) {
  const from = path.join(base, 'distribution', p.file), to = path.join(consumer, 'archives', path.basename(p.file)); await cp(from, to);
  if (createHash('sha256').update(await readFile(to)).digest('hex') !== p.sha256) throw Error('Copied archive differs');
}
for (const doc of ['runtime.md', 'status.md']) await cp(path.resolve(base, '../../docs/loom-authoring/references', doc), path.join(consumer, 'public-docs', doc));
await writeFile(path.join(consumer, 'package.json'), JSON.stringify({ name: 'v2-limited-external-executor', version: '1.0.0', private: true, type: 'module', dependencies: { [ability.name]: `file:archives/${path.basename(ability.file)}`, '@intloom/loom-sdk': `file:archives/${path.basename(sdk.file)}` }, overrides: { '@intloom/loom-sdk': `file:archives/${path.basename(sdk.file)}` } }, null, 2));
await writeFile(path.join(evidence, 'location.json'), JSON.stringify({ consumer, case: 'A', ability: { name: ability.name, version: ability.version, sha256: ability.sha256 }, sdk: { version: sdk.version, sha256: sdk.sha256 }, copiedPublicDocuments: ['runtime.md', 'status.md'] }, null, 2));
const start = Date.now(); const stdout = execFileSync('npm', ['install', '--ignore-scripts', '--no-audit', '--no-fund', '--prefer-offline'], { cwd: consumer, encoding: 'utf8' });
await writeFile(path.join(evidence, 'installation.json'), JSON.stringify({ command: 'npm install --ignore-scripts --no-audit --no-fund --prefer-offline', consumer, durationMs: Date.now() - start, exitCode: 0, stdout, kernelDependencyRequested: false, modelCalls: 0 }, null, 2));
console.log(JSON.stringify({ consumer, stdout }));
