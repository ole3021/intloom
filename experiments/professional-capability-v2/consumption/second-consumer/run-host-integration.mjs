import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cp, mkdir, mkdtemp, readFile, readdir, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { agent } from './paired-agent.mjs';

const evidenceRoot = path.dirname(fileURLToPath(import.meta.url));
const evidence = path.join(evidenceRoot, 'host-integration');
await mkdir(evidence, { recursive: true });
const experiment = path.resolve(evidenceRoot, '../..');
const distribution = path.join(experiment, 'distribution');
const inventory = JSON.parse(await readFile(path.join(distribution, 'inventory.json'), 'utf8'));
const base = await mkdtemp(path.join('/tmp', 'professional-v2-host-integration-consumer-'));
const results = [];
await writeFile(path.join(evidence, 'workspace.json'), JSON.stringify({ base, startedAt: new Date().toISOString(), model: 'gpt-6.2-astra', reasoningEffort: 'xhigh', consumersConcurrent: 1, auth: 'ChatGPT (codex login status observed)', formalProfessionalTask: false, outerSandbox: 'danger-full-access', comparison: 'Separate host-integration paired probe; preserves first workspace-write failures' }, null, 2));

async function command(command, args, cwd, name, allowedFailure = false) {
  const start = Date.now();
  const child = spawn(command, args, { cwd, stdio: ['ignore', 'pipe', 'pipe'] });
  let stdout = '', stderr = '';
  child.stdout.on('data', chunk => { stdout += chunk; });
  child.stderr.on('data', chunk => { stderr += chunk; });
  const code = await new Promise((resolve, reject) => { child.once('error', reject); child.once('close', resolve); });
  const result = { command, args, cwd, exitCode: code, durationMs: Date.now() - start, stdout, stderr };
  await writeFile(path.join(evidence, name + '.json'), JSON.stringify(result, null, 2));
  if (code !== 0 && !allowedFailure) throw new Error(name + ' failed with exit ' + code);
  return result;
}

