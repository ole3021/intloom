import { chromium } from '../../evaluation/node_modules/playwright-core/index.mjs';
import { createServer } from 'node:http';
import { readFile, writeFile, mkdir, mkdtemp, symlink, copyFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createHash } from 'node:crypto';

const output = path.dirname(fileURLToPath(import.meta.url));
const base = path.resolve(output, '../..');
const copied = JSON.parse(await readFile(path.join(output, 'product-copies.json'), 'utf8'));
const browserPath = '/Applications/Brave Browser.app/Contents/MacOS/Brave Browser';
const temp = await mkdtemp('/tmp/professional-v2-browser-controls-');
const harnessSource = path.join(base, 'harness/visual.mjs');
const harnessCopy = path.join(temp, 'visual.mjs');
await copyFile(harnessSource, harnessCopy);
await symlink(path.join(base, 'evaluation/node_modules'), path.join(temp, 'node_modules'));
const harnessHash = createHash('sha256').update(await readFile(harnessCopy)).digest('hex');
const { capture } = await import(pathToFileURL(harnessCopy).href);
const results = { startedAt: new Date().toISOString(), temp, harnessSource, harnessHash, identicalHarnessCopy: (await readFile(harnessSource)).equals(await readFile(harnessCopy)), dependencyResolution: 'Temporary diagnostic copy uses evaluation/node_modules; this is not an archived-consumer test.', controls: [] };

for (const { group, folder } of copied) {
  const frozenOutput = path.join(output, 'frozen-harness-' + group);
  const captured = await capture(folder, frozenOutput, browserPath);
  await writeFile(path.join(frozenOutput, 'capture.json'), JSON.stringify(captured, null, 2));
  const server = createServer(async (req, res) => {
    const name = new URL(req.url, 'http://localhost').pathname;
    const target = path.resolve(folder, '.' + (name === '/' ? '/index.html' : name));
    if (!target.startsWith(folder + path.sep)) return res.writeHead(403).end();
    try { res.setHeader('Content-Type', ({ '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.mjs': 'text/javascript', '.json': 'application/json' })[path.extname(target)] ?? 'application/octet-stream'); res.end(await readFile(target)); } catch { res.writeHead(404).end(); }
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const browser = await chromium.launch({ executablePath: browserPath, headless: true });
  const row = { group, unchangedProductDirectory: folder, frozenHarness: captured.observations, noInstrumentation: true, errors: [] };
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 960 } });
    page.on('pageerror', e => row.errors.push(e.message));
    await page.goto(`http://127.0.0.1:${server.address().port}`, { waitUntil: 'networkidle' });
    await page.getByTestId('title-input').fill('Release readiness');
    await page.getByTestId('assignee-input').selectOption('Alex');
    await page.getByTestId('week-input').fill('2026-W50');
    await page.getByTestId('estimate-input').fill('30');
    await page.getByTestId('status-input').selectOption('active');
    const began = performance.now();
    await page.getByTestId('save-task').click();
    row.clickReturnedAfterMs = performance.now() - began;
    await page.waitForFunction(() => {
      const card = document.querySelector('[data-testid="task-card"]');
      const capacity = document.querySelector('[data-testid="capacity-Alex"]');
      return document.querySelectorAll('[data-testid="task-card"]').length === 1 && card?.textContent.includes('Release readiness') && capacity?.dataset.load === '30' && !document.querySelector('[data-testid="save-task"]').disabled;
    }, null, { timeout: 3000 });
    row.uiPostconditionObservedAfterMs = performance.now() - began;
    row.beforeReload = await page.evaluate(() => ({ cards: document.querySelectorAll('[data-testid="task-card"]').length, load: document.querySelector('[data-testid="capacity-Alex"]').dataset.load, overloaded: document.querySelector('[data-testid="capacity-Alex"]').dataset.overloaded, storage: Object.fromEntries(Object.keys(localStorage).map(k => [k, localStorage.getItem(k)])) }));
    await page.screenshot({ path: path.join(output, group + '-bounded-wait.png'), fullPage: true });
    await page.reload({ waitUntil: 'networkidle' });
    row.afterReload = { cards: await page.getByTestId('task-card').count(), load: await page.getByTestId('capacity-Alex').getAttribute('data-load') };
  } catch (error) { row.error = { message: error.message, stack: error.stack }; }
  finally { await browser.close(); await new Promise(resolve => server.close(resolve)); }
  results.controls.push(row);
  await writeFile(path.join(output, 'controls.json'), JSON.stringify(results, null, 2));
  console.log(JSON.stringify(row));
}
