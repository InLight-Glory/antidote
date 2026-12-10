/**
 * Headless boot gate for P0.1 — loads index.html mirror over HTTP, collects page errors 7s.
 */
import { createServer } from 'node:http';
import { readFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const __dirname = dirname(fileURLToPath(import.meta.url));
const root = join(__dirname, '..');

function buildBootHtml() {
  let php = readFileSync(join(root, 'index.php'), 'utf8');
  php = php.replace(/<\?php echo time\(\); \?>/g, 'boot');
  return php;
}

const bootHtml = buildBootHtml();

const server = createServer((req, res) => {
  const url = new URL(req.url || '/', 'http://127.0.0.1');
  let path = url.pathname === '/' ? '/index.php' : url.pathname;
  if (path === '/index.php') {
    res.writeHead(200, { 'Content-Type': 'text/html' });
    res.end(bootHtml);
    return;
  }
  const filePath = join(root, decodeURIComponent(path.replace(/^\//, '')));
  if (!filePath.startsWith(root) || !existsSync(filePath)) {
    res.writeHead(404);
    res.end('Not found');
    return;
  }
  const ext = filePath.split('.').pop();
  const types = {
    js: 'application/javascript',
    css: 'text/css',
    json: 'application/json'
  };
  res.writeHead(200, { 'Content-Type': types[ext] || 'application/octet-stream' });
  res.end(readFileSync(filePath));
});

await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const port = server.address().port;
const baseUrl = `http://127.0.0.1:${port}/index.php`;

const errors = [];
const browser = await chromium.launch({ headless: true });
const page = await browser.newPage();

page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));
page.on('console', (msg) => {
  if (msg.type() === 'error') {
    const text = msg.text();
    if (text.includes('favicon.ico')) return;
    errors.push(`console.error: ${text}`);
  }
});

await page.goto(baseUrl, { waitUntil: 'networkidle', timeout: 60000 });
await page.waitForTimeout(7000);

const checks = await page.evaluate(() => ({
  initPlayer: typeof window.initPlayer === 'function',
  createTheGray: typeof window.createTheGray === 'function',
  controls: Boolean(window.controls),
  scene: Boolean(window.scene),
  canvas: Boolean(document.querySelector('#game-container canvas'))
}));

await browser.close();
server.close();

const failed = [];
if (!checks.initPlayer) failed.push('initPlayer missing');
if (!checks.createTheGray) failed.push('createTheGray missing');
if (!checks.controls) failed.push('controls missing after init');
if (!checks.scene) failed.push('scene missing');
if (!checks.canvas) failed.push('WebGL canvas missing (black screen?)');
if (errors.length) failed.push(...errors);

if (failed.length) {
  console.error('BOOT FAIL');
  failed.forEach((line) => console.error(' -', line));
  process.exit(1);
}

console.log('BOOT PASS: 7s idle, zero uncaught errors; initPlayer, createTheGray, controls, scene, canvas OK');
process.exit(0);