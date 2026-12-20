import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFile, readdir, realpath, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const evidence = path.dirname(fileURLToPath(import.meta.url));
const initial = JSON.parse(await readFile(path.join(evidence, 'results.json'), 'utf8'));
const paired = JSON.parse(await readFile(path.join(evidence, 'host-integration/results.json'), 'utf8'));
const rows = [];
for (const [sandbox, results] of [['workspace-write', initial], ['danger-full-access', paired]]) {
  for (const result of results) {
    const root = await realpath(result.independentRoot);
    const packagePath = result.group === 'skill'
      ? path.join(root, '.agents/skills/parallel-agent-engineering')
      : path.join(root, 'node_modules', result.package);
    const resolvedPackage = await realpath(packagePath);
    assert.ok(resolvedPackage.startsWith(root + path.sep));
    const archiveFile = (await readdir(path.join(root, 'archives'))).find(file => file.startsWith('professional-v2-') && file.includes('-' + result.group + '-'));
    const archivePath = path.join(root, 'archives', archiveFile);
    const archiveFiles = execFileSync('tar', ['-tzf', archivePath], {encoding:'utf8'}).trim().split('\n');
    for (const file of archiveFiles) {
      const original = execFileSync('tar', ['-xOzf', archivePath, file]);
      const current = await readFile(path.join(packagePath, file.replace(/^package\//, '')));
      assert.equal(createHash('sha256').update(current).digest('hex'), createHash('sha256').update(original).digest('hex'), result.group + ' unchanged ' + file);
    }
    assert.equal(initial.find(item => item.group === result.group).archiveSha256, paired.find(item => item.group === result.group).archiveSha256);
    const metadata = JSON.parse(await readFile(path.join(packagePath, 'package.json'), 'utf8'));
    const dependencies = {};
    if (result.group === 'loom') {
      for (const name of ['@intloom/loom-sdk', 'zod']) {
        const resolved = execFileSync(process.execPath, ['--input-type=module', '-e', 'console.log(import.meta.resolve(' + JSON.stringify(name) + '))'], { cwd: packagePath, encoding: 'utf8' }).trim();
        dependencies[name] = await realpath(fileURLToPath(resolved));
        assert.ok(dependencies[name].startsWith(root + path.sep));
      }
    }
    const lockDirectory = result.group === 'skill' ? packagePath : root;
    const lock = JSON.parse(await readFile(path.join(lockDirectory, 'package-lock.json'), 'utf8'));
    let serviceStatus = null;
    if (result.group === 'loom') {
      serviceStatus = JSON.parse(execFileSync(path.join(root, 'node_modules/.bin/intloom'), ['kernel', 'status', '--data-dir', path.join(root, 'kernel-data'), '--json'], { cwd: root, encoding: 'utf8' }));
    }
    rows.push({
      sandbox, group: result.group, sampleSize: 1,
      archiveSha256: result.archiveSha256, installationMs: result.installationMs,
      extractionMs: result.extractionMs, installedPackageCount: Object.keys(lock.packages).length - 1,
      consumerAgentMs: result.consumer.duration_ms, consumerProtocolAndCleanupMs: result.consumerDurationMs,
      consumerToolCalls: result.consumer.tool_calls, consumerUsage: result.consumer.usage,
      markerVerified: result.independentlyVerifiedMarker,
      childStartupAttempts: result.childModelSessions.length,
      childCompletedTurns: result.childModelSessions.reduce((sum, item) => sum + item.completed_turns, 0),
      childSessions: result.childModelSessions.map(item => ({ name: item.name, durationMs: item.duration_ms, completedTurns: item.completed_turns, toolCalls: item.tool_calls, usage: item.usage, exitCode: item.exit_code })),
      steps: result.consumerReport.steps.length, repairs: result.consumerReport.repairs,
      issues: result.consumerReport.issues, filesRead: result.consumerReport.filesRead,
      requiredInternalUnderstanding: result.consumerReport.requiredInternalUnderstanding,
      packageCodeChanged: false, packageIntegrityFiles: archiveFiles.length, frameworkCodeChanged: false,
      isolatedDependencyVerification: { root, package: resolvedPackage, directDependencies: dependencies, installedMetadataVersion: metadata.version },
      kernelServiceStatusAfterCleanup: serviceStatus,
    });
  }
}
const output = {
  experiment: 'A second-consumer package transport smoke',
  modelRequested: 'gpt-6.2-astra', modelVersion: null, reasoningEffort: 'xhigh',
  account: 'Existing ChatGPT authentication; no extra paid API',
  method: 'Fresh outer consumer session reads installed archive package and public documentation; outer sandbox is the sole intentional paired host configuration change.',
  limitations: [
    'Preparation script installed dependencies; consumers did not independently perform cold installation.',
    'One sample per group and sandbox; no statistical inference or professional software quality inference.',
    'Three successful inner smoke model sessions create and verify a small marker, not the query-engine task.',
    'Model-request counts within Codex turns are unavailable. Completed user turns and emitted tool items are recorded separately.',
    'Input token totals include reported cached input; fees are unavailable. Installation timings are affected by package cache and network.',
    'Automatic skill selection was not tested; explicit $parallel-agent-engineering invocation and reading the installed SKILL.md were observed.',
    'Danger-full-access is an explicitly authorized host-integration probe; workspace-write failures remain in the baseline.',
  ],
  totals: {
    outerConsumerSessions: rows.length,
    outerCompletedTurns: [...initial, ...paired].reduce((sum, item) => sum + item.consumer.completed_turns, 0),
    innerCodexStartupAttempts: rows.reduce((sum, row) => sum + row.childStartupAttempts, 0),
    innerCompletedTurns: rows.reduce((sum, row) => sum + row.childCompletedTurns, 0),
    verifiedMarkers: rows.filter(row => row.markerVerified).length,
    formalProfessionalRuns: 0,
  },
  rows,
};
await writeFile(path.join(evidence, 'summary.json'), JSON.stringify(output, null, 2) + '\n');
console.log(JSON.stringify({ totals: output.totals, rows: rows.map(row => ({sandbox:row.sandbox, group:row.group, installationMs:row.installationMs, consumerAgentMs:row.consumerAgentMs, consumerTools:row.consumerToolCalls, marker:row.markerVerified, installedPackageCount:row.installedPackageCount, service:row.kernelServiceStatusAfterCleanup})) }));
