import { readFile, writeFile, mkdir, readdir, lstat, realpath, cp } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
const evidence = fileURLToPath(new URL('.', import.meta.url));
const location = JSON.parse(await readFile(path.join(evidence, 'location.json'), 'utf8')), consumer = location.consumer;
const read = async file => JSON.parse(await readFile(path.join(consumer, file), 'utf8'));
const result = await read('result.json'), deterministic = await read('deterministic.json'), meta = await read('logs/smoke-1.meta.json');
const events = (await readFile(path.join(consumer, 'logs/smoke-1.jsonl'), 'utf8')).split('\n').filter(Boolean).map(JSON.parse);
const completed = events.filter(event => event.type === 'turn.completed');
const sessionRoot = path.join(process.env.CODEX_HOME ?? path.join(process.env.HOME, '.codex'), 'sessions');
const sessionFile = execFileSync('rg', ['--files', sessionRoot], { encoding: 'utf8' }).split('\n').find(file => file.endsWith(meta.thread_id + '.jsonl'));
const observed = [];
if (sessionFile) for (const line of (await readFile(sessionFile, 'utf8')).split('\n').filter(Boolean)) {
  const record = JSON.parse(line);
  if (record.type === 'turn_context') observed.push({ model: record.payload.model, effort: record.payload.effort, approval: record.payload.approval_policy, sandbox: record.payload.sandbox_policy?.type });
}
const lock = await read('package-lock.json'), installed = Object.keys(lock.packages).filter(key => key !== '');
const kernelInstalled = installed.some(key => /(^|\/)@intloom\/kernel$/.test(key));
const archives = [
  { name: location.ability.name, file: 'professional-v2-parallel-agent-engineering-loom-1.0.0.tgz', expectedSha256: location.ability.sha256 },
  { name: '@intloom/loom-sdk', file: 'intloom-loom-sdk-0.6.0.tgz', expectedSha256: location.sdk.sha256 },
];
const walk = async dir => {
  const files = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const file = path.join(dir, entry.name);
    if (entry.isDirectory()) files.push(...await walk(file)); else files.push(file);
  }
  return files;
};
for (const item of archives) {
  const archive = path.join(consumer, 'archives', item.file), extract = path.join(consumer, 'verification-extracted', item.name.split('/').at(-1));
  await mkdir(extract, { recursive: true }); execFileSync('tar', ['-xzf', archive, '-C', extract]);
  const packageRoot = path.join(consumer, 'node_modules', item.name), files = await walk(path.join(extract, 'package'));
  item.sha256 = createHash('sha256').update(await readFile(archive)).digest('hex');
  item.realpath = await realpath(packageRoot); item.rootIsSymlink = (await lstat(packageRoot)).isSymbolicLink();
  item.mismatches = []; item.symlinks = []; item.authorPathReferences = [];
  for (const file of files) {
    const relative = path.relative(path.join(extract, 'package'), file), actualFile = path.join(packageRoot, relative);
    const original = await readFile(file), actual = await readFile(actualFile);
    if (!original.equals(actual)) item.mismatches.push(relative);
    if ((await lstat(actualFile)).isSymbolicLink()) item.symlinks.push(relative);
    if (actual.includes(Buffer.from('/Users/ole3021/ole3021/intloom'))) item.authorPathReferences.push(relative);
  }
  item.checkedFiles = files.length; item.allInstalledBytesMatch = item.mismatches.length === 0;
  if (item.sha256 !== item.expectedSha256 || item.rootIsSymlink || !item.allInstalledBytesMatch || item.symlinks.length || item.authorPathReferences.length) throw Error('Archive independence verification failed: ' + item.name);
}
const source = await readFile(path.join(consumer, 'partial-host.mjs'), 'utf8'), lines = source.trimEnd().split('\n');
const imports = source.split('\n').filter(line => line.startsWith('import '));
const summary = {
  recordedAt: new Date().toISOString(), execution_type: 'real_model_external_executor_probe', case: 'A', group: 'loom', version: '1.0.0',
  formalSample: false, reuseSample: false, maximumAuthorizedModelSessions: 1, consumer: await realpath(consumer),
  deterministic: { passed: deterministic.passed, checks: deterministic.checks, modelCalls: 0 },
  realSmoke: { passed: result.exitCode === 0 && result.markerPassed, exitCode: result.exitCode, durationMs: result.durationMs, output: result.output, marker: result.marker, threadId: meta.thread_id,
    completedAgentSessions: completed.length ? 1 : 0, completedAgentTurns: completed.length, observedTokenUsage: completed.map(event => event.usage), toolItems: events.filter(event => event.type === 'item.completed' && ['command_execution', 'mcp_tool_call', 'web_search', 'file_change'].includes(event.item?.type)).length,
    requested: result.requested, observedConfiguration: observed, configurationVerified: observed.length > 0 && observed.every(row => row.model === 'gpt-6.2-astra' && row.effort === 'xhigh' && row.sandbox === 'workspace-write' && row.approval === 'never'), underlyingModelRequests: null, exactProviderSnapshot: null, billedCost: null },
  hostAdapter: { file: 'partial-host.mjs', physicalLines: lines.length, nonblankLines: lines.filter(line => line.trim()).length, sha256: createHash('sha256').update(source).digest('hex'), imports,
    accessedMembers: result.accessedMembers, fullCodeContextImplemented: false, kernelInstalled, kernelImported: false, kernelStarted: false, installedPackageCount: installed.length,
    implementedResponsibilities: ['native module loading via public package exports', 'SDK shared definition/schema/manifest validation', 'input/output schema parsing and JSON result boundary', 'temporary directory selection and file writes', 'shell-free process launch, bounded output, exit receipt, timeout/cancellation and own POSIX group cleanup', 'probe result/evidence persistence'],
    notImplemented: ['full CodeContext diagnostics/Kernel identity', 'general FileTools, user interaction or storage', 'Kernel RUN/EXE lifecycle/history/store/delivery', 'Workflow/Agent scheduling or recovery', 'Kernel environment/path/authorization policy equivalence', 'remote execution, arbitrary package compatibility or other platforms'],
    environmentPolicy: 'inherits current host process environment without reading/logging credentials; differs from Kernel default environment policy', nodeVersion: process.version, platform: process.platform, arch: process.arch, sdkVersion: location.sdk.version, packageNodeEngine: '>=26.13.0 <27', measuredHumanDevelopmentTimeMs: null },
  archives, completeRuntimeIndependenceEstablished: false, professionalTaskQualityEvaluated: false,
};
if (kernelInstalled || imports.some(line => line.includes('@intloom/kernel'))) throw Error('Kernel unexpectedly present');
await writeFile(path.join(evidence, 'summary.json'), JSON.stringify(summary, null, 2));
await mkdir(path.join(evidence, 'consumer-evidence'), { recursive: true });
for (const file of ['package.json', 'package-lock.json', 'deterministic.json', 'input.json', 'result.json', 'smoke.stdout', 'smoke.stderr', 'partial-host.mjs', 'deterministic.mjs', 'smoke.mjs', 'logs', 'work', 'public-docs']) await cp(path.join(consumer, file), path.join(evidence, 'consumer-evidence', file), { recursive: true });
await writeFile(path.join(evidence, 'consumer-evidence', 'observed-session-configuration.json'), JSON.stringify({ threadId: meta.thread_id, observed, exactProviderSnapshot: null }, null, 2));
console.log(JSON.stringify({ passed: summary.realSmoke.passed, deterministic: summary.deterministic.passed, sessions: summary.realSmoke.completedAgentSessions, configurationVerified: summary.realSmoke.configurationVerified, kernelInstalled, adapterLines: lines.length, archiveFilesChecked: archives.reduce((n, item) => n + item.checkedFiles, 0) }));
