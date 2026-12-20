import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { chmod, cp, lstat, mkdir, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const experiment = fileURLToPath(new URL('../', import.meta.url));
const repository = path.resolve(experiment, '../..');
const distribution = path.join(experiment, 'distribution');
const cli = path.join(repository, 'apps/cli/dist/bin.js');
const version = '1.0.0';
const buildStarted = Date.now();
const frameworkVersion = JSON.parse(await readFile(path.join(repository, 'packages/loom-sdk/package.json'), 'utf8')).version;
const sdkRequire = createRequire(path.join(repository, 'packages/loom-sdk/package.json'));
const definitions = [
  { id: 'A', slug: 'parallel-agent-engineering', title: 'Parallel query-engine engineering', description: 'Build and integrate a query engine with independent coding agents.' },
  { id: 'B', slug: 'long-running-agent', title: 'Persistent issue-tracker engineering', description: 'Build an issue tracker incrementally with persistent progress and resumable stages.' },
  { id: 'C', slug: 'planner-generator-evaluator', title: 'Capacity-planner product engineering', description: 'Plan, generate and evaluate an interactive weekly capacity-planning application.' },
];
const harnessFiles = ['agent.mjs', 'main.mjs', 'visual.mjs'];
if (!harnessFiles.includes('main.mjs')) throw new Error('harness/main.mjs must exist before packaging; no placeholder harness is distributed.');
const resources = [
  ...harnessFiles.map(name => ({ source: path.join(experiment, 'harness', name), name })),
  { source: path.join(experiment, 'evaluation/task-specifications.md'), name: 'task-specifications.md' },
  { source: path.join(experiment, 'evaluation/rubric.json'), name: 'rubric.json' },
];
const resourceHashes = [];
const evaluatorMetadata = JSON.parse(await readFile(path.join(experiment, 'evaluation/package.json'), 'utf8'));
const browserDependencies = evaluatorMetadata.dependencies;
for (const resource of resources) {
  const bytes = await readFile(resource.source);
  resourceHashes.push({ file: resource.name, size: bytes.byteLength, sha256: createHash('sha256').update(bytes).digest('hex') });
}
await mkdir(distribution, { recursive: true });
await mkdir(path.join(distribution, 'build-logs'), { recursive: true });

async function write(file, data) {
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file, data);
}

async function copyHarness(destination) {
  await rm(destination, { recursive: true, force: true });
  await mkdir(destination, { recursive: true });
  for (const resource of resources) await cp(resource.source, path.join(destination, resource.name));
}

const cliWrapper = `#!/usr/bin/env node
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
const args = process.argv.slice(2);
if (args.includes('--help') || !args.length) {
  console.log('Usage: node ${'ENTRY'} --input FILE [--phase initializer|foundation|advanced|hardening]');
  console.log('Input is JSON: caseId, absolute workspace, absolute logs, model, effort, gitCommits; optional taskText.');
  process.exit(args.includes('--help') ? 0 : 2);
}
const child = spawn(process.execPath, [fileURLToPath(new URL('../harness/main.mjs', import.meta.url)), ...args], { stdio: 'inherit' });
child.once('error', error => { console.error(error.message); process.exitCode = 1; });
child.once('close', (code, signal) => { process.exitCode = code ?? (signal ? 1 : 0); });
`;

