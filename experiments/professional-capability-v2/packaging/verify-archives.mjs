import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const distribution = fileURLToPath(new URL('../distribution/', import.meta.url));
const inventory = JSON.parse(await readFile(path.join(distribution, 'inventory.json'), 'utf8'));
const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');
const records = [];
for (const pkg of inventory.packages) {
  const archive = path.join(distribution, pkg.file);
  assert.equal(sha256(await readFile(archive)), pkg.sha256, pkg.name + ' archive hash');
  const listing = execFileSync('tar', ['-tzf', archive], { encoding: 'utf8' }).trim().split('\n');
  const read = file => execFileSync('tar', ['-xOzf', archive, 'package/' + file]);
  assert.equal(listing.length, pkg.files.length, pkg.name + ' file count');
  assert.ok(!listing.some(file => /(?:^|\/)(?:node_modules|\.git|\.env|\.npmrc|kernel-driver\.mjs)(?:\/|$)/.test(file)), pkg.name + ' excluded files');
  const metadata = JSON.parse(read('package.json').toString());
  assert.equal(metadata.name, pkg.name);
  assert.equal(metadata.version, pkg.version);
  assert.ok(!/workspace:|file:|link:/.test(JSON.stringify(metadata.dependencies ?? {})), pkg.name + ' portable dependencies');
  const resourcePrefix = pkg.group === 'loom' ? 'resources/harness/' : 'harness/';
  for (const resource of pkg.resourceHashes) assert.equal(sha256(read(resourcePrefix + resource.file)), resource.sha256, pkg.name + ' ' + resource.file);
  if (pkg.group === 'loom') {
    const manifest = JSON.parse(read('loom.json').toString());
    assert.equal(manifest.schemaVersion, '0.6');
    assert.equal(manifest.entry.kind, pkg.caseId === 'B' ? 'workflow' : 'code');
    assert.equal(metadata.dependencies['@intloom/loom-sdk'], '0.6.0');
    assert.equal(metadata.dependencies.zod, '4.6.7');
  }
  if (pkg.caseId === 'C') assert.equal(metadata.dependencies['playwright-core'], '1.65.2');
  const verbose = execFileSync('tar', ['-tvzf', archive], { encoding: 'utf8' });
  assert.ok(!verbose.split('\n').some(line => line.startsWith('l')), pkg.name + ' no shipped symlink');
  records.push({ caseId: pkg.caseId, group: pkg.group, archive: pkg.file, passed: true, resourceHashChecks: pkg.resourceHashes.length, files: listing.length, symlinks: 0 });
}
for (const pkg of inventory.framework) {
  const archive = path.join(distribution, pkg.file);
  assert.equal(sha256(await readFile(archive)), pkg.sha256);
  const metadata = JSON.parse(execFileSync('tar', ['-xOzf', archive, 'package/package.json'], { encoding: 'utf8' }));
  assert.ok(!/workspace:|file:|link:/.test(JSON.stringify(metadata.dependencies ?? {})), pkg.name + ' archive dependency normalization');
}
const result = { at: new Date().toISOString(), executionType: 'deterministic_archive_verification', modelCalls: 0, packages: records, frameworkArchives: inventory.framework.length, independentInstall: false, runtimeExecution: false };
await writeFile(path.join(distribution, 'archive-verification.json'), JSON.stringify(result, null, 2) + '\n');
console.log(JSON.stringify({ passed: true, packages: records.length, sharedResourceHashChecks: records.reduce((sum, record) => sum + record.resourceHashChecks, 0), frameworkArchives: inventory.framework.length }));
