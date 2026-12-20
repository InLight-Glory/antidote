#!/usr/bin/env node
'use strict';
// Usage: node tests/run.js [nameFilter]

const fs = require('fs');
const path = require('path');
const { tests } = require('./lib');

const filter = process.argv[2] || '';
const dir = path.join(__dirname, 'engine');
for (const f of fs.readdirSync(dir).filter((n) => n.endsWith('.test.js')).sort()) require(path.join(dir, f));

let pass = 0;
let failCount = 0;
const started = process.hrtime.bigint();
for (const t of tests) {
  if (filter && !t.name.includes(filter)) continue;
  const t0 = process.hrtime.bigint();
  try {
    t.fn();
    pass++;
    console.log('PASS ' + t.name + ' (' + Number((process.hrtime.bigint() - t0) / 1000000n) + ' ms)');
  } catch (err) {
    failCount++;
    console.log('FAIL ' + t.name);
    console.log('     ' + (err && err.stack ? err.stack.split('\n').slice(0, 4).join('\n     ') : err));
  }
}
const total = pass + failCount;
const ms = Number((process.hrtime.bigint() - started) / 1000000n);
console.log('\n' + pass + '/' + total + ' tests passed' + (failCount ? ', ' + failCount + ' FAILED' : '') + ' in ' + ms + ' ms');
process.exit(failCount || total === 0 ? 1 : 0);