function readme(definition, group) {
  const command = group === 'loom'
    ? 'intloom run ./node_modules/@professional-v2/' + definition.slug + '-loom --input-file input.json --work-dir /absolute/project --data-dir /absolute/kernel-data --json'
    : 'node ' + (group === 'original' ? 'bin' : 'scripts') + '/run.mjs --input input.json';
  return `# ${definition.title}

${definition.description}

This package includes the professional instructions, role coordination scripts and task requirements. It creates real software by invoking the locally available Codex CLI. Use a separate empty project directory for each independent task. Existing project state is reused only for intentional continuation.

## Requirements

- Node.js 26.13 or later within version 26, Git, and a working Codex CLI authenticated through your existing subscription.
- Permission to create project files and local experimental Git history when \`gitCommits\` is true.
${group === 'loom' ? '- A compatible IntLoom CLI/Kernel 0.6.0 installation. The supplied local framework archives support offline framework installation; third-party dependencies still need to be installed.\n' : ''}
No Anthropic API key or separately purchased model API is required. Model availability and subscription limits remain those of your Codex account. Generated products need no network at runtime.

## Use

Create \`input.json\`:

\`\`\`json
{
  "caseId": "${definition.id}",
  "workspace": "/absolute/project",
  "logs": "/absolute/logs",
  "model": "gpt-6.2-astra",
  "effort": "xhigh",
  "gitCommits": true
}
\`\`\`

Create the workspace and logs directories, then run:

\`\`\`sh
${command}
\`\`\`

${group === 'loom' ? 'The command returns a Run ID. Use `intloom result RUN_ID --data-dir /absolute/kernel-data --json` to read the final outcome; query again while it is not ready. Keep the data directory to retain history. A completed process does not prove professional acceptance.\n' : 'The runner waits for the harness. Standard output ends with a JSON summary; detailed prompts, agent events and progress are written to the selected logs directory.\n'}
Read the bundled task requirements for exact expected behavior. Supply optional \`taskText\` for an explicit task adaptation, keeping the capability interface stable. The selected model and effort may be changed without editing package source. Model output, runtime status and independent acceptance are separate facts.

## Results and continuation

The project directory contains the generated product, its own tests and user documentation. The logs directory contains execution evidence. These paths are user-selected and are not embedded in this package. No credentials are distributed.

${definition.id === 'B' ? 'The issue-tracker workflow has initializer, foundation, advanced and hardening stages. Persistent project progress is read on subsequent stages. ' + (group === 'loom' ? 'An eligible interrupted Workflow can be explicitly resumed through the IntLoom Run API/CLI; Kernel skips committed steps, while the bundled harness owns feature-level progress.' : 'The runner accepts `--phase initializer|foundation|advanced|hardening` for explicit stage execution; continue with the same workspace and logs directories.') + '\n' : 'A fresh task uses a new workspace. Do not copy another run\'s generated product or state into it.\n'}
${group === 'skill' ? '## Install as a Codex skill\n\nExtract the npm archive, then place the entire package directory under a discoverable skills directory using the name `' + definition.slug + '`. Keep `SKILL.md`, scripts, harness and references together. Invoke `$' + definition.slug + '` with the task input. Direct CLI use above is also supported. Archive installation and CLI execution do not by themselves prove automatic skill discovery; that is a separate host check.\n' : ''}
## Distribution

This is version ${version}, intended for local archive distribution in the independent V2 experiment. It is not publicly published. The Original edition is a Reconstructed Original Implementation based on studied engineering methods, not Anthropic's original executable harness.
`.replaceAll('\`', '`');
}

function skillText(definition) {
  return `---
name: ${definition.slug}
description: ${definition.description} Use when the user requests this professional engineering workflow or explicitly invokes this capability.
---

# ${definition.title}

Use the complete bundled harness to carry out this capability. Its scripts coordinate real coding sessions and persist their evidence; this skill is not limited to natural-language guidance.

Read [the public contract](references/contract.md) to prepare input. Read the relevant case in [task requirements](harness/task-specifications.md) when clarifying deliverables. The evaluator criteria are in [rubric](harness/rubric.json).

1. Resolve the user's project and log directories to absolute paths. Use caseId \`${definition.id}\`, the requested supported Codex model and effort, and the authorized Git-history setting.
2. Save input JSON and run \`node <skill-directory>/scripts/run.mjs --input <input-file>\`. Await the process and inspect its output. The script contains the professional coordination logic; do not replace real agent execution with fabricated results.
3. Present generated product paths, execution status and any unresolved failures. Do not equate a process exit or agent completion claim with independent professional acceptance.

${definition.id === 'B' ? 'For explicit continuation, reuse the workspace and logs and select `--phase initializer|foundation|advanced|hardening` as documented. Inspect persisted progress before choosing the next phase.\n' : 'For reuse on a new task, use a fresh workspace and optional taskText. Preserve the user\'s requested acceptance contract.\n'}
The package uses the current Codex subscription environment and does not grant permission for paid APIs, publication or changes outside the selected project. Actual automatic discovery depends on the host installation; direct script execution is also a supported consumption path.
`.replaceAll('\`', '`');
}

