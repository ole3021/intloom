import { readdir, readFile, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
const audit = fileURLToPath(new URL('.', import.meta.url)), base = path.resolve(audit, '..'), repository = path.resolve(base, '../..');
const startedAt = new Date().toISOString();
const excludedDirectories = new Set(['node_modules', '.git', '.codex', '.credentials', 'artifact', 'artifacts', 'work', 'project', 'dist', 'verification-extracted']);
const excludedNames = /^(?:auth|credentials?|secrets?|\.env)(?:[.\-_]|$)/i;
const candidates = [], excludedCredentialNames = [];
async function walk(directory) {
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const absolute = path.join(directory, entry.name), relative = path.relative(base, absolute);
    if (entry.isSymbolicLink()) continue;
    if (entry.isDirectory()) { if (!excludedDirectories.has(entry.name)) await walk(absolute); continue; }
    if (!entry.isFile()) continue;
    const logFile = relative.split(path.sep).includes('logs') && /\.(?:json|jsonl|txt|log|stdout|stderr)$/.test(entry.name);
    const namedLog = /(?:\.prompt\.txt|\.last\.txt|\.jsonl|\.stdout|\.stderr|\.log)$/.test(entry.name);
    if (!logFile && !namedLog) continue;
    if (excludedNames.test(entry.name)) { excludedCredentialNames.push(relative); continue; }
    candidates.push({ absolute, relative });
  }
}
await walk(base);
const patterns = [
  ['private_key_block', /-----BEGIN (?:RSA |EC |DSA |OPENSSH |PGP )?PRIVATE KEY-----/g],
  ['aws_access_key_id', /\b(?:AKIA|ASIA)[A-Z0-9]{16}\b/g],
  ['openai_style_key', /\bsk-(?:proj-|svcacct-)?[A-Za-z0-9_-]{20,}\b/g],
  ['github_token', /\b(?:gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{22,})\b/g],
  ['slack_token', /\bxox[baprs]-[A-Za-z0-9-]{20,}\b/g],
  ['google_oauth_token', /\bya29\.[A-Za-z0-9_-]{25,}\b/g],
  ['jwt_three_segments', /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/g],
  ['bearer_token_literal', /\bBearer\s+[A-Za-z0-9._~+\/-]{24,}/gi],
  ['quoted_secret_assignment', /(?:api[_-]?key|access[_-]?token|refresh[_-]?token|client[_-]?secret|password)\\?["']?\s*[:=]\s*\\?["'][A-Za-z0-9+\/_=.:-]{16,}\\?["']/gi],
];
let totalBytes = 0;
const matches = [], changedDuringRead = [], unreadable = [], inventory = [];
for (const file of candidates.sort((a, b) => a.relative.localeCompare(b.relative))) {
  try {
    const before = await stat(file.absolute), data = await readFile(file.absolute), after = await stat(file.absolute);
    totalBytes += data.length;
    inventory.push({ path: file.relative, bytes: data.length, sha256: createHash('sha256').update(data).digest('hex'), mtime: after.mtime.toISOString() });
    if (before.size !== after.size || before.mtimeMs !== after.mtimeMs) changedDuringRead.push(file.relative);
    const content = data.toString('utf8');
    for (const [kind, expression] of patterns) {
      expression.lastIndex = 0;
      const count = [...content.matchAll(expression)].length;
      if (count) matches.push({ path: file.relative, kind, count });
    }
  } catch (error) { unreadable.push({ path: file.relative, code: error.code ?? error.name }); }
}
const git = args => execFileSync('git', args, { cwd: repository, encoding: 'utf8' }).trim();
const list = value => value ? value.split('\n') : [];
const framework = { expectedSha: '2919f13e0de843e2c036c3068b5b6e7e2bd01e40', actualSha: git(['rev-parse', 'HEAD']), stagedTrackedPaths: list(git(['diff', '--cached', '--name-only'])), unstagedTrackedPaths: list(git(['diff', '--name-only'])), statusShort: list(git(['status', '--short'])), frameworkTrackedPathsWithChanges: list(git(['diff', 'HEAD', '--name-only', '--', 'packages', 'apps', 'docs', 'package.json', 'bun.lock', 'turbo.json', 'AGENTS.md'])) };
const result = { startedAt, finishedAt: new Date().toISOString(), framework, secretPatternScan: { root: base, scope: 'Saved V2 text logs/prompts/last responses/stdout/stderr only; no credential files, author home sessions or prior experiments.', patterns: patterns.map(([name]) => name), filesScanned: inventory.length, bytesScanned: totalBytes, matchCount: matches.reduce((sum, match) => sum + match.count, 0), matches, excludedCredentialNames, changedDuringRead, unreadable, inventory, valuesPrintedOrPersisted: false, limitations: ['A bounded pattern scan is not proof that all possible secrets are absent.', 'Excluded product/work/node_modules/Git directories and binary files are outside this scan.', 'Files created or appended after their read must be scanned again before final archival.'] }, refreshRequired: ['evaluation/blind-v2/logs/**', 'evaluation/blind-v2/watch.stdout', 'evaluation/blind-v2/watch.stderr', 'Any newly created/updated results/**/logs/** and execution/evaluation stdout/stderr', 'Future archive/validation logs generated after this recorded scan'] };
await writeFile(path.join(audit, 'final-integrity-scan.json'), JSON.stringify(result, null, 2));
console.log(JSON.stringify({ filesScanned: inventory.length, bytesScanned: totalBytes, matchCount: result.secretPatternScan.matchCount, matches, changedDuringRead, unreadable, framework }));
