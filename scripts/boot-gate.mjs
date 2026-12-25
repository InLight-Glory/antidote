#!/usr/bin/env node
/**
 * P0.1 headless boot gate — serve boot-test.html from repo root, 8s idle, assert globals + canvas.
 * Usage: from repo root: node scripts/boot-gate.mjs
 */
import { chromium } from 'playwright-core';
import { spawn } from 'child_process';
import { readFileSync, writeFileSync, unlinkSync, existsSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const bootHtml = join(root, 'boot-test.html');
const chromePath = process.env.CHROME_PATH || '/usr/local/bin/google-chrome';
const port = 8765;

const indexPhp = readFileSync(join(root, 'index.php'), 'utf8');
writeFileSync(bootHtml, indexPhp.replace(/\?v=\<\?php echo time\(\); \?\>/g, ''));

const server = spawn('python3', ['-m', 'http.server', String(port), '-d', root], {
  stdio: 'ignore',
});

function cleanup() {
  try {
    server.kill();
  } catch (_) {}
  if (existsSync(bootHtml)) unlinkSync(bootHtml);
}

process.on('exit', cleanup);
process.on('SIGINT', () => process.exit(1));

await new Promise((r) => setTimeout(r, 800));

const url = `http://127.0.0.1:${port}/boot-test.html`;
const browser = await chromium.launch({ executablePath: chromePath, headless: true });
const page = await browser.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(String(e)));

await page.goto(url, { waitUntil: 'networkidle', timeout: 60000 });
await page.waitForTimeout(8000);

const checks = await page.evaluate(() => ({
  hasCanvas: !!document.querySelector('canvas'),
  initPlayer: typeof window.initPlayer,
  controls: typeof window.controls,
  createTheGray: typeof window.createTheGray,
  updateSpawner: typeof window.updateSpawner,
}));

await browser.close();
cleanup();

const pass =
  checks.hasCanvas &&
  checks.initPlayer === 'function' &&
  checks.controls === 'object' &&
  checks.createTheGray === 'function' &&
  checks.updateSpawner === 'function' &&
  errors.length === 0;

console.log(JSON.stringify({ pass, checks, errors }, null, 2));
process.exit(pass ? 0 : 1);