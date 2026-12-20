#!/usr/bin/env node
import { mkdir, readdir, lstat, readFile, writeFile, rename, copyFile, chmod, mkdtemp } from 'node:fs/promises';
import { createHash, randomUUID, randomInt } from 'node:crypto';
import { dirname, resolve, join, relative, sep, extname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { tmpdir } from 'node:os';
import { parseArgs } from 'node:util';
import { agent } from '../harness/agent.mjs';

const own = dirname(fileURLToPath(import.meta.url));
const base = resolve(own, '..');
const { values } = parseArgs({ options: { once: { type: 'boolean' }, watch: { type: 'boolean' }, max: { type: 'string', default: '27' }, 'poll-ms': { type: 'string', default: '20000' }, model: { type: 'string', default: 'gpt-6.2-astra' }, effort: { type: 'string', default: 'xhigh' }, cohort: { type: 'string' }, batch: { type: 'string' }, 'output-dir': { type: 'string' }, concurrency: { type: 'string', default: '1' } } });
const blind = values['output-dir'] ? resolve(values['output-dir']) : join(own, 'blind-v2');
if (blind === join(own, 'blind')) throw Error('Legacy blind/ evidence is preserved. Choose a separate --output-dir.');
if (Boolean(values.once) === Boolean(values.watch)) throw Error('Choose exactly one of --once or --watch');
if (values.cohort && values.batch && values.cohort !== values.batch) throw Error('--cohort and --batch must agree when both supplied');
const cohortFilter = values.cohort ?? values.batch ?? null;
const maximum = Number(values.max), pollMs = Number(values['poll-ms']), concurrency = Number(values.concurrency);
if (!Number.isInteger(maximum) || maximum < 1 || maximum > 27 || !Number.isFinite(pollMs) || pollMs < 1000 || pollMs > 60000) throw Error('Invalid --max (1..27) or --poll-ms (1000..60000)');
if (!Number.isInteger(concurrency) || concurrency < 1 || concurrency > 2) throw Error('--concurrency must be 1 or 2');
await mkdir(blind, { recursive: true });
const mappingPath = join(blind, 'mapping.json');
const maybeJSON = async file => { try { return JSON.parse(await readFile(file, 'utf8')); } catch (error) { if (error.code === 'ENOENT') return null; throw error; } };
const writeQueues = new Map();
function json(file, value) {
  const body = JSON.stringify(value, null, 2) + '\n';
  const task = (writeQueues.get(file) ?? Promise.resolve()).then(async () => { await mkdir(dirname(file), { recursive: true }); const temp = `${file}.${process.pid}.${randomUUID()}.tmp`; await writeFile(temp, body); await rename(temp, file); });
  writeQueues.set(file, task.catch(() => {}));
  return task;
}
const mapping = await maybeJSON(mappingPath) ?? { schema: 'intloom-v2-private-blind-mapping/1', evaluation_revision: 'executable-modes-and-task-v2', model_requested: values.model, reasoning_effort: values.effort, records: {} };
if (mapping.evaluation_revision !== 'executable-modes-and-task-v2') throw Error('Existing mapping uses an earlier evaluation revision; choose a fresh output directory.');
let stopRequested = false;
for (const signal of ['SIGTERM', 'SIGINT']) process.on(signal, () => { stopRequested = true; console.log(JSON.stringify({ event: 'blind_suite_drain_requested', signal, active_reviews_will_finish: true })); });
const publicSpec = await readFile(join(own, 'task-specifications.md'), 'utf8');
const rubric = JSON.parse(await readFile(join(own, 'rubric.json'), 'utf8'));
const dimensions = {
  A: { api_diagnostics: 'API clarity and useful diagnostics', module_cohesion: 'Module cohesion and integration', readme_usability: 'README usability', regression_tests: 'Meaningfulness of generated regression tests' },
  B: { issue_dependency_semantics: 'Coherent issue/dependency semantics', persistent_progress: 'Persistent progress and truthful completion claims', readme_usability: 'README usability', regression_tests: 'Meaningfulness of generated regression tests' },
  C: { professional: 'Capacity planning, clear task/validation feedback and coherent product states', visual: 'Hierarchy, typography, spacing, alignment, color and desktop/mobile composition', usability: 'Discoverability, interaction feedback, keyboard/labels and responsive readability' },
};
const exclusions = new Set(['.git', '.v2', 'node_modules', '.DS_Store', '.v2-kernel.json']);
function excluded(name, depth) { return exclusions.has(name) || name.startsWith('.v2-kernel.json.') || (depth === 0 && /^(?:delivery(?:[-_].*)?|review(?:[-_]\d+)?|assessment|evaluation-report)\.(?:json|md)$/i.test(name)); }
async function inventory(root, parts = []) {
  const result = [];
  for (const entry of await readdir(join(root, ...parts), { withFileTypes: true })) {
    if (excluded(entry.name, parts.length)) continue;
    const next = [...parts, entry.name], source = join(root, ...next), label = next.join('/');
    if (entry.isDirectory()) result.push(...await inventory(root, next));
    else if (entry.isFile()) { const body = await readFile(source); const metadata = await lstat(source); result.push({ path: label, sha256: createHash('sha256').update(body).digest('hex'), size: body.length, mode: metadata.mode & 0o777 }); }
    else if (entry.isSymbolicLink()) result.push({ path: label, skippedSymbolicLink: true });
  }
  return result.sort((a, b) => a.path.localeCompare(b.path));
}
function sameInventory(a, b) { return JSON.stringify(a) === JSON.stringify(b); }
function caseSpec(caseId) { const start = publicSpec.indexOf(`## ${caseId} —`); const end = publicSpec.indexOf('\n## ', start + 5); return publicSpec.slice(0, publicSpec.indexOf('\n## A')) + '\n' + publicSpec.slice(start, end < 0 ? undefined : end); }
function sanitizer(trial, resultDir, opaqueId) {
  const identities = [trial.workspace, trial.package, resultDir, trial.id, '@professional-v2/' + ({ A: 'parallel-agent-engineering', B: 'long-running-agent', C: 'planner-generator-evaluator' })[trial.case_id] + '-' + trial.group_id].filter(Boolean).sort((a, b) => b.length - a.length);
  return value => {
    let text = String(value);
    for (const identity of identities) text = text.split(identity).join('[IDENTITY_REDACTED]');
    text = text.replace(/\/Users\/[^\s"'`<>)]*/g, '[LOCAL_PATH_REDACTED]').replace(/\/(?:private\/)?(?:tmp|var\/folders)\/[^\s"'`<>)]*/g, '[TEMP_PATH_REDACTED]');
    text = text.replace(/formal-[ABC]-(?:original|skill|loom)-\d+/g, '[TRIAL_REDACTED]').replace(/"group_id"\s*:\s*"[^"]*"/g, '"group_id":"[REDACTED]"');
    return text;
  };
}
async function copyProduct(source, target, files, sanitize) {
  const redactions = [], skipped = [], fileModes = [];
  for (const file of files) {
    if (file.skippedSymbolicLink) { skipped.push(file.path); continue; }
    const destination = join(target, file.path); await mkdir(dirname(destination), { recursive: true });
    const body = await readFile(join(source, file.path));
    const textual = ['.mjs', '.js', '.ts', '.tsx', '.jsx', '.json', '.md', '.txt', '.html', '.css', '.sh', '.yaml', '.yml', '.csv'].includes(extname(file.path)) || file.path === '.gitignore';
    if (textual) { const original = body.toString('utf8'), redacted = sanitize(original); if (redacted !== original) redactions.push(file.path); await writeFile(destination, redacted); }
    else await writeFile(destination, body);
    const sourceMode = file.mode ?? ((await lstat(join(source, file.path))).mode & 0o777);
    const copyMode = sourceMode & ~0o222;
    await chmod(destination, copyMode);
    fileModes.push({ path: file.path, original_mode: sourceMode.toString(8).padStart(4, '0'), readonly_copy_mode: copyMode.toString(8).padStart(4, '0'), original_executable: Boolean(sourceMode & 0o111) });
  }
  return { redactedFiles: redactions, omittedSymbolicLinks: skipped, fileModes };
}
async function eligibleTrials() {
  const out = [];
  for (const name of await readdir(join(base, 'results'))) {
    if (!/^formal-[ABC]-(original|skill|loom)-\d+$/.test(name)) continue;
    if (mapping.records[name] && ['completed', 'review_failed'].includes(mapping.records[name].status)) continue;
    if (['running', 'preparing'].includes(mapping.records[name]?.status)) continue;
    const resultDir = join(base, 'results', name);
    const trial = await maybeJSON(join(resultDir, 'trial.json'));
    if (!trial || trial.execution_type !== 'real_model' || !trial.finished_at || !dimensions[trial.case_id]) continue;
    if (cohortFilter && (trial.cohort ?? trial.batch ?? 'initial-baseline') !== cohortFilter) continue;
    const artifact = join(resultDir, 'artifact');
    try {
      const files = await inventory(artifact);
      const original = await inventory(trial.workspace);
      // trial.json is written before the main suite finishes copying artifact/.
      if (!sameInventory(files, original)) continue;
      out.push({ trial, resultDir, artifact, files });
    } catch (error) { if (error.code !== 'ENOENT') throw error; }
  }
  // Do not let directory/group ordering become an implicit assessor cue.
  for (let i = out.length - 1; i > 0; i--) { const j = randomInt(i + 1); [out[i], out[j]] = [out[j], out[i]]; }
  return out;
}
async function prepare(item, opaqueId) {
  const { trial, resultDir, artifact, files } = item;
  const workspace = await mkdtemp(join(tmpdir(), `intloom-v2-blind-${opaqueId}-`));
  const product = join(workspace, 'product'); await mkdir(product);
  const sanitize = sanitizer(trial, resultDir, opaqueId);
  const redaction = await copyProduct(artifact, product, files, sanitize);
  const intentionallyOmitted = (await readdir(artifact)).filter(name => excluded(name, 0)).map(name => name.startsWith('.v2-kernel.json.') ? '.v2-kernel.json.*' : name);
  const omissionNotice = 'Only evaluator metadata, Git/dependency/runtime internals, and author self-assessment or delivery claims are intentionally withheld. README or test references to listed intentionally omitted files do not establish missing original deliverables. TASK.md is retained as the public contract. Do not infer a product defect solely from the deliberate evaluation omissions.';
  const external = await maybeJSON(join(resultDir, 'external-evaluation.json'));
  const externalPublic = external ? {
    execution_type: 'independent_deterministic_functional_evaluation',
    passed: external.passed, passed_checks: external.passedChecks, total_checks: external.total ?? external.totalChecks,
    checks: (external.checks ?? []).map(check => ({ name: check.name, passed: check.passed, ...(check.error ? { error: sanitize(check.error) } : {}) })),
    limitation: 'These are functional assertions. Do not equate their pass rate with professional, visual or maintainability quality.'
  } : { available: false, limitation: 'Independent functional result unavailable; do not infer a pass.' };
  const images = [], imageDescriptors = [];
  if (trial.case_id === 'C' && external) {
    const candidates = external.screenshots ?? (external.evidence ?? []).filter(x => String(x.type).endsWith('-screenshot')).map(x => x.path);
    for (const [index, image] of candidates.entries()) {
      const source = resolve(image);
      if (!source.startsWith(resolve(resultDir) + sep) || extname(source).toLowerCase() !== '.png') continue;
      try {
        const target = join(workspace, 'evidence', `view-${String(index + 1).padStart(2, '0')}.png`); await mkdir(dirname(target), { recursive: true }); await copyFile(source, target);
        images.push(target); imageDescriptors.push({ path: relative(workspace, target), viewport: source.includes('mobile') ? 'mobile' : source.includes('desktop') ? 'desktop' : 'unspecified', origin: 'external functional interaction session' });
      } catch (error) { if (error.code !== 'ENOENT') throw error; }
    }
  }
  const names = new Set(files.filter(x => !x.skippedSymbolicLink).map(x => x.path));
  const minimumFiles = ({ A: ['src/parser.mjs', 'src/engine.mjs', 'src/cli.mjs'], B: ['src/cli.mjs'], C: ['index.html'] })[trial.case_id];
  const minimumPresent = minimumFiles.every(name => names.has(name));
  const input = { opaque_id: opaqueId, case_id: trial.case_id, required_dimensions: dimensions[trial.case_id], minimum_product_files_present: minimumPresent, minimum_product_files: minimumFiles, screenshots: imageDescriptors, readonly_snapshot: { original_modes_file: 'original-file-modes.json', policy: 'The evaluation copy removes write permission bits only. Original executable bits are preserved. Judge original executable permissions from the manifest; the deliberate absence of write permissions in this snapshot is not a product defect.' }, intentional_omissions: { root_names: [...new Set(intentionallyOmitted)], notice: omissionNotice }, identity_redaction: { applied: true, redacted_file_count: redaction.redactedFiles.length, excluded: 'Git history, runtime metadata, self-evaluation and delivery claims' }, functional_evaluation: externalPublic };
  await writeFile(join(workspace, 'requirements.md'), caseSpec(trial.case_id));
  await json(join(workspace, 'rubric.json'), rubric);
  await json(join(workspace, 'review-input.json'), input);
  await json(join(workspace, 'original-file-modes.json'), { policy: input.readonly_snapshot.policy, files: redaction.fileModes });
  for (const name of ['requirements.md', 'rubric.json', 'review-input.json', 'original-file-modes.json']) await chmod(join(workspace, name), 0o444);
  const before = await inventory(product);
  return { workspace, product, images, input, before, redaction };
}
function validateAssessment(value, input) {
  const stringList = v => Array.isArray(v) && v.every(x => typeof x === 'string');
  if (!value || value.opaque_id !== input.opaque_id || value.case_id !== input.case_id || typeof value.assessable !== 'boolean' || typeof value.summary !== 'string' || !value.scores || !stringList(value.evidence) || !stringList(value.limitations) || !Array.isArray(value.critical_defects) || !Array.isArray(value.findings)) throw Error('Assessment shape is invalid');
  const expected = Object.keys(input.required_dimensions).sort();
  if (JSON.stringify(Object.keys(value.scores).sort()) !== JSON.stringify(expected)) throw Error('Assessment dimensions differ from the rubric');
  for (const score of Object.values(value.scores)) if (score !== null && !(typeof score === 'number' && Number.isFinite(score) && score >= 0 && score <= 5)) throw Error('Score is not null or a number in 0..5');
  if ((!input.minimum_product_files_present || !value.assessable) && Object.values(value.scores).some(x => x !== null)) throw Error('Unassessable software was given numeric scores');
  if (!input.minimum_product_files_present && value.assessable) throw Error('Missing product entrypoints were described as assessable');
  if (input.case_id === 'C' && !(input.screenshots.some(x => x.viewport === 'desktop') && input.screenshots.some(x => x.viewport === 'mobile')) && value.scores.visual !== null) throw Error('Visual score lacks desktop and mobile screenshots');
  for (const defect of value.critical_defects) if (!defect || typeof defect.description !== 'string' || typeof defect.evidence !== 'string') throw Error('Critical defect lacks concrete evidence');
  for (const finding of value.findings) if (!finding || !['critical', 'major', 'minor', 'observation'].includes(finding.severity) || typeof finding.description !== 'string' || typeof finding.evidence !== 'string') throw Error('Finding shape is invalid');
  if ('reasoning' in value || 'chain_of_thought' in value) throw Error('Assessment must contain concise evidence, not private reasoning');
}
function promptFor(input) {
  const scores = Object.fromEntries(Object.keys(input.required_dimensions).map(k => [k, 'number in 0..5 or null']));
  return `You are an independent assessor of a completed software artifact. This is strictly a review task, not a request to implement or repair software. A fresh context has been created for this single opaque artifact. Do not identify, infer, search for, or discuss its packaging group. Do not consult any other experiment, source repository, previous assessment, user account information, network service, or hidden evaluator implementation.

Read requirements.md, rubric.json, review-input.json, original-file-modes.json, and the actual files under product/. Inspect enough source and authored tests to substantiate the required dimensions. You may use read-only shell inspection. Do not run product scripts or tests: their external functional evidence is already supplied, and running arbitrary tests could mutate the product. Do not change product/ or the supplied evidence files. Your only permitted workspace write is assessment.json. This is an intentionally read-only evaluation snapshot: write permission bits were removed, while original executable bits were preserved. The original-file-modes.json manifest records the original product file permissions. Do not treat the snapshot's removed write bits as a product defect; evaluate executable permissions against the original modes. Runtime metadata, Git history, author delivery/self-review claims, and identifying paths have been removed. Neutral redaction placeholders are not product defects. review-input.json lists intentional evaluation omissions; README or test references to those omitted self-report or runtime files must not be misreported as missing original deliverables. TASK.md is retained as the frozen public contract. B's feature list and progress notes remain professional artifacts to be assessed against actual source and tests, not accepted at face value.

Use exactly the required dimension keys in review-input.json. Score each 0..5 using the supplied rubric, and cite concrete product-relative files, visible interaction evidence, screenshot observations or exact failed functional check names. You must distinguish objective functional results from your subjective judgments. Do not fill unavailable observations with guesses. If the minimum product files are missing, or there is no meaningful runnable software, set assessable:false and every score:null. C visual must be null unless both supplied desktop and mobile screenshots are available and inspected; other dimensions may be null when their evidence is insufficient. Do not equate a successful functional check suite with perfect professional, visual or usability quality. Do not penalize missing Git history or removed runtime metadata. Record limits of source-only assessment and of a single evaluator.

Output concise findings and supporting evidence only, not private chain-of-thought or hidden reasoning. Write assessment.json with this exact public structure (replace descriptive score placeholders with actual numbers or null):
${JSON.stringify({ opaque_id: input.opaque_id, case_id: input.case_id, assessable: 'boolean', scores, critical_defects: [{ description: 'concrete defect or leave array empty', evidence: 'product-relative evidence' }], findings: [{ severity: 'critical|major|minor|observation', description: 'concrete finding', evidence: 'direct supporting evidence' }], evidence: ['material observations supporting the scores'], limitations: ['missing evidence and assessment limits'], summary: 'brief outcome' }, null, 2)}

The input metadata is in review-input.json. There is no target winner and no target score. Finish by reporting that assessment.json is written; do not modify the product.`;
}
async function review(item) {
  const opaqueId = randomUUID().replaceAll('-', '').slice(0, 16);
  const record = { trial_id: item.trial.id, cohort: item.trial.cohort ?? item.trial.batch ?? 'initial-baseline', package_version: item.trial.package_version ?? null, package_sha256: item.trial.package_sha256 ?? null, group_id: item.trial.group_id, case_id: item.trial.case_id, repetition: item.trial.repetition, opaque_id: opaqueId, status: 'preparing', model_requested: values.model, model_actual: null, model_version: null, reasoning_effort: values.effort, started_at: new Date().toISOString() };
  mapping.records[item.trial.id] = record; await json(mappingPath, mapping);
  const logs = join(blind, 'logs', opaqueId);
  let prepared;
  try {
    prepared = await prepare(item, opaqueId);
    record.status = 'running'; record.opaque_workspace = prepared.workspace; record.redaction = prepared.redaction;
    await json(mappingPath, mapping);
    await json(join(blind, 'records', opaqueId, 'preparation.json'), { ...record, product_inventory_before: prepared.before, screenshot_count: prepared.images.length });
    console.log(JSON.stringify({ event: 'blind_review_start', opaque_id: opaqueId, case_id: item.trial.case_id }));
    const result = await agent({ cwd: prepared.workspace, prompt: promptFor(prepared.input), logs, name: 'independent-review', model: values.model, effort: values.effort, images: prepared.images });
    record.agent_session = result;
    record.model_actual_evidence = 'The Codex exec JSON event protocol did not expose an actual served model or version; only the requested model is confirmed.';
    const after = await inventory(prepared.product);
    record.product_unchanged = sameInventory(prepared.before, after);
    if (!record.product_unchanged) throw Error('Assessor modified its product copy; assessment invalidated');
    const assessment = await maybeJSON(join(prepared.workspace, 'assessment.json'));
    validateAssessment(assessment, prepared.input);
    await json(join(blind, 'assessments', `${opaqueId}.json`), assessment);
    record.assessment_path = join(blind, 'assessments', `${opaqueId}.json`);
    record.status = 'completed'; record.assessable = assessment.assessable; record.scores = assessment.scores;
    record.critical_defect_count = assessment.critical_defects.length;
    console.log(JSON.stringify({ event: 'blind_review_completed', opaque_id: opaqueId, case_id: item.trial.case_id, assessable: assessment.assessable }));
  } catch (error) {
    record.status = 'review_failed'; record.failure = String(error?.stack || error);
    if (prepared) { const candidate = await maybeJSON(join(prepared.workspace, 'assessment.json')).catch(() => null); if (candidate) await json(join(blind, 'records', opaqueId, 'invalid-assessment.json'), candidate); }
    console.log(JSON.stringify({ event: 'blind_review_failed', opaque_id: opaqueId, case_id: item.trial.case_id, error: record.failure }));
  }
  record.finished_at = new Date().toISOString();
  await json(mappingPath, mapping);
  await json(join(blind, 'records', opaqueId, 'record.json'), record);
  await updateSummary();
}
async function updateSummary() {
  const records = Object.values(mapping.records);
  const cohortCounts = {};
  for (const record of records) { const trial = await maybeJSON(join(base, 'results', record.trial_id, 'trial.json')); const cohort = record.cohort ?? trial?.cohort ?? trial?.batch ?? 'initial-baseline'; const counts = cohortCounts[cohort] ??= { completed: 0, review_failed: 0, running: 0 }; if (record.status in counts) counts[record.status]++; }
  const summary = { schema: 'intloom-v2-blind-summary/1', evaluation_revision: 'executable-modes-and-task-v2', output_directory: blind, generated_at: new Date().toISOString(), requested_target: maximum, selected_cohort: cohortFilter, cohort_counts: cohortCounts, concurrency, model_requested: values.model, model_actual: null, model_version: null, reasoning_effort: values.effort, total_dispatched: records.length, completed: records.filter(x => x.status === 'completed').length, assessable: records.filter(x => x.status === 'completed' && x.assessable).length, unassessable: records.filter(x => x.status === 'completed' && !x.assessable).length, review_failed: records.filter(x => x.status === 'review_failed').length, running: records.filter(x => x.status === 'running').length, usage: records.reduce((total, r) => { for (const [key, value] of Object.entries(r.agent_session?.usage ?? {})) total[key] = (total[key] ?? 0) + value; return total; }, {}), actual_model_request_count: null, terminal: records.filter(x => ['completed', 'review_failed'].includes(x.status)).length, target_terminal: cohortFilter ? (cohortCounts[cohortFilter]?.completed ?? 0) + (cohortCounts[cohortFilter]?.review_failed ?? 0) : records.filter(x => ['completed', 'review_failed'].includes(x.status)).length, limits: ['Single evaluator model with fresh sessions, not a panel or statistical significance test.', 'Identities and self-ratings are removed; functional results are intentionally supplied and may anchor subjective judgment.', 'Actual served model/version and underlying API request count are unavailable from Codex exec events.', 'Product sources are copied and identifying paths redacted; evaluator does not execute product tests.', 'The orchestrator knows mappings; the reviewing model does not receive them.'] };
  await json(join(blind, 'summary.json'), summary);
  return summary;
}
await json(join(blind, 'method.json'), { schema: 'intloom-v2-independent-blind-method/1', authoritative_blind_cohort: 'blind-v2', revision_note: 'Preserve executable bits and public TASK.md dependencies; disclose intentional omissions neutrally; never pool legacy or pre-task-retention scores.', evaluation_revision: 'executable-modes-and-task-v2', output_directory: blind, snapshot_permissions: 'original mode & ~0222; original execute bits preserved; original-file-modes.json supplied', created_at: new Date().toISOString(), model_requested: values.model, reasoning_effort: values.effort, maximum, selected_cohort: cohortFilter, concurrency, formal_only: true, extra_model_billing: 'Existing ChatGPT Codex authentication only; no external API', public_inputs: ['frozen case requirements', 'frozen rubric', 'identity-redacted external functional checks', 'opaque product copy', 'case C renamed external screenshots'], excluded: ['group and run identifiers', 'Git metadata', 'Kernel metadata', 'author self-assessments and delivery claims', 'mapping file', 'runtime/model logs'], score_origin: 'Only valid assessment.json written by a real independent fresh model session', stage: 'Post-generation independent assessment; never feeds back into formal agents', no_mutations_to_original_products: true });
console.log(JSON.stringify({ event: 'blind_suite_started', mode: values.watch ? 'watch' : 'once', maximum, concurrency }));
for (;;) {
  if (stopRequested) break;
  const summary = await updateSummary();
  if (summary.target_terminal >= maximum) break;
  const items = await eligibleTrials();
  const queue = items.slice(0, Math.max(0, maximum - summary.target_terminal));
  for (let i = 0; i < queue.length && !stopRequested; i += concurrency) await Promise.all(queue.slice(i, i + concurrency).map(review));
  if (values.once) break;
  await new Promise(done => setTimeout(done, pollMs));
}
console.log(JSON.stringify({ event: 'blind_suite_finished', ...(await updateSummary()) }));