function adapterSource(definition) {
  const summary = definition.id === 'A'
    ? `z.object({ case_id: z.literal('A'), workspace: absolutePath, parallel_agents: z.number().int(), actual_conflict: z.boolean(), internal_acceptance: checkSchema })`
    : definition.id === 'B'
      ? `z.object({ case_id: z.literal('B'), workspace: absolutePath, phase: z.string(), completed_phases: z.array(z.string()), internal_acceptance: checkSchema.nullable() })`
      : `z.object({ case_id: z.literal('C'), workspace: absolutePath, iterations: z.number().int(), internal_acceptance: reviewSchema, evaluations: z.array(reviewSchema) })`;
  return `import { code } from '@intloom/loom-sdk';
import { isAbsolute, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';

const absolutePath = z.string().min(1).refine(isAbsolute, 'Expected an absolute filesystem path');
export const inputSchema = z.object({
  caseId: z.literal('${definition.id}'),
  workspace: absolutePath,
  logs: absolutePath,
  model: z.string().min(1).default('gpt-6.2-astra'),
  effort: z.enum(['low', 'medium', 'high', 'xhigh', 'max', 'ultra']).default('xhigh'),
  taskText: z.string().optional(),
  browserPath: absolutePath.optional(),
  smoke: z.boolean().optional(),
  gitCommits: z.boolean(),
});
const checkSchema = z.object({ passed: z.boolean(), exit_code: z.number().int() });
const reviewSchema = z.object({
  accepted: z.boolean(),
  scores: z.object({ professional: z.number().min(0).max(5).nullable(), visual: z.number().min(0).max(5).nullable(), usability: z.number().min(0).max(5).nullable() }),
  defects: z.array(z.object({ severity: z.enum(['critical', 'major', 'minor']), description: z.string(), evidence: z.string() })),
  requestedChanges: z.array(z.string()),
});
const summarySchema = ${summary};
const smokeSchema = z.object({ case_id: z.literal('${definition.id}'), execution_type: z.literal('real_model_smoke'), phase: z.string().nullable() });
const outputSchema = z.union([summarySchema, smokeSchema]);

export function invocation(phase?: 'initializer' | 'foundation' | 'advanced' | 'hardening') {
  return code({
    inputSchema,
    outputSchema,
    async fn(input, context) {
      context.signal.throwIfAborted();
      const inputFile = join(context.tempDir, 'harness-' + (phase ?? 'full') + '.input.json');
      await context.fs.write({ path: inputFile, content: JSON.stringify(input) });
      const script = fileURLToPath(new URL('../resources/harness/main.mjs', import.meta.url));
      const args = [script, '--input', inputFile];
      if (phase) args.push('--phase', phase);
      const receipt = await context.process.run({
        command: process.execPath,
        args,
        cwd: input.workspace,
        maxOutputBytes: 1024 * 1024,
      });
      if (receipt.status !== 'exited' || receipt.exitCode !== 0) {
        throw new Error('Professional harness failed (' + receipt.status + ', exit ' + receipt.exitCode + '); inspect ' + input.logs);
      }
      if (receipt.truncated) throw new Error('Professional harness result exceeded the process output limit');
      const finalLine = receipt.stdout.trim().split(/\\r?\\n/).at(-1);
      if (!finalLine) throw new Error('Professional harness returned no summary');
      return JSON.parse(finalLine);
    },
  });
}
`;
}

