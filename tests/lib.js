'use strict';
// Minimal zero-dependency test harness. Values from the vm sandbox come from another
// realm, so comparisons are structural (Array.isArray / own keys), never prototype based.

const tests = [];

function test(name, fn) { tests.push({ name, fn }); }

function isObj(v) { return v !== null && typeof v === 'object'; }

// Returns null when equal, else the path of the first difference.
function deepDiff(a, b, path) {
  const p = path || '$';
  if (a === b) return null;
  if (typeof a === 'number' && typeof b === 'number' && Number.isNaN(a) && Number.isNaN(b)) return null;
  if (!isObj(a) || !isObj(b)) return p + ' (' + JSON.stringify(a) + ' !== ' + JSON.stringify(b) + ')';
  if (Array.isArray(a) !== Array.isArray(b)) return p + ' (array vs object)';
  if (Array.isArray(a)) {
    if (a.length !== b.length) return p + '.length (' + a.length + ' !== ' + b.length + ')';
    for (let i = 0; i < a.length; i++) {
      const d = deepDiff(a[i], b[i], p + '[' + i + ']');
      if (d) return d;
    }
    return null;
  }
  const ka = Object.keys(a).sort();
  const kb = Object.keys(b).sort();
  if (ka.join('|') !== kb.join('|')) return p + ' keys [' + ka.join(',') + '] vs [' + kb.join(',') + ']';
  for (const k of ka) {
    const d = deepDiff(a[k], b[k], p + '.' + k);
    if (d) return d;
  }
  return null;
}

function fail(msg) { throw new Error(msg); }

const assert = {
  ok(v, msg) { if (!v) fail(msg || 'expected truthy'); },
  eq(a, b, msg) { if (a !== b) fail((msg || 'eq') + ': ' + JSON.stringify(a) + ' !== ' + JSON.stringify(b)); },
  ne(a, b, msg) { if (a === b) fail((msg || 'ne') + ': both ' + JSON.stringify(a)); },
  le(a, b, msg) { if (!(a <= b)) fail((msg || 'le') + ': ' + a + ' > ' + b); },
  ge(a, b, msg) { if (!(a >= b)) fail((msg || 'ge') + ': ' + a + ' < ' + b); },
  deepEq(a, b, msg) { const d = deepDiff(a, b); if (d) fail((msg || 'deepEq') + ' differs at ' + d); },
  notDeepEq(a, b, msg) { if (!deepDiff(a, b)) fail((msg || 'notDeepEq') + ': values are equal'); },
  throws(fn, re, msg) {
    try { fn(); } catch (err) {
      if (re && !re.test(String(err && err.message))) fail((msg || 'throws') + ': wrong error ' + err.message);
      return err;
    }
    fail((msg || 'throws') + ': did not throw');
  }
};

module.exports = { test, tests, assert, deepDiff };
