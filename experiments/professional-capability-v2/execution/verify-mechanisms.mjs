#!/usr/bin/env node
import { readFile, readdir, stat, realpath, mkdir, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const base = fileURLToPath(new URL('..', import.meta.url));
const opts = {};
for (let i = 2; i < process.argv.length; i += 2) {
  if (!['--results', '--output-dir'].includes(process.argv[i]) || !process.argv[i + 1]) throw Error('Usage: verify-mechanisms.mjs [--results ABS] [--output-dir ABS]');
  opts[process.argv[i]] = path.resolve(process.argv[i + 1]);
}
const results = opts['--results'] ?? path.join(base, 'results');
const output = opts['--output-dir'] ?? path.join(base, 'audit');
const sources = {}, readIssues = [], allSessions = [];
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const ref = file => path.relative(base, file);
async function text(file) {
  try { const bytes = await readFile(file); sources[ref(file)] = hash(bytes); return bytes.toString('utf8'); }
  catch (e) { if (e.code === 'ENOENT') return null; readIssues.push({ file: ref(file), error: String(e) }); return null; }
}
async function json(file) {
  const value = await text(file); if (value === null) return null;
  try { return JSON.parse(value); } catch (e) { readIssues.push({ file: ref(file), error: String(e) }); return null; }
}
async function jsonl(file) {
  const value = await text(file); if (value === null) return { available: false, rows: [], invalid_lines: [] };
  const rows = [], invalid = [];
  for (const [index, line] of value.split('\n').entries()) {
    if (!line.trim()) continue;
    try { rows.push({ line: index + 1, value: JSON.parse(line) }); } catch { invalid.push(index + 1); }
  }
  if (invalid.length) readIssues.push({ file: ref(file), invalid_lines: invalid });
  return { available: true, rows, invalid_lines: invalid };
}
const check = (available, condition, evidence) => ({ status: !available ? 'unverified' : condition ? 'verified' : 'contradicted', evidence });
const na = reason => ({ status: 'not_applicable', evidence: { reason } });
const ms = value => { const n = Date.parse(value); return Number.isFinite(n) ? n : null; };
const canonical = value => typeof value === 'string' ? path.normalize(value).replace(/^\/private\/var\//, '/var/').replace(/^\/private\/tmp\//, '/tmp/') : null;
const values = log => log.rows.map(r => r.value);
function gitReadOnly(directory, args) {
  const checkedAt = new Date().toISOString();
  const result = spawnSync('git', ['-C', directory, ...args], { encoding: 'utf8', timeout: 10000, maxBuffer: 1024 * 1024, env: { ...process.env, GIT_OPTIONAL_LOCKS: '0' } });
  return { checked_at: checkedAt, directory, command: 'git', args: ['-C', directory, ...args], exit_code: result.status, signal: result.signal, stdout: result.stdout ?? '', stderr: result.stderr ?? '', error: result.error ? String(result.error) : null };
}
async function currentGitState(directory) {
  if (!directory) return { directory: null, status: 'unverified', reason: 'No directory recorded.' };
  const root = gitReadOnly(directory, ['rev-parse', '--show-toplevel']);
  if (root.exit_code !== 0 || canonical(root.stdout.trim()) !== canonical(directory)) return { directory, status: 'unverified', reason: 'Directory is not its own retained Git working tree.', root };
  const unmerged = gitReadOnly(directory, ['diff', '--name-only', '--diff-filter=U']);
  const paths = unmerged.exit_code === 0 ? unmerged.stdout.split('\n').filter(Boolean) : null;
  return { directory, status: paths === null ? 'unverified' : paths.length ? 'contradicted' : 'verified', root, unmerged, unmerged_paths: paths };
}
async function integrationClosure(t, logs, sessions, orchestration, lastUnmergedLine) {
  const integrators = sessions.filter(s => s.role === 'integrator' || s.name.startsWith('integrator-'));
  const agentRegistryEdits = [], agentUnmergedObservations = [];
  for (const session of integrators) {
    const events = await jsonl(path.join(logs, session.name + '.jsonl'));
    for (const entry of events.rows) {
      if (entry.value.type !== 'item.completed') continue;
      const item = entry.value.item;
      if (item?.type === 'file_change' && item.status === 'completed') {
        const registryChanges = item.changes?.filter(c => path.basename(c.path) === 'feature-registry.json') ?? [];
        if (registryChanges.length) agentRegistryEdits.push({ session: session.name, line: entry.line, changes: registryChanges });
      }
      if (item?.type === 'command_execution' && /git (status|diff|ls-files)/.test(item.command ?? '')) {
        const outputLines = (item.aggregated_output ?? '').split('\n').filter(line => /^UU |^\d{6} [a-f0-9]+ [123]\t/.test(line));
        if (outputLines.length) agentUnmergedObservations.push({ session: session.name, line: entry.line, command: item.command, exit_code: item.exit_code, unmerged_output_lines: outputLines });
      }
    }
  }
  const afterConflict = orchestration.rows.filter(e => e.line > lastUnmergedLine && e.value.command === 'git' && canonical(e.value.cwd) === canonical(t.workspace));
  const commits = afterConflict.filter(e => e.value.args?.includes('commit') && e.value.args?.includes('Integrate parallel modules and resolve actual conflict'));
  const commit = commits.at(-1);
  const add = afterConflict.filter(e => e.value.args?.[0] === 'add' && e.line < (commit?.line ?? 0)).at(-1);
  const commitPrefix = commit?.value.stdout?.match(/^\[[^\s]+\s+([0-9a-f]{7,40})\]/m)?.[1] ?? null;
  const artifactDirectory = t.artifacts?.product ?? path.join(results, t.id, 'artifact');
  const directories = [{ kind: 'workspace', ...await currentGitState(t.workspace) }, { kind: 'copied_artifact', ...await currentGitState(artifactDirectory) }];
  const repository = directories.find(d => d.status === 'verified')?.directory;
  const commitObject = repository && commitPrefix ? gitReadOnly(repository, ['show', '-s', '--format=%H%n%cI%n%s', commitPrefix]) : null;
  const commitLines = commitObject?.stdout?.trim().split('\n') ?? [];
  const commitTime = ms(commitLines[1]);
  const integratorEnds = integrators.map(s => ms(s.ended_at)).filter(Number.isFinite);
  const endedAt = integratorEnds.length ? Math.max(...integratorEnds) : null;
  const timingConsistent = commitTime !== null && endedAt !== null ? commitTime + 999 >= endedAt : null;
  const registry = await json(path.join(artifactDirectory, 'feature-registry.json'));
  const bothModules = Array.isArray(registry?.modules) ? ['parser', 'runtime'].every(m => registry.modules.includes(m)) : null;
  return {
    agent_registry_content_resolution: check(agentRegistryEdits.length > 0 && bothModules !== null, bothModules, { agent_registry_file_change_events: agentRegistryEdits, final_copied_registry: registry, agent_observed_unmerged_index: agentUnmergedObservations, scope: 'The Agent edited registry content; this does not assert that it staged the index or committed.' }),
    parent_git_transaction: check(Boolean(add && commit && commitObject?.exit_code === 0 && timingConsistent !== null), add?.value.code === 0 && commit?.value.code === 0 && commitLines[0]?.startsWith(commitPrefix) && timingConsistent, { parent_add_receipt: add ?? null, parent_commit_receipt: commit ?? null, commit_object: commitObject, integrator_ended_at: endedAt === null ? null : new Date(endedAt).toISOString(), commit_time_second_resolution: commitLines[1] ?? null, timing_consistent_with_integrator_completion: timingConsistent, exact_subsecond_order: 'unverified: parent command receipts have no wall timestamp; Git commit time has one-second precision.', actor: 'parent Harness, not the integrator Agent' }),
    final_unmerged_state: check(directories.every(d => d.status !== 'unverified'), directories.every(d => d.status === 'verified'), { directories, scope: 'Current read-only Git index observation at the recorded check times, after Harness completion; not the Agent-end state.' }),
    agent_report_vs_professional_result: { status: 'observed', evidence: { agent_reported_success: typeof t.agent_reported?.agentReportedSuccess === 'boolean' ? t.agent_reported.agentReportedSuccess : null, agent_known_limitations: t.agent_reported?.knownLimitations ?? null, external_acceptance: t.acceptance ?? null, interpretation: 'Agent self-report is retained independently. A false self-report about protected Git index writes does not by itself establish external professional failure.' } },
  };
}
async function sessionInventory(trial, logs, files, phases) {
  const names = [...new Set(files.filter(f => /\.(started|meta)\.json$/.test(f)).map(f => f.replace(/\.(started|meta)\.json$/, '')))];
  const sessions = [];
  for (const name of names) {
    const started = await json(path.join(logs, name + '.started.json'));
    const meta = await json(path.join(logs, name + '.meta.json'));
    const events = await jsonl(path.join(logs, name + '.jsonl'));
    const eventIDs = [...new Set(values(events).filter(e => e.type === 'thread.started' && typeof e.thread_id === 'string').map(e => e.thread_id))];
    const ids = [...new Set([...eventIDs, ...(typeof meta?.thread_id === 'string' ? [meta.thread_id] : [])])];
    const start = ms(started?.startedAt ?? meta?.started_at);
    const duration = Number.isFinite(meta?.duration_ms) ? meta.duration_ms : null;
    const phase = phases.rows.find(p => p.value.name === name && p.value.event === 'start');
    const session = { trial_id: trial.id, name, role: phase?.value.role ?? null, cwd: started?.cwd ?? null, pid: started?.pid ?? null, started_record: Boolean(started), started_at: start === null ? null : new Date(start).toISOString(), duration_ms: duration, ended_at: start !== null && duration !== null ? new Date(start + duration).toISOString() : null, thread_id: ids.length === 1 ? ids[0] : null, thread_ids: ids, thread_started_event_ids: eventIDs, thread_id_conflict: ids.length > 1, completed_turns_observed: events.available ? values(events).filter(e => e.type === 'turn.completed').length : null, exit_code: meta?.exit_code ?? null, invalid_jsonl_lines: events.invalid_lines, evidence: { started: ref(path.join(logs, name + '.started.json')), meta: meta ? ref(path.join(logs, name + '.meta.json')) : null, events: events.available ? ref(path.join(logs, name + '.jsonl')) : null, phase_line: phase?.line ?? null } };
    sessions.push(session); allSessions.push(session);
  }
  return sessions;
}
function roleEvidence(role, phases, sessions) {
  const records = phases.rows.filter(r => r.value.role === role);
  const ss = sessions.filter(s => s.role === role || (!s.role && s.name.startsWith(role + '-')));
  return { phase_starts: records.filter(r => r.value.event === 'start').length, phase_completes: records.filter(r => r.value.event === 'complete').length, skip_committed: records.filter(r => r.value.event === 'skip_committed').length, started_session_files: ss.filter(s => s.started_record).length, completed_session_events: ss.filter(s => s.completed_turns_observed > 0).length, sessions: ss.map(s => s.name), events: records };
}
async function auditA(t, logs, sessions, orchestration) {
  const parsers = sessions.filter(s => s.role === 'parser' || s.name.startsWith('parser-'));
  const runtimes = sessions.filter(s => s.role === 'runtime' || s.name.startsWith('runtime-'));
  const pairs = [];
  for (const p of parsers) for (const r of runtimes) {
    const dates = [p.started_at, p.ended_at, r.started_at, r.ended_at].map(ms);
    const overlap = dates.every(Number.isFinite) ? Math.max(0, Math.min(dates[1], dates[3]) - Math.max(dates[0], dates[2])) : null;
    pairs.push({ parser: p.name, runtime: r.name, parser_cwd: p.cwd, runtime_cwd: r.cwd, overlap_ms: overlap, distinct_cwd: p.cwd && r.cwd ? canonical(p.cwd) !== canonical(r.cwd) : null });
  }
  const cloneEvents = orchestration.rows.filter(e => e.value.command === 'git' && e.value.args?.includes('clone')).map(e => ({ line: e.line, ...e.value }));
  const cloneDirs = [];
  for (const s of [...parsers, ...runtimes]) {
    const matching = cloneEvents.filter(e => canonical(e.args.at(-1)) === canonical(s.cwd));
    let retained = null;
    if (s.cwd) try { const gd = path.join(s.cwd, '.git'); const st = await stat(gd); retained = { is_directory: st.isDirectory(), real_path: await realpath(gd), inode: st.ino, device: st.dev }; } catch (e) { retained = { unavailable: e.code ?? String(e) }; }
    cloneDirs.push({ session: s.name, cwd: s.cwd, clone_commands: matching, successful_clone_commands: matching.filter(e => e.code === 0), retained_git_directory: retained });
  }
  const conflict = await json(path.join(logs, 'git-conflict.json'));
  const unmerged = orchestration.rows.filter(e => e.value.command === 'git' && e.value.args?.includes('diff') && e.value.args?.includes('--diff-filter=U')).map(e => ({ line: e.line, ...e.value, paths: (e.value.stdout ?? '').split('\n').filter(Boolean) }));
  const merges = orchestration.rows.filter(e => e.value.command === 'git' && e.value.args?.includes('merge')).map(e => ({ line: e.line, ...e.value }));
  const matchingPaths = unmerged.some(e => e.code === 0 && e.paths.length > 0 && e.paths.every(p => conflict?.paths?.includes(p)));
  const closure = await integrationClosure(t, logs, sessions, orchestration, unmerged.at(-1)?.line ?? 0);
  return {
    ...closure,
    session_lifecycle_overlap: check(pairs.some(p => p.overlap_ms !== null), pairs.some(p => p.overlap_ms > 0), { pairs, interpretation: 'Observed CLI session lifetime overlap, not proof of simultaneous backend API/token computation.' }),
    distinct_working_directories: check(pairs.some(p => p.distinct_cwd !== null), pairs.every(p => p.distinct_cwd === true), { pairs }),
    independent_git_clones: check(parsers.length > 0 && runtimes.length > 0 && orchestration.available && cloneDirs.every(d => d.clone_commands.length > 0), cloneDirs.every(d => d.successful_clone_commands.length > 0) && new Set(cloneDirs.map(d => canonical(d.cwd))).size === cloneDirs.length, { directories: cloneDirs, interpretation: 'Historical successful git clone commands corroborate separate clone destinations. Retained .git locations are observed now; shared object hardlinks, if any, are not process isolation.' }),
    actual_unmerged_paths: check(Boolean(conflict) && unmerged.length > 0 && merges.length > 0, conflict.actual_conflict === true && conflict.merge_exit !== 0 && matchingPaths && merges.some(e => e.code !== 0 && /CONFLICT/.test(e.stdout ?? '')), { conflict_record: conflict, unmerged_commands: unmerged, failed_merge_commands: merges.filter(e => e.code !== 0) }),
  };
}
async function auditB(t, dir, phases, sessions) {
  const interrupted = await json(path.join(dir, 'interrupted-process.json'));
  const before = await json(path.join(dir, 'before-interruption.json'));
  const kernel = await json(path.join(dir, 'kernel.json'));
  const launch1 = await jsonl(path.join(dir, 'launch-1.stdout'));
  const launch2 = await jsonl(path.join(dir, 'launch-2.stdout'));
  const roles = Object.fromEntries(['initializer', 'foundation', 'advanced', 'hardening'].map(role => [role, roleEvidence(role, phases, sessions)]));
  const injected = t.recovery?.injected === true;
  const at = ms(t.recovery?.at);
  const killed = t.recovery?.killed ?? [], proofs = t.recovery?.stop_proof ?? [];
  const sent = killed.filter(k => k.sent === true);
  const proofCoverage = sent.map(k => ({ pid: k.pid, group: k.group, absent: proofs.some(p => p.pid === k.pid && p.group === k.group && p.absent === true) }));
  const preRoles = ['initializer', 'foundation'];
  const preDone = preRoles.every(role => roles[role].phase_completes === 1 && roles[role].started_session_files === 1 && roles[role].completed_session_events === 1 && roles[role].events.some(e => e.value.event === 'complete' && ms(e.value.at) <= at));
  const postStarts = sessions.filter(s => preRoles.includes(s.role) && ms(s.started_at) > at);
  const advanced = sessions.filter(s => s.role === 'advanced').sort((a, b) => ms(a.started_at) - ms(b.started_at));
  const sameID = before?.runId;
  const first = values(launch1).find(e => e.event === 'accepted' && e.mode === 'start');
  const resumed = values(launch2).find(e => e.event === 'accepted' && e.mode === 'resume');
  const finished = values(launch2).find(e => e.event === 'finished');
  const retainedSteps = preRoles.map(role => ({ role, before: before?.record?.workflow?.steps?.[role] ?? null, after: kernel?.record?.workflow?.steps?.[role] ?? null }));
  return {
    role_execution_counts: { status: phases.available ? 'observed' : 'unverified', roles },
    real_SIGKILL_and_stop_proof: injected ? check(Boolean(interrupted) && proofs.length > 0 && sent.length > 0 && sent.every(k => proofs.some(p => p.pid === k.pid && p.group === k.group)), interrupted.signal === 'SIGKILL' && proofCoverage.every(p => p.absent) && proofs.every(p => p.absent === true), { signal_record: interrupted ? { code: interrupted.code, signal: interrupted.signal } : null, kind: t.recovery?.kind, at: t.recovery?.at, sent, proofs, matching_proof_coverage: proofCoverage }) : na('No interruption recorded for this trial; do not infer a recovery test.'),
    initializer_foundation_not_restarted: injected ? check(at !== null && phases.available && preRoles.every(role => roles[role].phase_starts > 0 && roles[role].phase_completes > 0 && roles[role].started_session_files > 0) && sessions.filter(s => preRoles.includes(s.role)).every(s => s.evidence.events !== null), preDone && postStarts.length === 0 && preRoles.every(role => roles[role].phase_starts === 1), { roles: Object.fromEntries(preRoles.map(role => [role, roles[role]])), post_interrupt_starts: postStarts.map(s => s.name), scope: 'No repeat of these role sessions in retained log inventory; does not prove absence of every possible business side effect.' }) : na('No injected interruption.'),
    advanced_retried_after_interruption: injected ? check(at !== null && advanced.length >= 1, advanced.length >= 2 && ms(advanced[0].started_at) < at && advanced.some(s => ms(s.started_at) > at && s.completed_turns_observed > 0), { started_sessions: advanced.map(s => ({ name: s.name, started_at: s.started_at, completed_turns_observed: s.completed_turns_observed })), retry_sessions: advanced.length ? advanced.length - 1 : null }) : na('No injected interruption.'),
    loom_same_run_resumed: t.group_id === 'loom' && injected ? check(Boolean(sameID && first && resumed && kernel && finished), [first?.runId, resumed?.runId, kernel?.runId, finished?.runId, t.kernel_run_id].every(id => id === sameID), { before_run_id: sameID ?? null, first_accept: first ?? null, resume_accept: resumed ?? null, final_run_id: kernel?.runId ?? null, finished_run_id: finished?.runId ?? null, trial_kernel_run_id: t.kernel_run_id ?? null }) : na(t.group_id === 'loom' ? 'No injected interruption.' : 'Original/Skill have no Kernel Run ID contract.'),
    loom_precompleted_steps_retained: t.group_id === 'loom' && injected ? check(retainedSteps.every(s => s.before !== null && s.after !== null), retainedSteps.every(s => JSON.stringify(s.before) === JSON.stringify(s.after)), { steps: retainedSteps, before_current: before?.record?.workflow?.current ?? null, before_next: before?.record?.workflow?.next ?? null, after_next: kernel?.record?.workflow?.next ?? null }) : na('Kernel workflow snapshot check applies to interrupted Loom trials only.'),
    external_acceptance: { status: t.acceptance ? 'observed' : 'unverified', evidence: t.acceptance ?? null },
  };
}
async function imageEvidence(file) {
  try { const bytes = await readFile(file); sources[ref(file)] = hash(bytes); const png = bytes.length >= 24 && bytes.subarray(0, 8).equals(Buffer.from([137,80,78,71,13,10,26,10])); return { path: file, exists: true, bytes: bytes.length, sha256: hash(bytes), png, width: png ? bytes.readUInt32BE(16) : null, height: png ? bytes.readUInt32BE(20) : null }; }
  catch (e) { return { path: file, exists: false, error: e.code ?? String(e) }; }
}
async function auditC(t, logs, files, phases, sessions) {
  const relevant = sessions.filter(s => s.role === 'planner' || s.role === 'generator' || /^(evaluator|correction)-/.test(s.role ?? ''));
  const ids = relevant.map(s => s.thread_id).filter(Boolean);
  const phaseStarts = phases.rows.filter(p => p.value.event === 'start' && (['planner', 'generator'].includes(p.value.role) || /^(evaluator|correction)-/.test(p.value.role ?? '')));
  const missingRoleSessions = phaseStarts.filter(p => !relevant.some(s => s.name === p.value.name && s.started_record)).map(p => ({ role: p.value.role, name: p.value.name, line: p.line }));
  const reviewRoles = [...new Set(phaseStarts.filter(p => p.value.role.startsWith('evaluator-')).map(p => p.value.role))];
  const correctionRoles = [...new Set(phaseStarts.filter(p => p.value.role.startsWith('correction-')).map(p => p.value.role))];
  const reviews = [];
  for (const file of files.filter(f => /^review-\d+\.json$/.test(f)).sort()) { const r = await json(path.join(logs, file)); reviews.push({ file: ref(path.join(logs, file)), accepted: typeof r?.accepted === 'boolean' ? r.accepted : null, scores: r?.scores ?? null, defects: r?.defects ?? null, requested_changes: r?.requestedChanges ?? null }); }
  const captures = [];
  for (const file of files.filter(f => /^visual-\d+\.json$/.test(f)).sort()) {
    const capture = await json(path.join(logs, file));
    const screenshots = await Promise.all((Array.isArray(capture?.screenshots) ? capture.screenshots : []).map(file => imageEvidence(file)));
    captures.push({ file: ref(path.join(logs, file)), available: capture?.available ?? null, observations: capture?.observations ?? null, error: capture?.error ?? null, screenshots, retained_images_verified: screenshots.length > 0 && screenshots.every(s => s.exists && s.png && s.width > 0 && s.height > 0) });
  }
  const externalPath = t.artifacts?.external_evaluation ?? path.join(results, t.id, 'external-evaluation.json');
  const external = await json(externalPath);
  const last = reviews.at(-1);
  const parsedIndices = correctionRoles.map(role => Number(role.split('-')[1]));
  return {
    fresh_distinct_role_sessions: check(phases.available && relevant.length > 0 && missingRoleSessions.length === 0 && relevant.every(s => s.thread_id && s.thread_started_event_ids.length === 1), ids.length === relevant.length && new Set(ids).size === ids.length && relevant.every(s => !s.thread_id_conflict), { role_sessions: relevant.map(s => ({ role: s.role, name: s.name, thread_id: s.thread_id, thread_started_event_ids: s.thread_started_event_ids })), observed_unique_threads: new Set(ids).size, missing_role_sessions: missingRoleSessions, phase_start_records: phaseStarts.length, role_session_count: relevant.length, interpretation: 'Unique thread.started IDs establish separate recorded Codex chats, not isolation of all filesystem/context inputs or API request counts.' }),
    maximum_two_corrections: check(phases.available && relevant.length > 0, correctionRoles.length <= 2 && parsedIndices.every(n => Number.isInteger(n) && n >= 1 && n <= 2), { review_roles: reviewRoles, correction_roles: correctionRoles, review_rounds: reviewRoles.length, correction_rounds: correctionRoles.length, correction_session_starts: relevant.filter(s => s.role.startsWith('correction-')).length, review_records: reviews.length }),
    actual_visual_capture_evidence: check(captures.length > 0, captures.every(c => c.available === true && c.retained_images_verified && Array.isArray(c.observations) && c.observations.length > 0), { captures, limitation: 'Retained PNGs and recorded browser observations, not a new browser run, screenshot aesthetic scoring, or proof of unrecorded interactions.' }),
    internal_reviews_vs_external: { status: last && external ? 'observed' : 'unverified', external_evaluation_file: ref(externalPath), internal_reviews: reviews, final_internal_accepted: last?.accepted ?? null, final_external_passed: typeof external?.passed === 'boolean' ? external.passed : null, acceptance_disagrees: typeof last?.accepted === 'boolean' && typeof external?.passed === 'boolean' ? last.accepted !== external.passed : null, final_external_checks: external ? { passed: external.passedChecks ?? null, total: external.totalChecks ?? external.total ?? null, failed: external.failed ?? null, checks: external.checks?.map(c => ({ name: c.name ?? c.id, passed: c.passed, error: c.error ?? null })) ?? null, screenshots: external.screenshots ?? null } : null, limitation: 'Internal reviews, deterministic external checks, and independent blind ratings are separate evidence; runtime success substitutes for none.' },
  };
}
const inventoryAt = new Date().toISOString();
const directories = (await readdir(results)).filter(n => /^(formal|reuse)-[ABC]-(original|skill|loom)-\d+$/.test(n)).sort();
const trials = [], excluded = [];
for (const id of directories) {
  const dir = path.join(results, id), t = await json(path.join(dir, 'trial.json'));
  if (!t) { excluded.push({ id, reason: 'No completed trial.json at inventory read; active/aborted attempts excluded.' }); continue; }
  if (!['real_model', 'real_model_reuse'].includes(t.execution_type)) { excluded.push({ id, reason: 'Not a formal/reuse real-model trial.' }); continue; }
  const logs = t.artifacts?.logs ?? path.join(dir, 'logs');
  let files = []; try { files = await readdir(logs); } catch (e) { readIssues.push({ file: ref(logs), error: String(e) }); }
  const phases = await jsonl(path.join(logs, 'phases.jsonl'));
  const orchestration = await jsonl(path.join(logs, 'orchestration.jsonl'));
  const sessions = await sessionInventory(t, logs, files, phases);
  const mechanism = t.case_id === 'A' ? await auditA(t, logs, sessions, orchestration) : t.case_id === 'B' ? await auditB(t, dir, phases, sessions) : await auditC(t, logs, files, phases, sessions);
  trials.push({ id, case_id: t.case_id, group_id: t.group_id, cohort: t.cohort ?? 'initial-baseline', execution_type: t.execution_type, agent_reported_success: typeof t.agent_reported?.agentReportedSuccess === 'boolean' ? t.agent_reported.agentReportedSuccess : null, sessions, mechanism });
}
const agentReports = [];
for (const executionType of ['real_model', 'real_model_reuse']) for (const caseID of ['A', 'B', 'C']) {
  const rows = trials.filter(t => t.execution_type === executionType && t.case_id === caseID);
  agentReports.push({ execution_type: executionType, case_id: caseID, n: rows.length, true: rows.filter(t => t.agent_reported_success === true).length, false: rows.filter(t => t.agent_reported_success === false).length, missing_or_nonboolean: rows.filter(t => t.agent_reported_success === null).length, by_group: Object.fromEntries(['original', 'skill', 'loom'].map(group => { const ss = rows.filter(t => t.group_id === group); return [group, { n: ss.length, true: ss.filter(t => t.agent_reported_success === true).length, false: ss.filter(t => t.agent_reported_success === false).length, missing_or_nonboolean: ss.filter(t => t.agent_reported_success === null).length }]; })) });
}
const threads = new Map();
for (const s of allSessions) if (s.thread_id) { const uses = threads.get(s.thread_id) ?? []; uses.push({ trial_id: s.trial_id, session: s.name }); threads.set(s.thread_id, uses); }
const duplicates = [...threads].filter(([, uses]) => uses.length > 1).map(([thread_id, uses]) => ({ thread_id, uses }));
const statusCounts = {};
for (const t of trials) for (const item of Object.values(t.mechanism)) statusCounts[item.status] = (statusCounts[item.status] ?? 0) + 1;
const summary = { completed_trial_records: trials.length, formal: trials.filter(t => t.execution_type === 'real_model').length, reuse: trials.filter(t => t.execution_type === 'real_model_reuse').length, session_records: allSessions.length, started_sessions: allSessions.filter(s => s.started_record).length, distinct_thread_ids: threads.size, sessions_with_identified_thread: allSessions.filter(s => s.thread_id).length, sessions_with_missing_or_conflicting_thread: allSessions.filter(s => !s.thread_id).map(s => ({ trial_id: s.trial_id, session: s.name, thread_ids: s.thread_ids })), duplicate_thread_ids: duplicates, mechanism_status_counts: statusCounts, actual_api_requests: null, new_model_calls: 0, new_browser_runs: 0 };
const report = { schema: 'intloom-v2-mechanism-verification/1', generated_at: new Date().toISOString(), inventory_at: inventoryAt, results_directory: results, summary, agent_reported_outcomes: agentReports, trials, excluded, source_sha256: sources, read_issues: readIssues, limitations: ['This audits retained observations and read-only current Git state. No code declarations are treated as execution evidence.', 'CLI session interval overlap is not simultaneous backend inference telemetry.', 'No restarted role sessions in the retained inventory does not establish universal exactly-once business effects.', 'Missing evidence is unverified; it is not automatically a mechanism or product failure.', 'Actual underlying model/API request count remains unknown.'] };
const label = s => ({ verified: '已验证', contradicted: '证据不支持', unverified: '未验证', observed: '已观测', not_applicable: '不适用' }[s] ?? '未验证');
const cell = v => String(v ?? '未测量').replaceAll('|', '\\|').replaceAll('\n', '<br>');
const table = (headers, rows) => '| ' + headers.join(' | ') + ' |\n| ' + headers.map(() => '---').join(' | ') + ' |\n' + rows.map(r => '| ' + r.map(cell).join(' | ') + ' |').join('\n') + '\n';
const md = ['# 机制执行证据核验', '', '只读快照时间：' + inventoryAt + '。读取 ' + summary.formal + ' 个正式完成记录和 ' + summary.reuse + ' 个复用完成记录；未完成和中止记录不混入。零新模型、零新浏览器。', '', '已识别 ' + summary.distinct_thread_ids + ' 个不同 thread ID，来自 ' + summary.session_records + ' 条会话记录；重复 ID ' + duplicates.length + ' 个，缺失或冲突 ' + summary.sessions_with_missing_or_conflicting_thread.length + ' 条。底层 API 请求数未测量。', '', '## A：真实并行与冲突', '', '时间重叠来自 started/meta 生命周期，不能推导服务端同时推理。独立克隆由已执行 git clone 回执核对工作目录；冲突由失败 merge 与实际 git diff --diff-filter=U 输出交叉验证。', '', table(['ID', '重叠毫秒', '独立 cwd', '独立 Git 克隆', '真实 unmerged paths'], trials.filter(t => t.case_id === 'A').map(t => { const m = t.mechanism; return [t.id, m.session_lifecycle_overlap.evidence.pairs.map(p => p.overlap_ms ?? '未测量').join(', ') + ' / ' + label(m.session_lifecycle_overlap.status), label(m.distinct_working_directories.status), label(m.independent_git_clones.status), label(m.actual_unmerged_paths.status) + ' / ' + (m.actual_unmerged_paths.evidence.conflict_record?.paths ?? []).join(', ')]; })), '## A：Agent 内容合并与父层 Git 收尾', '', 'Agent 合并文件内容；父 Harness 的 add/commit 回执和当前 workspace、copied artifact 的索引状态另行核对。Agent 自报 false 不自动等于专业失败，更不能把父层提交写成 Agent 自己完成。父命令回执没有墙钟时间，Git commit 只有秒精度：只报告与 integrator 完成时间一致，不能声称亚秒顺序已直接测量。', '', table(['ID', 'Agent 编辑 registry 且最终含两模块', '父层 add/commit', 'workspace / artifact 无 unmerged', 'Agent 自报'], trials.filter(t => t.case_id === 'A').map(t => { const m = t.mechanism; return [t.id, label(m.agent_registry_content_resolution.status), label(m.parent_git_transaction.status), m.final_unmerged_state.evidence.directories.map(d => d.kind + ':' + label(d.status)).join(' / '), t.agent_reported_success === null ? '缺失' : String(t.agent_reported_success)]; })), '## Agent 自报成功、失败与缺失分母', '', '这些是原始 Agent 自报字段的分布，独立于 runtime、内部评审和外部专业验收；0 个 true 可能是全部明确 false，不能解释为未测。', '', table(['类型', 'Case', 'n', 'true', 'false', '缺失或非布尔'], agentReports.map(r => [r.execution_type, r.case_id, r.n, r.true, r.false, r.missing_or_nonboolean])), '## B：实际中断和恢复', '', 'initializer/foundation 不重跑依据阶段开始/完成事件、session 文件与中断时间，而非 runtime 成功。Loom 另核对 start/resume/finished 同 Run ID 与已完成步骤快照。Original/Skill 的 skip_committed 数独立呈现，Loom 没有该事件不补造。', '', table(['ID', 'SIGKILL/stop-proof', '前两阶段未重跑', 'advanced 重试', '同 Run 续跑', '已完成步骤保留', 'initializer / foundation start,complete,skip'], trials.filter(t => t.case_id === 'B').map(t => { const m = t.mechanism, r = m.role_execution_counts.roles; return [t.id, label(m.real_SIGKILL_and_stop_proof.status), label(m.initializer_foundation_not_restarted.status), label(m.advanced_retried_after_interruption.status) + ' / ' + (m.advanced_retried_after_interruption.evidence.retry_sessions ?? '未测量'), label(m.loom_same_run_resumed.status), label(m.loom_precompleted_steps_retained.status), ['initializer', 'foundation'].map(role => role + ':' + [r[role].phase_starts, r[role].phase_completes, r[role].skip_committed].join(',')).join(' / ')]; })), '## C：独立会话、纠正和视觉证据', '', 'fresh 仅指不同 thread.started ID。PNG 存在及尺寸、browser observations、内部评审与最终外验分别保留；没有推定未记录的浏览器交互。不同验收口径出现差异如实报告，不互相覆盖。', '', table(['ID', 'fresh/不同 thread', 'review / correction 轮次', '最多两次纠正', '实际 visual capture', '最终内部 accepted / 外验 passed', '两种验收不同'], trials.filter(t => t.case_id === 'C').map(t => { const m = t.mechanism, f = m.fresh_distinct_role_sessions, c = m.maximum_two_corrections, a = m.internal_reviews_vs_external; return [t.id, label(f.status) + ' / ' + f.evidence.observed_unique_threads, c.evidence.review_rounds + '/' + c.evidence.correction_rounds, label(c.status), label(m.actual_visual_capture_evidence.status), String(a.final_internal_accepted) + '/' + String(a.final_external_passed), a.acceptance_disagrees === null ? '未测量' : a.acceptance_disagrees ? '是' : '否']; })), '## 未验证、证据不支持与边界', '', ...trials.flatMap(t => Object.entries(t.mechanism).filter(([, m]) => ['unverified', 'contradicted'].includes(m.status)).map(([name, m]) => '- ' + t.id + ' / ' + name + '：' + label(m.status) + '；详见 JSON evidence。')), '', '重复 thread ID：' + JSON.stringify(duplicates) + '。', '', '缺失或冲突 thread：' + JSON.stringify(summary.sessions_with_missing_or_conflicting_thread) + '。', '', '读取问题：' + JSON.stringify(readIssues) + '。', '', '所有输入 SHA256、逐会话 thread ID、阶段事件行号、命令回执、截图 SHA/尺寸与具体观测保留在 mechanism-verification.json。缺证据不会改判产品失败，也不会补造为已验证。此表没有验证所有业务副作用 exactly-once。', '', '复跑：node execution/verify-mechanisms.mjs；仅重写 audit/mechanism-verification.json 和 .md。', ''];
await mkdir(output, { recursive: true });
await writeFile(path.join(output, 'mechanism-verification.json'), JSON.stringify(report, null, 2) + '\n');
await writeFile(path.join(output, 'mechanism-verification.md'), md.join('\n'));
console.log(JSON.stringify(summary));
