/**
 * P0.1 boot gate: load index.php (static preprocess) and assert no uncaught errors.
 * Run from repo root: node scripts/boot-gate.mjs
 */
import { chromium } from 'playwright';
import { createServer } from 'http';
import { readFileSync, existsSync } from 'fs';
import { join, extname } from 'path';
import { fileURLToPath } from 'url';

const __dirname = fileURLToPath(new URL('.', import.meta.url));
const ROOT = join(__dirname, '..');
const PORT = 18765;
const v = String(Date.now());

function preprocessIndexPhp() {
  let html = readFileSync(join(ROOT, 'index.php'), 'utf8');
  html = html.replace(/<\?php echo time\(\); \?>/g, v);
  return html;
}

const mime = {
  '.js': 'application/javascript',
  '.css': 'text/css',
  '.html': 'text/html',
  '.ico': 'image/x-icon',
};

function startServer() {
  const indexHtml = preprocessIndexPhp();
  return new Promise((resolve) => {
    const server = createServer((req, res) => {
      try {
        const url = new URL(req.url, `http://127.0.0.1:${PORT}`);
        if (url.pathname === '/' || url.pathname === '/index.php') {
          res.writeHead(200, { 'Content-Type': 'text/html' });
          res.end(indexHtml);
          return;
        }
        const rel = decodeURIComponent(url.pathname).replace(/^\//, '');
        const filePath = join(ROOT, rel.split('?')[0]);
        if (!filePath.startsWith(ROOT) || !existsSync(filePath)) {
          res.writeHead(404);
          res.end('Not found');
          return;
        }
        const ext = extname(filePath);
        res.writeHead(200, { 'Content-Type': mime[ext] || 'application/octet-stream' });
        res.end(readFileSync(filePath));
      } catch (e) {
        res.writeHead(500);
        res.end(String(e));
      }
    });
    server.listen(PORT, '127.0.0.1', () => resolve(server));
  });
}

const errors = [];
const pageErrors = [];

async function main() {
  let server;
  try {
    server = await startServer();
    const browser = await chromium.launch({ headless: true });
    const page = await browser.newPage();
    page.on('pageerror', (e) => pageErrors.push(String(e)));
    page.on('console', (msg) => {
      if (msg.type() === 'error') {
        const t = msg.text();
        if (t.includes('favicon.ico')) return;
        errors.push(t);
      }
    });

    await page.goto(`http://127.0.0.1:${PORT}/index.php`, { waitUntil: 'networkidle', timeout: 60000 });
    await page.waitForTimeout(3000);

    const checks = await page.evaluate(() => ({
      initPlayer: typeof window.initPlayer === 'function',
      createTheGray: typeof window.createTheGray === 'function',
      controls: !!window.controls,
      scene: !!window.scene,
      canvas: !!document.querySelector('canvas'),
    }));

    await browser.close();

    const bad = [...pageErrors, ...errors].filter(
      (e) => !e.includes('Tracking Prevention')
    );

    let ok = bad.length === 0 && checks.initPlayer && checks.createTheGray && checks.canvas;
    console.log('BOOT checks:', JSON.stringify(checks, null, 2));
    if (bad.length) {
      console.error('Console/page errors:', bad);
      ok = false;
    }
    if (!checks.controls) {
      console.warn('Note: controls unset until initPlayer runs — checking post-init...');
    }

    process.exit(ok ? 0 : 1);
  } catch (e) {
    console.error('BOOT gate failed:', e);
    process.exit(1);
  } finally {
    if (server) server.close();
  }
}

main();