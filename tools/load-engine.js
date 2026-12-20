'use strict';
// Loads data mirrors + engine (+ net) scripts into a Node vm sandbox in manifest order.
// Inside the sandbox Math.random and Date throw, and there is no window/document/
// performance/timers, so any impure engine code fails loudly.

const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.resolve(__dirname, '..');

function readManifest(root) {
  return JSON.parse(fs.readFileSync(path.join(root || ROOT, 'src', 'manifest.json'), 'utf8'));
}

function manifestOrder(manifest) {
  const out = [];
  for (const group of manifest.order) out.push(...manifest[group]);
  return out;
}

const PURITY_PRELUDE = `
  (function () {
    function forbid(name) {
      return function () { throw new Error('[Engine:purity] ' + name + ' is forbidden in engines'); };
    }
    Object.defineProperty(Math, 'random', { value: forbid('Math.random'), writable: false, configurable: false });
    Object.freeze(Math);
    var FakeDate = forbid('Date');
    FakeDate.now = forbid('Date.now');
    Object.defineProperty(globalThis, 'Date', { value: FakeDate, writable: false, configurable: false });
    globalThis.ANTIDOTE = {};
  })();
`;

function loadEngine(opts) {
  const o = opts || {};
  const root = o.root || ROOT;
  const manifest = readManifest(root);
  const groups = o.groups || ['data', 'engine', 'net'];
  const files = [];
  for (const g of groups) files.push(...manifest[g]);
  const sandbox = { console: { error: console.error, warn: console.warn } };
  const ctx = vm.createContext(sandbox);
  vm.runInContext(PURITY_PRELUDE, ctx, { filename: 'purity-prelude.js' });
  for (const rel of files) {
    const code = fs.readFileSync(path.join(root, rel), 'utf8');
    vm.runInContext(code, ctx, { filename: rel });
  }
  return { A: ctx.ANTIDOTE, ctx, files, manifest };
}

module.exports = { ROOT, readManifest, manifestOrder, loadEngine };
