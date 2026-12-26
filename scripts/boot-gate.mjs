#!/usr/bin/env node
/**
 * P0.1 boot gate — headless load check (no PHP required).
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '..');

function stripPhpCacheBusters(html) {
  return html
    .replace(/\?v=<\?php echo time\(\); \?>/g, '')
    .replace(/<\?php[^?]*\?>/g, '');
}

const indexPhp = fs.readFileSync(path.join(repoRoot, 'index.php'), 'utf8');
const html = stripPhpCacheBusters(indexPhp);

const server = http.createServer((req, res) => {
  const urlPath = decodeURIComponent(req.url.split('?')[0]);
  if (urlPath === '/' || urlPath === '/index.php' || urlPath === '/boot-test.html') {
    res.writeHead(200, { 'Content-Type': 'text/html' });
    res.end(html);
    return;
  }
  const rel = urlPath.replace(/^\//, '');
  const filePath = path.join(repoRoot, rel);
  if (rel && !rel.includes('..') && fs.existsSync(filePath) && fs.statSync(filePath).isFile()) {
    const ext = path.extname(filePath);
    const types = {
      '.js': 'application/javascript',
      '.css': 'text/css',
      '.ico': 'image/x-icon',
    };
    res.writeHead(200, { 'Content-Type': types[ext] || 'application/octet-stream' });
    fs.createReadStream(filePath).pipe(res);
    return;
  }
  res.writeHead(404);
  res.end();
});

await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const port = server.address().port;
const url = `http://127.0.0.1:${port}/boot-test.html`;

const errors = [];
const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH || '/usr/local/bin/google-chrome',
  headless: true,
  args: ['--no-sandbox', '--disable-gpu'],
});
const page = await browser.newPage();
page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));
page.on('console', (msg) => {
  if (msg.type() !== 'error') return;
  const text = msg.text();
  // Harmless: missing favicon (P3.5) — Chromium often omits the URL in the message.
  if (text.includes('favicon.ico')) return;
  if (/Failed to load resource.*404/i.test(text)) return;
  errors.push(`console: ${text}`);
});

await page.goto(url, { waitUntil: 'networkidle', timeout: 60000 });
await page.waitForTimeout(8000);

const checks = await page.evaluate(() => ({
  initPlayer: typeof window.initPlayer === 'function',
  controls: !!window.controls,
  createTheGray: typeof window.createTheGray === 'function',
  updateSpawner: typeof window.updateSpawner === 'function',
  canvas: !!document.querySelector('canvas'),
}));

await browser.close();
server.close();

let failed = false;
for (const [key, ok] of Object.entries(checks)) {
  if (!ok) {
    console.error(`FAIL check: ${key}`);
    failed = true;
  }
}
if (errors.length) {
  console.error('FAIL errors:');
  for (const e of errors) console.error(' ', e);
  failed = true;
}
if (failed) process.exit(1);
console.log('BOOT PASS', JSON.stringify(checks));