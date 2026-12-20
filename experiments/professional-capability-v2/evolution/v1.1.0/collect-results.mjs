import { readFile, readdir, writeFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const root = fileURLToPath(new URL('.', import.meta.url));
const prepared = JSON.parse(await readFile(path.join(root, 'prepared.json'), 'utf8'));
const sessionsRoot = path.join(process.env.CODEX_HOME ?? path.join(process.env.HOME, '.codex'), 'sessions');
const sessionFiles = execFileSync('rg', ['--files', sessionsRoot], { encoding: 'utf8' }).split('\n');
const optional = async file => { try { return JSON.parse(await readFile(file, 'utf8')); } catch { return null; } };
const rows = [];
for (const group of ['original', 'skill', 'loom']) {
  const result = await optional(path.join(root, 'runs', group, 'result.json'));
  if (!result) continue;
  const logs = path.join(root, 'runs', group, 'logs'), agents = [];
  for (const name of (await readdir(logs)).filter(n => n.endsWith('.meta.json'))) {
    const meta = await optional(path.join(logs, name));
    if (!meta) continue;
    const session = meta.thread_id ? sessionFiles.find(file => file.endsWith(meta.thread_id + '.jsonl')) : null;
    const observed = [];
    if (session) for (const line of (await readFile(session, 'utf8')).split('\n').filter(Boolean)) {
      let record; try { record = JSON.parse(line); } catch { continue; }
      if (record.type === 'turn_context') observed.push({ model: record.payload.model, effort: record.payload.effort, approval: record.payload.approval_policy, sandbox: record.payload.sandbox_policy?.type });
    }
    agents.push({ name: meta.name, threadId: meta.thread_id, startedAt: meta.started_at, exitCode: meta.exit_code, completedTurns: meta.completed_turns, durationMs: meta.duration_ms, usage: meta.usage, modelRequested: meta.model_requested, effortRequested: meta.reasoning_effort, modelObserved: observed, configurationVerified: observed.length > 0 && observed.every(x => x.model === result.modelRequested && x.effort === result.effortRequested), exactProviderSnapshot: null });
  }
  const orchestration = (await readFile(path.join(logs, 'orchestration.jsonl'), 'utf8')).split('\n').filter(Boolean).map(line => JSON.parse(line));
  const bunCommands = orchestration.filter(x => x.command === 'bun');
  const nodeAcceptance = orchestration.filter(x => x.args?.some(arg => typeof arg === 'string' && arg.endsWith('evolution-acceptance.mjs')));
  let productGit = null;
  try {
    const workspace = path.join(root, 'runs', group, 'work');
    const commits = execFileSync('git', ['log', '-2', '--format=%H %T %s'], { cwd: workspace, encoding: 'utf8' }).trim().split('\n');
    const clean = execFileSync('git', ['status', '--porcelain'], { cwd: workspace, encoding: 'utf8' }).trim() === '';
    productGit = { lastTwoCommits: commits, trackedWorktreeClean: clean, finalReviewDeliveryCommit: commits[0]?.includes('Approve delivery after independent final review') ?? false, finalReviewPreservedProductTree: commits.length === 2 && commits[0].includes('Approve delivery after independent final review') ? commits[0].split(' ')[1] === commits[1].split(' ')[1] : null };
  } catch {}
  const kernelSnapshot = group === 'loom' ? await optional(path.join(root, 'runs', group, 'work/.v2-kernel.json')) : null;
  const internalPassed = result.runtime.code === 0 && result.regressionTests?.code === 0 && result.internalNodeAcceptance?.passed === true && result.reviewer?.accepted === true;
  rows.push({ group, kernel: kernelSnapshot ? { runId: kernelSnapshot.runId, phase: kernelSnapshot.record?.phase, outcome: kernelSnapshot.outcome, exeCount: kernelSnapshot.exes?.length, exeKinds: kernelSnapshot.exes?.map(x => x.kind) } : null, version: '1.1.0', executionType: 'real_model_evolution', archiveSha256: result.archiveSha256, runtime: result.runtime, internalGatePassed: internalPassed, externalAcceptance: result.externalAcceptance, externalEvaluator: result.externalEvaluator, internalNodeAcceptance: result.internalNodeAcceptance, reviewer: result.reviewer, reviewerContractAnalysis: await optional(path.join(root, 'runs', group, 'reviewer-contract-analysis.json')), regressionTestTool: { commands: bunCommands.map(({ command, args, code, duration_ms }) => ({ command, args, code, durationMs: duration_ms })), nodeAcceptanceCommands: nodeAcceptance.map(({ command, args, code, duration_ms }) => ({ command, args, code, durationMs: duration_ms })) }, agents, productGit, metrics: result.metrics, allModelConfigurationsVerified: agents.length > 0 && agents.every(a => a.configurationVerified), fourRolesExecuted: ['parser-', 'runtime-', 'integrator-', 'final-reviewer-'].every(prefix => agents.some(a => a.name.startsWith(prefix) && a.completedTurns > 0)), passed: internalPassed && result.externalAcceptance?.passed === true, resultPath: path.join(root, 'runs', group, 'result.json') });
}
const totals = {};
for (const row of rows) for (const [key, value] of Object.entries(row.metrics.token_usage ?? {})) if (Number.isFinite(value)) totals[key] = (totals[key] ?? 0) + value;
const summary = { recordedAt: new Date().toISOString(), status: rows.length === 3 ? 'completed' : 'running', scope: 'One complete A evolution sample per group; separate from formal and reuse', preparedStatus: prepared.status, rows, completedSamples: rows.length, completedAgentSessions: rows.reduce((sum, r) => sum + r.metrics.completed_agent_sessions, 0), completedAgentTurns: rows.reduce((sum, r) => sum + r.metrics.completed_agent_turns, 0), reportedTokenUsage: Object.keys(totals).length ? totals : null, underlyingModelRequests: null, exactProviderSnapshot: null, billedCost: null, model: 'gpt-6.2-astra', effort: 'xhigh', allPassed: rows.length === 3 ? rows.every(r => r.passed) : null, causalQualityImprovementEstablished: false, measuredHumanDevelopmentTimeMs: null, limitations: ['One newly generated task per package; not a causal baseline/evolved product-quality comparison', 'Additional reviewer is internal; independent external A checks remain separate', 'Full professional extension execution, not a transport smoke; failures retained', 'Observed token fields are not a billed-cost estimate and cached input is part of input', 'Same host and subscription; long-term maintenance and alternate executor portability not tested'] };
for (const row of rows) {
  const a = row.agents.find(x => x.name === 'parser-1'), b = row.agents.find(x => x.name === 'runtime-1');
  row.parallelWorkersOverlapMs = a && b ? Math.max(0, Math.min(Date.parse(a.startedAt) + a.durationMs, Date.parse(b.startedAt) + b.durationMs) - Math.max(Date.parse(a.startedAt), Date.parse(b.startedAt))) : null;
  row.gitConflict = await optional(path.join(root, 'runs', row.group, 'logs/git-conflict.json'));
}
summary.interpretation = { extensionMechanismsExecutedAllGroups: rows.length === 3 && rows.every(r => r.fourRolesExecuted), strictDeliveryGatePassedGroups: rows.filter(r => r.internalGatePassed).length, independentExternalAcceptancePassedGroups: rows.filter(r => r.externalAcceptance?.passed === true).length, reviewerGateDisagreements: rows.filter(r => r.reviewer?.accepted === false && r.externalAcceptance?.passed === true).length, confirmedExplicitContractViolationsFromReviewer: rows.filter(r => r.reviewerContractAnalysis?.confirmedProductDefect === true).length, possibleFalseNegatives: rows.filter(r => r.reviewerContractAnalysis?.classification === 'additional_reviewer_gate_interpretation_dispute_possible_false_negative').length, publicSchemaAndEntryHashesPreserved: prepared.publicContractPreserved, successfulDeliveryCriterionStrengthened: true, newProfessionalQualityAdvantageProved: false };
const changes = prepared.packages[0].changes;
summary.preparedCosts = { perGroupSourceChangeFiles: changes.length, perGroupAddedLines: changes.reduce((s, c) => s + c.added, 0), perGroupRemovedLines: changes.reduce((s, c) => s + c.removed, 0), uniqueProfessionalCodeNetAddedPhysicalLines: changes.filter(c => c.file.startsWith('harness/')).reduce((s, c) => s + c.added - c.removed, 0), wrapperChanges: 0, consumerInstallMs: prepared.commands.find(c => c.name === 'consumer-install')?.durationMs ?? null, consumerInstallPackageEntries: 156, bunWasPreinstalled: true, bunInstallationCostMeasured: false, developmentTimeMs: null, maintenanceSavingsMs: null, frameworkChanges: [] };
summary.gitBundles = (await optional(path.join(root, 'git-bundles.json')))?.records ?? null;
summary.behaviorCompatibilityVerified = false;
summary.behaviorCompatibilityCounterevidence = 'New Reviewer gates prevented delivery despite external A 23/23; stable schema/entry does not prove behavior compatibility.';
await writeFile(path.join(root, 'summary.json'), JSON.stringify(summary, null, 2));
console.log(JSON.stringify({ status: summary.status, completedSamples: summary.completedSamples, sessions: summary.completedAgentSessions, rows: rows.map(r => ({ group: r.group, passed: r.passed, fourRolesExecuted: r.fourRolesExecuted, modelVerified: r.allModelConfigurationsVerified, externalChecks: [r.externalAcceptance?.passedChecks, r.externalAcceptance?.total] })) }));
