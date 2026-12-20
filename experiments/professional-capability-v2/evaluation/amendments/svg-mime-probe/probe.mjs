import { createServer } from 'node:http';
import { readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

const own = dirname(fileURLToPath(import.meta.url));
const svg = await readFile(join(own, 'fixture.svg'));
const html = await readFile(join(own, 'fixture.html'), 'utf8');
const browser = await chromium.launch({ executablePath: '/Applications/Brave Browser.app/Contents/MacOS/Brave Browser', headless: true });
const results = [];
try {
  for (const mime of ['application/octet-stream', 'image/svg+xml']) {
    const server = createServer((req, res) => {
      if (req.url === '/fixture.svg') { res.writeHead(200, { 'content-type': mime, 'cache-control': 'no-store' }); res.end(svg); }
      else { res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' }); res.end(html.replace('MIME_PLACEHOLDER', mime)); }
    });
    await new Promise(done => server.listen(0, '127.0.0.1', done));
    const context = await browser.newContext({ viewport: { width: 720, height: 420 } });
    const page = await context.newPage();
    const network = [], consoleMessages = [], failedRequests = [];
    page.on('response', response => network.push({ url: new URL(response.url()).pathname, status: response.status(), contentType: response.headers()['content-type'] }));
    page.on('console', message => consoleMessages.push({ type: message.type(), text: message.text() }));
    page.on('requestfailed', request => failedRequests.push({ url: new URL(request.url()).pathname, failure: request.failure() }));
    try {
      await page.goto(`http://127.0.0.1:${server.address().port}/`, { waitUntil: 'load' });
      await page.waitForFunction(() => document.body.dataset.imageState !== 'pending');
      const image = await page.locator('#logo').evaluate(element => ({ complete: element.complete, naturalWidth: element.naturalWidth, naturalHeight: element.naturalHeight, eventState: document.body.dataset.imageState }));
      const screenshot = join(own, mime.startsWith('image/') ? 'correct-mime.png' : 'octet-stream.png');
      await page.screenshot({ path: screenshot });
      results.push({ mime, image, network, failedRequests, consoleMessages, screenshot });
    } finally { await context.close(); await new Promise(done => server.close(done)); }
  }
  const result = { observedAt: new Date().toISOString(), browser: { application: 'Brave', version: browser.version(), headless: true }, modelCalls: 0, independentFixture: true, productFilesRead: false, results, hypothesisConfirmed: results[0].image.eventState === 'error' && results[0].image.naturalWidth === 0 && results[1].image.eventState === 'loaded' && results[1].image.naturalWidth === 280 };
  await writeFile(join(own, 'result.json'), JSON.stringify(result, null, 2) + '\n');
  console.log(JSON.stringify(result));
} finally { await browser.close(); }