const packages = [];
for (const definition of definitions) {
  for (const group of ['original', 'skill', 'loom']) {
    const directory = path.join(experiment, 'cases', definition.slug, group);
    const name = '@professional-v2/' + definition.slug + '-' + group;
    await mkdir(directory, { recursive: true });
    await write(path.join(directory, 'README.md'), readme(definition, group));
    const metadata = {
      name, version, private: true, type: 'module', description: definition.description,
      engines: { node: '>=26.13.0 <27' },
    };
    if (definition.id === 'C') metadata.dependencies = { ...browserDependencies };
    if (group === 'loom') {
      metadata.dependencies = { ...metadata.dependencies, '@intloom/loom-sdk': frameworkVersion, zod: '4.6.7' };
      metadata.devDependencies = { '@intloom/cli': frameworkVersion, '@types/node': '26.6.6' };
      metadata.scripts = { check: 'intloom check .', build: 'intloom build .' };
      await write(path.join(directory, 'loom.yaml'), `schemaVersion: "0.6"\nname: ${definition.title}\ndescription: ${definition.description}\nentry: ./src/main.ts\nrequireWorkDir: true\nresources:\n  - ./resources/harness\n`);
      await write(path.join(directory, 'src/adapter.ts'), adapterSource(definition));
      const entry = definition.id === 'B'
        ? `import { workflow } from '@intloom/loom-sdk';\nimport { inputSchema, invocation } from './adapter.js';\n\nexport default workflow(inputSchema)\n  .step('initializer', { exec: invocation('initializer'), input: { transform: (_, step) => step.input } })\n  .step('foundation', { exec: invocation('foundation'), input: { transform: (_, step) => step.input } })\n  .step('advanced', { exec: invocation('advanced'), input: { transform: (_, step) => step.input } })\n  .step('hardening', { exec: invocation('hardening'), input: { transform: (_, step) => step.input } })\n  .build();\n`
        : `import { invocation } from './adapter.js';\nexport { inputSchema } from './adapter.js';\nexport default invocation();\n`;
      await write(path.join(directory, 'src/main.ts'), entry);
      await copyHarness(path.join(directory, 'resources/harness'));
      const modules = path.join(directory, 'node_modules');
      try {
        if ((await lstat(modules)).isSymbolicLink()) await rm(modules);
      } catch (error) {
        if (error.code !== 'ENOENT') throw error;
      }
      await mkdir(path.join(modules, '@intloom'), { recursive: true });
      const developmentDependencies = {
        '@intloom/loom-sdk': path.join(repository, 'packages/loom-sdk'),
        '@intloom/cli': path.join(repository, 'apps/cli'),
        zod: path.dirname(sdkRequire.resolve('zod/package.json')),
      };
      for (const [dependency, target] of Object.entries(developmentDependencies)) {
        const link = path.join(modules, dependency);
        try { await lstat(link); } catch (error) {
          if (error.code !== 'ENOENT') throw error;
          await symlink(target, link, 'dir');
        }
      }
    } else {
      const entry = group === 'original' ? 'bin/run.mjs' : 'scripts/run.mjs';
      metadata.bin = { ['professional-v2-' + definition.id.toLowerCase() + '-' + group]: entry };
      metadata.files = [group === 'original' ? 'bin' : 'scripts', 'harness', 'README.md', ...(group === 'skill' ? ['SKILL.md', 'references'] : [])];
      await write(path.join(directory, entry), cliWrapper.replace('ENTRY', entry));
      await chmod(path.join(directory, entry), 0o755);
      await copyHarness(path.join(directory, 'harness'));
      if (group === 'skill') {
        await write(path.join(directory, 'SKILL.md'), skillText(definition));
        await write(path.join(directory, 'references/contract.md'), `# Public input and execution contract\n\nSupply a JSON object with caseId "${definition.id}", absolute workspace and logs paths, model, effort and gitCommits. Optional taskText supplies an explicit task adaptation. The workspace must be isolated from other experiment groups.\n\nUse the entire skill directory after installation, not only SKILL.md. Run scripts/run.mjs with --input FILE; ${definition.id === 'B' ? 'optional --phase selects initializer, foundation, advanced or hardening. ' : ''}The same executable professional harness is included in all three controlled packaging groups.\n\nREADME.md provides prerequisites, installation and consumption. harness/task-specifications.md owns the task contract; harness/rubric.json owns shared quality criteria. No external evaluator source or private test data is included.\n`);
      }
    }
    await write(path.join(directory, 'package.json'), JSON.stringify(metadata, null, 2) + '\n');
    packages.push({ caseId: definition.id, group, name, version, directory, packedDirectory: group === 'loom' ? path.join(directory, 'dist') : directory });
  }
}

