import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { cp, mkdir, readFile, realpath, symlink, writeFile } from "node:fs/promises";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL(".", import.meta.url));
const experiment = resolve(root, "..");
const consumer = join(root, "consumer");
const artifacts = join(root, "archives");
const logs = join(root, "logs");
const inventory = JSON.parse(await readFile(join(experiment, "distribution/inventory.json"), "utf8"));
const baseline = inventory.packages.filter(p => p.caseId === "A");
const hash = bytes => createHash("sha256").update(bytes).digest("hex");
await mkdir(consumer, { recursive: true });
await mkdir(artifacts, { recursive: true });
await mkdir(logs, { recursive: true });
await mkdir(join(consumer, "archives"), { recursive: true });
const commands = [];
function command(name, executable, args, cwd = root) {
  const started = Date.now();
  const stdout = execFileSync(executable, args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
  const result = { name, executable, args, cwd, durationMs: Date.now() - started, exitCode: 0, stdout };
  commands.push(result);
  return writeFile(join(logs, `${name}.json`), JSON.stringify(result, null, 2)).then(() => stdout);
}
for (const packageInfo of [...baseline, ...inventory.framework]) {
  const source = join(experiment, "distribution", packageInfo.file);
  const filename = packageInfo.file.split("/").at(-1);
  await cp(source, join(consumer, "archives", filename));
  assert.equal(hash(await readFile(join(consumer, "archives", filename))), packageInfo.sha256);
}
const cliArchive = inventory.framework.find(p => p.name === "@intloom/cli").file.split("/").at(-1);
const metadata = {
  name: "professional-v2-evolution-consumer", version: "1.0.0", private: true, type: "module",
  dependencies: Object.fromEntries([...baseline.map(p => [p.name, `file:archives/${p.file}`]), ["@intloom/cli", `file:archives/${cliArchive}`]]),
  devDependencies: { "@types/node": "26.6.6" },
  overrides: Object.fromEntries(inventory.framework.map(p => [p.name, `file:archives/${p.file.split("/").at(-1)}`])),
};
await writeFile(join(consumer, "package.json"), JSON.stringify(metadata, null, 2));
if (process.argv.includes("--resume-after-initial-install")) commands.push(JSON.parse(await readFile(join(logs, "install-1.0.0.json"), "utf8")));
else await command("install-1.0.0", "npm", ["install", "--ignore-scripts", "--no-audit", "--no-fund"], consumer);

const schemaReader = `import{readFile}from'node:fs/promises';import{pathToFileURL}from'node:url';import{join}from'node:path';const root=process.argv[1];const m=JSON.parse(await readFile(join(root,'loom.json'),'utf8'));const ns=await import(pathToFileURL(join(root,m.entry.module)));const s=ns.inputSchema;const v={caseId:'A',workspace:'/valid/work',logs:'/valid/logs',gitCommits:false};const samples=[v,{}, {...v,workspace:'relative'},{...v,effort:'unsupported'},{...v,caseId:'B'}];console.log(JSON.stringify({entry:{...m.entry},inputReference:m.inputSchema,inputFields:Object.keys(s.shape),samples:samples.map(x=>{const r=s.safeParse(x);return r.success?{accepted:true,data:r.data}:{accepted:false,issues:r.error.issues.map(({code,path,message})=>({code,path,message}))}}),outputChecks:[null,{case_id:'A',execution_type:'real_model_smoke',phase:null},{case_id:'A',workspace:'/valid/work',parallel_agents:2,actual_conflict:true,internal_acceptance:{passed:false,exit_code:1}}].map(x=>({accepted:ns.default.outputSchema.safeParse(x).success}))}));`;
async function snapshot(version) {
  const packages = [];
  for (const p of baseline) {
    const directory = join(consumer, "node_modules", p.name);
    const pkg = JSON.parse(await readFile(join(directory, "package.json"), "utf8"));
    assert.equal(pkg.version, version);
    const main = join(directory, p.group === "loom" ? "resources/harness/main.mjs" : "harness/main.mjs");
    const publicEntry = p.group === "loom" ? ["src/main.js", "src/adapter.js"] : [p.group === "original" ? "bin/run.mjs" : "scripts/run.mjs"];
    const entryHashes = Object.fromEntries(await Promise.all(publicEntry.map(async file => [file, hash(await readFile(join(directory, file)))])));
    const schema = p.group === "loom" ? JSON.parse(execFileSync(process.execPath, ["--input-type=module", "-e", schemaReader, directory], { encoding: "utf8" })) : null;
    const help = p.group === "loom" ? null : execFileSync(process.execPath, [join(directory, publicEntry[0]), "--help"], { encoding: "utf8" });
    packages.push({ group: p.group, identity: pkg.name, version: pkg.version, realPath: await realpath(directory), publicEntryHashes: entryHashes, schema, help, harnessHash: hash(await readFile(main)) });
  }
  await writeFile(join(root, `consumer-${version}.json`), JSON.stringify(packages, null, 2));
  return packages;
}
const before = await snapshot("1.0.0");
const packages = [];
for (const p of baseline) {
  const source = join(root, "sources", p.group);
  await cp(p.directory, source, { recursive: true, filter: file => !relative(p.directory, file).split("/").some(part => part === "node_modules" || part === "dist" || part.startsWith(".intloom-prepare-")) });
  const pkgPath = join(source, "package.json");
  const pkg = JSON.parse(await readFile(pkgPath, "utf8"));
  pkg.version = "1.0.1";
  await writeFile(pkgPath, `${JSON.stringify(pkg, null, 2)}\n`);
  const harnessRelative = p.group === "loom" ? "resources/harness/main.mjs" : "harness/main.mjs";
  const mainPath = join(source, harnessRelative);
  const oldMain = await readFile(mainPath, "utf8");
  const target = "Fix cross-module defects, write an English README, and run parser, engine, CLI and regression tests.";
  assert.equal(oldMain.split(target).length, 2);
  const newMain = oldMain.replace(target, `${target} Include explicit minimal public API examples and document null handling.`);
  await writeFile(mainPath, newMain);
  const readme = await readFile(join(source, "README.md"), "utf8");
  await writeFile(join(source, "README.md"), `${readme.replace("This is version 1.0.0", "This is version 1.0.1")}\n## Version 1.0.1\n\nThe integrator now receives explicit instructions to include minimal public API examples and document null handling. Existing input fields, output shape and usage commands are unchanged.\n`);
  const changed = [];
  for (const file of ["package.json", harnessRelative, "README.md"]) {
    let diff;
    try { diff = execFileSync("git", ["diff", "--no-index", "--numstat", "--", join(p.directory, file), join(source, file)], { encoding: "utf8" }); }
    catch (error) { if (error.status !== 1) throw error; diff = error.stdout; }
    const [added, removed] = diff.trim().split(/\s+/);
    changed.push({ file, addedLines: Number(added), removedLines: Number(removed) });
  }
  if (p.group === "loom") {
    await symlink(join(consumer, "node_modules"), join(source, "node_modules"), "junction");
    const cli = join(consumer, "node_modules/@intloom/cli/dist/bin.js");
    const check = JSON.parse(await command("loom-check", process.execPath, [cli, "check", source, "--json"]));
    assert.equal(check.result.passed, true);
    const built = JSON.parse(await command("loom-build", process.execPath, [cli, "build", source, "--json"]));
    assert.equal(built.result.built, true);
  }
  const packedDirectory = p.group === "loom" ? join(source, "dist") : source;
  const packed = JSON.parse(await command(`${p.group}-pack`, "npm", ["pack", "--ignore-scripts", "--json", "--pack-destination", artifacts], packedDirectory))[0];
  const archive = join(artifacts, packed.filename);
  await cp(archive, join(consumer, "archives", packed.filename));
  metadata.dependencies[p.name] = `file:archives/${packed.filename}`;
  packages.push({ group: p.group, name: p.name, fromVersion: "1.0.0", toVersion: "1.0.1", source, archive, archiveSha256: hash(await readFile(archive)), archiveBytes: packed.size, files: packed.files, changed, harnessHashBefore: hash(Buffer.from(oldMain)), harnessHashAfter: hash(Buffer.from(newMain)), publicSourceSchemaUnchanged: p.group === "loom" ? hash(await readFile(join(source, "src/adapter.ts"))) === hash(await readFile(join(p.directory, "src/adapter.ts"))) : null });
}
await writeFile(join(consumer, "package.json"), JSON.stringify(metadata, null, 2));
await command("install-1.0.1", "npm", ["install", "--ignore-scripts", "--no-audit", "--no-fund"], consumer);
const after = await snapshot("1.0.1");
for (let index = 0; index < before.length; index++) {
  assert.equal(before[index].identity, after[index].identity);
  assert.deepEqual(before[index].publicEntryHashes, after[index].publicEntryHashes);
  assert.deepEqual(before[index].schema, after[index].schema);
  assert.equal(before[index].help, after[index].help);
  assert.notEqual(before[index].harnessHash, after[index].harnessHash);
}
assert.equal(new Set(packages.map(p => p.harnessHashAfter)).size, 1);
for (const p of baseline) assert.equal(hash(await readFile(join(experiment, "distribution", p.file))), p.sha256);
await writeFile(join(root, "build-upgrade-results.json"), JSON.stringify({ recordedAt: new Date().toISOString(), consumer, professionalChange: "Integrator must include explicit minimal public API examples and document null handling", unchangedPublicInterfaceVerified: true, originalFrozenArchivesUnchanged: true, modelCallsInBuild: 0, packages, commands, before, after, limitations: ["No professional rule-effect test: package smoke does not run the integrator", "No maintenance-time savings claim", "Development source alone links to the new consumer dependency tree; installed packages are archive extractions"] }, null, 2));
console.log(JSON.stringify({ consumer, upgraded: packages.map(p => ({group:p.group,bytes:p.archiveBytes,changes:p.changed})), commands:commands.map(({name,durationMs})=>({name,durationMs})) }));
