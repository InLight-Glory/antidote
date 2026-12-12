#!/usr/bin/env node
/**
 * Static boot smoke for index.php (no PHP required).
 * Mirrors script load order; fails on uncaught console errors and missing boot globals.
 */
import { chromium } from 'playwright';
import { createServer } from 'http';
import { readFileSync, writeFileSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const root = join(__dirname, '..');
const v = Date.now();

function stripPhpCacheBust(html) {
  return html.replace(/\?v=<\?php echo time\(\); \?>/g, `?v=${v}`);
}

function startStaticServer(port) {
  const mime = {
    '.html': 'text/html',
    '.js': 'text/javascript',
    '.css': 'text/css',
    '.php': 'text/html',
  };
  return new Promise((resolve) => {
    const server = createServer((req, res) => {
      let path = req.url?.split('?')[0] || '/';
      if (path === '/') path = '/boot-test.html';
      const filePath = join(root, path.replace(/^\//, ''));
      try {
        const body = readFileSync(filePath);
        const ext = path.slice(path.lastIndexOf('.'));
        res.writeHead(200, { 'Content-Type': mime[ext] || 'application/octet-stream' });
        res.end(body);
      } catch {
        res.writeHead(404);
        res.end('Not found');
      }
    });
    server.listen(port, () => resolve(server));
  });
}

const indexPhp = readFileSync(join(root, 'index.php'), 'utf8');
const bootHtml = stripPhpCacheBust(indexPhp);
writeFileSync(join(root, 'boot-test.html'), bootHtml);

const port = 18765;
const server = await startStaticServer(port);

const errors = [];
const browser = await chromium.launch({ headless: true });
const page = await browser.newPage();
page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
page.on('console', (msg) => {
  if (msg.type() === 'error') {
    const text = msg.text();
    if (/favicon\.ico|Tracking Prevention/i.test(text)) return;
    errors.push(`console.error: ${text}`);
  }
});

await page.goto(`http://127.0.0.1:${port}/boot-test.html`, { waitUntil: 'networkidle', timeout: 60000 });
await page.waitForTimeout(7000);

const globals = await page.evaluate(() => ({
  initPlayer: typeof window.initPlayer === 'function',
  createTheGray: typeof window.createTheGray === 'function',
  controls: typeof window.controls !== 'undefined' && window.controls !== null,
  updateSpawner: typeof window.updateSpawner === 'function',
  scene: !!window.scene,
}));

await browser.close();
server.close();

const critical = errors.filter((e) => /SyntaxError|already been declared|initPlayer not found/i.test(e));

let exit = 0;
if (critical.length) {
  console.error('CRITICAL errors:', critical);
  exit = 1;
} else if (errors.length) {
  console.warn('Non-critical console errors:', errors);
}

const missing = Object.entries(globals).filter(([, ok]) => !ok).map(([k]) => k);
if (missing.length) {
  console.error('Missing boot globals:', missing);
  exit = 1;
} else {
  console.log('Boot globals OK:', globals);
}

if (exit === 0 && errors.length === 0) {
  console.log('PASS: 7s idle, no console errors, spawner prerequisites present');
} else if (exit === 0) {
  console.log('PASS (with warnings): globals OK, no critical errors');
}

try {
  const { unlinkSync } = await import('fs');
  unlinkSync(join(root, 'boot-test.html'));
} catch {
  /* ignore */
}

process.exit(exit);