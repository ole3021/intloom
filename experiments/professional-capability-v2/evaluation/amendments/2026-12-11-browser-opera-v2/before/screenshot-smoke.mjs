#!/usr/bin/env node
// Generic rendering probe. It deliberately contains no product acceptance rules.
import { createServer } from 'node:http';
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { dirname, extname, resolve, sep } from 'node:path';
import { chromium } from 'playwright-core';

const [workspaceArg, imageArg, widthArg = '1440', heightArg = '1000'] = process.argv.slice(2);
if (!workspaceArg || !imageArg) { console.error('Usage: node screenshot-smoke.mjs WORKSPACE OUTPUT_PNG [WIDTH HEIGHT]'); process.exit(2); }
const workspace = resolve(workspaceArg);
const output = resolve(imageArg);
await mkdir(dirname(output), { recursive: true });
const server = createServer(async (req, res) => {
  try {
    let pathname = new URL(req.url, 'http://localhost').pathname;
    if (pathname === '/') pathname = '/index.html';
    const file = resolve(workspace, '.' + decodeURIComponent(pathname));
    if (!file.startsWith(workspace + sep)) throw Error('outside workspace');
    const body = await readFile(file);
    res.writeHead(200, { 'content-type': ({ '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp', '.avif': 'image/avif', '.ico': 'image/vnd.microsoft.icon', '.woff': 'font/woff', '.woff2': 'font/woff2', '.ttf': 'font/ttf', '.otf': 'font/otf', '.txt': 'text/plain', '.webmanifest': 'application/manifest+json', '.wasm': 'application/wasm' })[extname(file).toLowerCase()] || 'application/octet-stream' });
    res.end(body);
  } catch { res.writeHead(404); res.end('not found'); }
});
await new Promise(done => server.listen(0, '127.0.0.1', done));
let browser;
try {
  browser = await chromium.launch({ executablePath: process.env.V2_BROWSER_PATH || '/Applications/Brave Browser.app/Contents/MacOS/Brave Browser', headless: true });
  const page = await browser.newPage({ viewport: { width: Number(widthArg), height: Number(heightArg) } });
  const pageErrors = [];
  page.on('pageerror', error => pageErrors.push(error.message));
  const response = await page.goto(`http://127.0.0.1:${server.address().port}`);
  const resourceReadiness = { completed: false, timeoutMs: 5000 };
  try { await page.waitForFunction(() => document.readyState === 'complete' && [...document.images].every(image => image.complete), undefined, { timeout: 5000 }); resourceReadiness.completed = true; }
  catch (error) { resourceReadiness.error = error.message; }
  await page.screenshot({ path: output, fullPage: true });
  const result = { executionType: 'browser-render-smoke', browserVersion: browser.version(), httpStatus: response.status(), pageErrors, screenshot: output, viewport: { width: Number(widthArg), height: Number(heightArg) }, professionalAcceptance: null, resourceReadiness };
  await writeFile(output + '.json', JSON.stringify(result, null, 2) + '\n');
  console.log(JSON.stringify(result));
} finally {
  await browser?.close();
  await new Promise(done => server.close(done));
}
