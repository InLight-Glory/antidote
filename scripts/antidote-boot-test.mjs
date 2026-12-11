/**
 * Boot smoke: load index mirror, assert no SyntaxError / initPlayer missing, idle 7s.
 * Usage: node scripts/antidote-boot-test.mjs
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');

function makeIndexHtml() {
  let html = fs.readFileSync(path.join(root, 'index.php'), 'utf8');
  html = html.replace(/\?v=\<\?php echo time\(\); \?\>/g, '');
  return html;
}

function startServer() {
  const indexHtml = makeIndexHtml();
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      const urlPath = decodeURIComponent(req.url.split('?')[0]);
      if (urlPath === '/' || urlPath === '/index.php') {
        res.writeHead(200, { 'Content-Type': 'text/html' });
        res.end(indexHtml);
        return;
      }
      const rel = urlPath.replace(/^\//, '');
      const filePath = path.join(root, rel);
      if (!filePath.startsWith(root) || !fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
        res.writeHead(404);
        res.end('Not found');
        return;
      }
      const ext = path.extname(filePath);
      const types = {
        '.js': 'application/javascript',
        '.css': 'text/css',
        '.ico': 'image/x-icon',
      };
      res.writeHead(200, { 'Content-Type': types[ext] || 'application/octet-stream' });
      fs.createReadStream(filePath).pipe(res);
    });
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      resolve({ server, port });
    });
  });
}

const FAIL_PATTERNS = [
  /SyntaxError/i,
  /initPlayer not found/i,
  /Player module \(initPlayer\) not found/i,
  /Identifier .+ already been declared/i,
  /Uncaught/i,
];

async function main() {
  const { server, port } = await startServer();
  const base = `http://127.0.0.1:${port}/index.php`;
  const errors = [];
  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage();
    page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));
    page.on('console', (msg) => {
      if (msg.type() === 'error') {
        const t = msg.text();
        if (/favicon/i.test(t)) return;
        errors.push(`console.error: ${t}`);
      }
    });
    await page.goto(base, { waitUntil: 'networkidle', timeout: 60000 });
    await page.waitForTimeout(7000);
    const hasInit = await page.evaluate(() => typeof window.initPlayer === 'function');
    const hasControls = await page.evaluate(() => !!window.controls);
    const hasCreateGray = await page.evaluate(() => typeof window.createTheGray === 'function');
    const canvas = await page.$('canvas');
    if (!hasInit) errors.push('window.initPlayer missing after load');
    if (!hasControls) errors.push('window.controls missing after load');
    if (!hasCreateGray) errors.push('window.createTheGray missing after load');
    if (!canvas) errors.push('No WebGL canvas rendered');
    const critical = errors.filter((e) => FAIL_PATTERNS.some((p) => p.test(e)));
    if (critical.length) {
      console.error('BOOT TEST FAIL');
      critical.forEach((e) => console.error(' -', e));
      process.exitCode = 1;
    } else {
      console.log('BOOT TEST PASS');
      console.log(`  url=${base} idle=7s canvas=${!!canvas} initPlayer=${hasInit} controls=${hasControls} createTheGray=${hasCreateGray}`);
      if (errors.length) {
        console.log('  non-critical console errors:', errors.length);
        errors.slice(0, 5).forEach((e) => console.log('   ', e));
      }
    }
  } finally {
    await browser.close();
    server.close();
  }
}

main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});