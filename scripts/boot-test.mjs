/**
 * Headless boot gate for P0.1: clean console on load, core globals present.
 * Serves repo root over HTTP (ES modules need a origin, not file://).
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const PORT = 18765;

function stripPhpCacheBust(html) {
  return html.replace(/\?v=<\?php echo time\(\); \?>/g, '');
}

function contentType(filePath) {
  if (filePath.endsWith('.js')) return 'application/javascript';
  if (filePath.endsWith('.css')) return 'text/css';
  if (filePath.endsWith('.html') || filePath.endsWith('.php')) return 'text/html';
  return 'application/octet-stream';
}

function startServer() {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      let reqPath = decodeURIComponent(req.url.split('?')[0]);
      if (reqPath === '/' || reqPath === '/index.php') {
        const raw = fs.readFileSync(path.join(ROOT, 'index.php'), 'utf8');
        res.writeHead(200, { 'Content-Type': 'text/html' });
        res.end(stripPhpCacheBust(raw));
        return;
      }
      const safe = path.normalize(reqPath).replace(/^(\.\.[/\\])+/, '');
      const filePath = path.join(ROOT, safe);
      if (!filePath.startsWith(ROOT) || !fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
        res.writeHead(404);
        res.end('Not found');
        return;
      }
      res.writeHead(200, { 'Content-Type': contentType(filePath) });
      res.end(fs.readFileSync(filePath));
    });
    server.listen(PORT, '127.0.0.1', () => resolve(server));
  });
}

const IGNORE_CONSOLE = [
  /Tracking Prevention/i,
  /favicon/i,
  /Failed to load resource/i,
];

function isIgnoredConsole(text) {
  return IGNORE_CONSOLE.some((re) => re.test(text));
}

async function main() {
  const server = await startServer();
  const url = `http://127.0.0.1:${PORT}/index.php`;

  const chromePaths = [
    process.env.CHROME_PATH,
    '/usr/local/bin/google-chrome',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
  ].filter(Boolean);

  let executablePath;
  for (const p of chromePaths) {
    if (fs.existsSync(p)) {
      executablePath = p;
      break;
    }
  }

  const browser = await chromium.launch({
    headless: true,
    executablePath,
    args: ['--no-sandbox', '--disable-setuid-sandbox'],
  });

  const page = await browser.newPage();
  const pageErrors = [];
  const consoleErrors = [];

  page.on('pageerror', (err) => pageErrors.push(err.message));
  page.on('console', (msg) => {
    if (msg.type() === 'error' && !isIgnoredConsole(msg.text())) {
      consoleErrors.push(msg.text());
    }
  });

  await page.goto(url, { waitUntil: 'networkidle', timeout: 60000 });
  await page.waitForTimeout(6500);

  const globals = await page.evaluate(() => ({
    initPlayer: typeof window.initPlayer === 'function',
    createTheGray: typeof window.createTheGray === 'function',
    controls: !!window.controls,
    updateSpawner: typeof window.updateSpawner === 'function',
    hasCanvas: !!document.querySelector('canvas'),
  }));

  await browser.close();
  server.close();

  const failures = [];
  if (pageErrors.length) failures.push(`page errors: ${pageErrors.join(' | ')}`);
  if (consoleErrors.length) failures.push(`console errors: ${consoleErrors.join(' | ')}`);
  if (!globals.initPlayer) failures.push('window.initPlayer missing');
  if (!globals.createTheGray) failures.push('window.createTheGray missing');
  if (!globals.controls) failures.push('window.controls missing after init');
  if (!globals.hasCanvas) failures.push('WebGL canvas not found');

  if (failures.length) {
    console.error('BOOT TEST FAILED');
    failures.forEach((f) => console.error(' -', f));
    process.exit(1);
  }

  console.log('BOOT TEST PASS');
  console.log(JSON.stringify(globals, null, 2));
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});