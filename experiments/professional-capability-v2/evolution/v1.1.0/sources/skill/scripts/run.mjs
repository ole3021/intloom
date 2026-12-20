#!/usr/bin/env node
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
const args = process.argv.slice(2);
if (args.includes('--help') || !args.length) {
  console.log('Usage: node scripts/run.mjs --input FILE [--phase initializer|foundation|advanced|hardening]');
  console.log('Input is JSON: caseId, absolute workspace, absolute logs, model, effort, gitCommits; optional taskText.');
  process.exit(args.includes('--help') ? 0 : 2);
}
const child = spawn(process.execPath, [fileURLToPath(new URL('../harness/main.mjs', import.meta.url)), ...args], { stdio: 'inherit' });
child.once('error', error => { console.error(error.message); process.exitCode = 1; });
child.once('close', (code, signal) => { process.exitCode = code ?? (signal ? 1 : 0); });
