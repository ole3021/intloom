import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cp, mkdir, readFile, writeFile, symlink, lstat, realpath } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('.', import.meta.url)), evolution = path.resolve(root, '..'), experiment = path.resolve(root, '../..');
const groups = ['original', 'skill', 'loom'], commands = [], packages = [], consumer = path.join(root, 'consumer');
const hash = value => createHash('sha256').update(value).digest('hex');
const run = async (name, executable, args, cwd = root) => {
  const start = Date.now(), out = spawnSync(executable, args, { cwd, encoding: 'utf8' });
  const record = { name, executable, args, cwd, durationMs: Date.now() - start, exitCode: out.status, stdout: out.stdout, stderr: out.stderr };
  await writeFile(path.join(root, 'logs', name + '.json'), JSON.stringify(record, null, 2)); commands.push(record);
  assert.equal(out.status, 0, `${name}: ${out.stderr}`); return out.stdout;
};
for (const d of ['sources', 'archives', 'logs', 'consumer/archives']) await mkdir(path.join(root, d), { recursive: true });
const addedCode = `  const acceptance = await shell(process.execPath, [path.join(own, 'evolution-acceptance.mjs'), '--workspace', cwd, '--output', path.join(input.logs, 'evolution-acceptance.json')], cwd, input.logs, true);
  await invoke(input, 'final-reviewer', \`\${task}\\n\\nYou are an independent Final Reviewer after integration. Do not edit product code or acceptance scripts. Inspect the actual public parser, engine and CLI, English README examples and explicit null handling, plus regression tests. You may run read-only tests. The package ran the generated regression suite with Bun and independently exercised the unchanged public API and CLI under Node. Bun test receipt: \${JSON.stringify(checks)}. Node consumer acceptance receipt: \${acceptance.stdout}. Write only .v2/final-review.json with {"accepted":boolean,"defects":[strings],"evidence":[strings]}. Accept only if all public requirements are met, the Bun suite passed and every Node consumer acceptance check passed. Cite direct source/test evidence, and reject unresolved defects instead of repairing them. This review is an internal professional gate, not the external blinded evaluation.\`);
  const review = JSON.parse(await readFile(path.join(cwd, '.v2/final-review.json'), 'utf8'));
  if (!review || typeof review.accepted !== 'boolean' || !Array.isArray(review.defects) || !review.defects.every(x => typeof x === 'string') || !Array.isArray(review.evidence) || !review.evidence.every(x => typeof x === 'string') || (review.accepted && review.defects.length)) throw new Error('Final Reviewer handoff is invalid');
  await json(path.join(input.logs, 'final-review.json'), review);
  if (!checks.passed || acceptance.code !== 0 || !review.accepted) throw new Error('Version 1.1.0 professional delivery gate failed; inspect Bun, Node acceptance and final-review receipts');
  await commit(cwd, 'Approve delivery after independent final review', input.logs);
`;
for (const group of groups) {
  const baseline = path.join(evolution, 'sources', group), source = path.join(root, 'sources', group);
  await cp(baseline, source, { recursive: true, filter: file => !path.relative(baseline, file).split(path.sep).some(x => ['node_modules', 'dist'].includes(x) || x.startsWith('.intloom-prepare-')) });
  const pkg = JSON.parse(await readFile(path.join(source, 'package.json'), 'utf8')); assert.equal(pkg.version, '1.0.1'); pkg.version = '1.1.0';
  await writeFile(path.join(source, 'package.json'), JSON.stringify(pkg, null, 2) + '\n');
  const harness = group === 'loom' ? 'resources/harness' : 'harness', file = path.join(source, harness, 'main.mjs');
  let main = await readFile(file, 'utf8');
  const beforeReturn = "  return {case_id:'A',workspace:cwd,parallel_agents:2,actual_conflict:merge.code!==0,internal_acceptance:checks};";
  assert.equal(main.split(beforeReturn).length, 2); main = main.replace(beforeReturn, addedCode + beforeReturn);
  const command = "await shell('node',['--test',...names],cwd,input.logs,true)"; assert.equal(main.split(command).length, 2);
  main = main.replace(command, "await shell('bun',['test',...names],cwd,input.logs,true)");
  const promptNeedle = 'Include explicit minimal public API examples and document null handling.';
  assert.equal(main.split(promptNeedle).length, 2);
  main = main.replace(promptNeedle, promptNeedle + ' Keep all production APIs and CLI compatible with Node.js 26. The package now uses Bun to run generated regression tests, followed by a separate Node compatibility/query check and independent final Reviewer; use node:test and node:assert/strict tests that run under both tools.');
  await writeFile(file, main); await cp(path.join(root, 'acceptance-template.mjs'), path.join(source, harness, 'evolution-acceptance.mjs'));
  const readme = await readFile(path.join(source, 'README.md'), 'utf8');
  await writeFile(path.join(source, 'README.md'), readme.replace('This is version 1.0.1', 'This is version 1.1.0') + '\n## Version 1.1.0\n\nThis isolated evolution package adds an independent final Reviewer after integration. Delivery requires passing the generated regression suite with Bun, explicit Node consumer-query checks, and the Reviewer gate. Install Bun 1.4.4 or a compatible version on PATH in addition to Node, Git and Codex. The public input fields, output schema and query-engine contract remain unchanged. Node remains the production runtime; Bun replaces only the package\'s internal regression-test command. Review failures are reported and are not silently repaired.\n');
  const changed = [];
  for (const f of ['package.json', `${harness}/main.mjs`, 'README.md']) {
    const d = spawnSync('git', ['diff', '--no-index', '--numstat', '--', path.join(baseline, f), path.join(source, f)], { encoding: 'utf8' });
    assert.ok([0, 1].includes(d.status)); const [added, removed] = d.stdout.trim().split(/\s+/); changed.push({ file: f, added: Number(added), removed: Number(removed) });
  }
  const acceptance = await readFile(path.join(source, harness, 'evolution-acceptance.mjs'));
  changed.push({ file: `${harness}/evolution-acceptance.mjs`, added: acceptance.toString().trimEnd().split('\n').length, removed: 0 });
  await run(`${group}-syntax`, process.execPath, ['--check', file]);
  await run(`${group}-acceptance-help`, process.execPath, [path.join(source, harness, 'evolution-acceptance.mjs'), '--help']);
  if (group === 'loom') {
    await symlink(path.join(evolution, 'consumer/node_modules'), path.join(source, 'node_modules'), 'junction');
    const cli = path.join(evolution, 'consumer/node_modules/@intloom/cli/dist/bin.js');
    await run('loom-check', process.execPath, [cli, 'check', source, '--json']);
    await run('loom-build', process.execPath, [cli, 'build', source, '--json']);
  }
  const packed = JSON.parse(await run(`${group}-pack`, 'npm', ['pack', '--ignore-scripts', '--json', '--pack-destination', path.join(root, 'archives')], group === 'loom' ? path.join(source, 'dist') : source))[0];
  const archive = path.join(root, 'archives', packed.filename); await cp(archive, path.join(consumer, 'archives', packed.filename));
  packages.push({ group, name: pkg.name, version: pkg.version, source, archive, archiveBytes: packed.size, archiveSha256: hash(await readFile(archive)), files: packed.files, changes: changed, mainSha256: hash(await readFile(file)), acceptanceSha256: hash(acceptance) });
}
assert.equal(new Set(packages.map(p => p.mainSha256)).size, 1); assert.equal(new Set(packages.map(p => p.acceptanceSha256)).size, 1);
const inventory = JSON.parse(await readFile(path.join(experiment, 'distribution/inventory.json'), 'utf8'));
for (const p of inventory.framework) await cp(path.join(experiment, 'distribution', p.file), path.join(consumer, 'archives', path.basename(p.file)));
const manifest = { name: 'v2-evolution-v110-consumer', version: '1.0.0', private: true, type: 'module', dependencies: Object.fromEntries([...packages.map(p => [p.name, `file:archives/${path.basename(p.archive)}`]), ['@intloom/cli', `file:archives/${path.basename(inventory.framework.find(p => p.name === '@intloom/cli').file)}`]]), overrides: Object.fromEntries(inventory.framework.map(p => [p.name, `file:archives/${path.basename(p.file)}`])) };
await writeFile(path.join(consumer, 'package.json'), JSON.stringify(manifest, null, 2));
await run('consumer-install', 'npm', ['install', '--ignore-scripts', '--no-audit', '--no-fund'], consumer);
const verifications = [];
for (const p of packages) {
  const installed = path.join(consumer, 'node_modules', p.name), baseline = path.join(evolution, 'consumer/node_modules', p.name);
  assert.equal((await lstat(installed)).isSymbolicLink(), false);
  const publicEntries = p.group === 'loom' ? ['src/main.js', 'src/adapter.js'] : [p.group === 'skill' ? 'scripts/run.mjs' : 'bin/run.mjs'];
  for (const f of publicEntries) assert.equal(hash(await readFile(path.join(installed, f))), hash(await readFile(path.join(baseline, f))));
  for (const f of p.files) {
    const bytes = await readFile(path.join(installed, f.path));
    const archived = execFileSync('tar', ['-xOf', p.archive, 'package/' + f.path]); assert.equal(hash(bytes), hash(archived));
    assert.ok((await realpath(path.join(installed, f.path))).startsWith((await realpath(installed)) + path.sep));
  }
  verifications.push({ group: p.group, identityPreserved: true, version: '1.1.0', publicEntryHashesUnchanged: true, installedFilesMatchArchive: p.files.length, packageRootSymlink: false });
}
await writeFile(path.join(root, 'prepared.json'), JSON.stringify({ preparedAt: new Date().toISOString(), status: 'prepared_not_model_executed', caseId: 'A', baselineVersion: '1.0.1', version: '1.1.0', consumer, professionalChanges: ['Additional independent Final Reviewer role', 'Bun replaces Node for internal generated regression tests', 'Added deterministic Node API/CLI and documentation acceptance', 'Integrator followed by acceptance and Reviewer before successful delivery'], publicContractPreserved: true, modelRuns: 0, packages, verifications, commands, limitations: ['Prepared artifacts only; full professional behavior awaits real-model execution', 'One task per group would establish extensibility example, not causal professional-quality improvement', 'Bun compatibility of future generated suites remains an actual acceptance condition, not assumed'] }, null, 2));
console.log(JSON.stringify({ status: 'prepared_not_model_executed', packages: packages.map(p => ({ group: p.group, bytes: p.archiveBytes, sha256: p.archiveSha256 })), consumer }));