for (const group of ['original', 'skill', 'loom']) {
  const root = path.join(base, group);
  await mkdir(path.join(root, 'archives'), { recursive: true });
  await mkdir(path.join(root, 'work'), { recursive: true });
  await mkdir(path.join(root, 'logs'), { recursive: true });
  const pkg = inventory.packages.find(pkg => pkg.caseId === 'A' && pkg.group === group);
  const archive = path.join(root, 'archives', pkg.file);
  await cp(path.join(distribution, pkg.file), archive);
  const actualHash = createHash('sha256').update(await readFile(archive)).digest('hex');
  if (actualHash !== pkg.sha256) throw new Error('Archive changed: ' + group);
  const input = { caseId: 'A', workspace: path.join(root, 'work'), logs: path.join(root, 'logs'), model: 'gpt-6.2-astra', effort: 'xhigh', gitCommits: false, smoke: true };
  await writeFile(path.join(root, 'input.json'), JSON.stringify(input, null, 2));
  await cp(path.join(distribution, 'README.md'), path.join(root, 'DISTRIBUTION.md'));
  const metadata = { name: 'v2-second-consumer-' + group, private: true, type: 'module', dependencies: {}, overrides: {} };
  let packageDirectory;
  let installation;
  if (group === 'skill') {
    packageDirectory = path.join(root, '.agents/skills/parallel-agent-engineering');
    await mkdir(packageDirectory, { recursive: true });
    const extraction = await command('tar', ['-xzf', archive, '-C', packageDirectory, '--strip-components=1'], root, group + '-extract');
    installation = await command('npm', ['install', '--ignore-scripts', '--no-audit', '--no-fund'], packageDirectory, group + '-install');
    installation.extractionDurationMs = extraction.durationMs;
    await writeFile(path.join(root, 'package.json'), JSON.stringify(metadata, null, 2));
  } else {
    metadata.dependencies[pkg.name] = 'file:' + archive;
    if (group === 'loom') {
      for (const framework of inventory.framework) {
        const target = path.join(root, 'archives', path.basename(framework.file));
        await cp(path.join(distribution, framework.file), target);
        if (framework.name === '@intloom/cli') metadata.dependencies[framework.name] = 'file:' + target;
        else metadata.overrides[framework.name] = 'file:' + target;
      }
    }
    await writeFile(path.join(root, 'package.json'), JSON.stringify(metadata, null, 2));
    installation = await command('npm', ['install', '--ignore-scripts', '--no-audit', '--no-fund'], root, group + '-install');
    packageDirectory = path.join(root, 'node_modules', pkg.name);
  }
  await cp(path.join(packageDirectory, 'README.md'), path.join(root, 'CAPABILITY-README.md'));
  const publicLocation = path.relative(root, packageDirectory);
  const prompt = [
    group === 'skill' ? 'Use $parallel-agent-engineering.' : 'Use the supplied professional engineering capability.',
    'You are a new consumer. The capability package has been installed at ' + publicLocation + '. Its archive is under archives/. Use its README and public usage documentation to execute the supplied input.json, which requests a real-model transport smoke check, not the full professional software task.',
    'Do not change the input meaning, fabricate a marker, or directly perform the package agent task yourself. The package must invoke its own implementation.',
    'You may inspect this package public files and installed CLI help as needed, but do not modify package or framework code. Keep activity inside this consumer directory. If runtime data is needed use a kernel-data directory here.',
    'Await the invocation, independently check work/smoke-marker.json, and record success only if it actually contains {"ready":true}. If blocked, document the observed failure honestly.',
    'Write consumer-report.json with {"success":boolean,"steps":[strings],"commands":[strings],"issues":[strings],"repairs":[strings],"filesRead":[strings],"requiredInternalUnderstanding":boolean,"internalUnderstandingExplanation":string,"markerVerified":boolean,"kernelDataDirectory":string|null,"runIds":[strings]}.',
    'Describe concrete steps and repairs. You have at most 8 minutes; stop once verified or the same unrecoverable blocker repeated twice. Do not launch other experiment groups or inspect other directories. Do not read credentials/account files; use normal existing Codex authentication through the CLI. Do not commit, publish or call separately paid APIs.',
  ].join('\n\n');
  const logs = path.join(evidence, group);
  const started = Date.now();
  console.log(JSON.stringify({ event: 'consumer-start', group, root, installedMs: installation.durationMs }));
  let execution = null, executionError = null;
  try { execution = await agent({ cwd: root, prompt, logs, name: 'consumer', model: 'gpt-6.2-astra', effort: 'xhigh' }); }
  catch (error) { executionError = String(error); }
  let marker = null, report = null;
  try { marker = JSON.parse(await readFile(path.join(root, 'work/smoke-marker.json'), 'utf8')); } catch {}
  try { report = JSON.parse(await readFile(path.join(root, 'consumer-report.json'), 'utf8')); } catch {}
  let stop = null;
  if (group === 'loom') {
    stop = await command(path.join(root, 'node_modules/.bin/intloom'), ['kernel', 'stop', '--data-dir', path.join(root, 'kernel-data'), '--force', '--json'], root, 'loom-kernel-stop', true);
  }
  const childMetas = [];
  for (const file of await readdir(path.join(root, 'logs'))) {
    if (file.endsWith('.meta.json')) childMetas.push(JSON.parse(await readFile(path.join(root, 'logs', file), 'utf8')));
  }
  const result = { caseId: 'A', group, executionType: 'real_model_second_consumer_host_integration_smoke', outerSandbox: 'danger-full-access', package: pkg.name, archiveSha256: pkg.sha256, independentRoot: root, setupMode: 'Archives installed by preparation script; fresh model consumer discovers execution from packaged README and public CLI help', installationMs: installation.durationMs, extractionMs: installation.extractionDurationMs ?? null, consumerDurationMs: Date.now() - started, consumer: execution, executionError, consumerReport: report, independentlyVerifiedMarker: marker?.ready === true, marker, childModelSessions: childMetas, kernelStop: stop, professionalCompletionRateEvidence: false };
  await cp(root, path.join(evidence, group, 'consumer-files'), { recursive: true, filter: source => !source.split(path.sep).includes('node_modules') && !source.endsWith('.tgz') });
  results.push(result);
  await writeFile(path.join(evidence, 'results.json'), JSON.stringify(results, null, 2));
  console.log(JSON.stringify({ event: 'consumer-finished', group, marker: result.independentlyVerifiedMarker, durationMs: result.consumerDurationMs, childSessions: childMetas.length }));
}
console.log(JSON.stringify({ status: 'finished', consumers: results.length, markers: results.filter(result => result.independentlyVerifiedMarker).length, base }));