if (process.argv.includes('--prepare-only')) {
  await write(path.join(distribution, 'prepared.json'), JSON.stringify({ version, resourceHashes, packages }, null, 2) + '\n');
  console.log(JSON.stringify({ status: 'prepared', packages: packages.length }));
  process.exit(0);
}

const inventory = [];
for (const pkg of packages) {
  const packageStarted = Date.now();
  if (pkg.group === 'loom') {
    for (const command of ['check', 'build']) {
      let output;
      try {
        output = execFileSync(process.execPath, [cli, command, pkg.directory, '--json'], { cwd: repository, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
      } catch (error) {
        await write(path.join(distribution, 'build-logs', buildStarted + '-' + pkg.caseId + '-' + command + '.json'), String(error.stdout ?? '') + '\n' + String(error.stderr ?? ''));
        throw error;
      }
      await write(path.join(distribution, 'build-logs', buildStarted + '-' + pkg.caseId + '-' + command + '.json'), output);
      const report = JSON.parse(output);
      if (report.ok === false) throw new Error('Compiler rejected ' + pkg.name);
    }
  } else {
    const entry = pkg.group === 'original' ? 'bin/run.mjs' : 'scripts/run.mjs';
    execFileSync(process.execPath, [path.join(pkg.directory, entry), '--help'], { cwd: pkg.directory, stdio: 'pipe' });
  }
  const packed = JSON.parse(execFileSync('npm', ['pack', '--json', '--ignore-scripts', '--pack-destination', distribution], { cwd: pkg.packedDirectory, encoding: 'utf8' }))[0];
  const file = path.join(distribution, packed.filename);
  inventory.push({ ...pkg, file: packed.filename, sha256: createHash('sha256').update(await readFile(file)).digest('hex'), bytes: packed.size, unpackedBytes: packed.unpackedSize, files: packed.files, bundled: packed.bundled, resourceHashes, checkBuildPackDurationMs: Date.now() - packageStarted });
  console.log(JSON.stringify({ caseId: pkg.caseId, group: pkg.group, archive: packed.filename, bytes: packed.size }));
}

const frameworkDirectory = path.join(distribution, 'framework');
await mkdir(frameworkDirectory, { recursive: true });
const framework = [];
for (const relative of ['packages/loom-sdk', 'packages/compiler', 'packages/kernel', 'apps/cli']) {
  const directory = path.join(repository, relative);
  const metadata = JSON.parse(await readFile(path.join(directory, 'package.json'), 'utf8'));
  const file = metadata.name.replace('@', '').replace('/', '-') + '-' + metadata.version + '.tgz';
  const archive = path.join(frameworkDirectory, file);
  execFileSync('bun', ['--no-env-file', 'pm', 'pack', '--ignore-scripts', '--quiet', '--filename', archive], { cwd: directory, stdio: 'pipe' });
  const bytes = await readFile(archive);
  framework.push({ name: metadata.name, version: metadata.version, file: 'framework/' + file, bytes: bytes.byteLength, sha256: createHash('sha256').update(bytes).digest('hex') });
}
await write(path.join(distribution, 'inventory.json'), JSON.stringify({ createdAt: new Date().toISOString(), method: 'npm pack --ignore-scripts for capabilities; repository-standard bun pm pack for framework workspace dependency normalization', version, packages: inventory, framework, resourceHashes, buildAndPackDurationMs: Date.now() - buildStarted, modelRunsDuringPackaging: 0, independentConsumerExecution: 'not performed by this build script' }, null, 2) + '\n');
console.log(JSON.stringify({ status: 'built-and-packed', capabilities: inventory.length, framework: framework.length, modelRuns: 0 }));
