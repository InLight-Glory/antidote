/* ANTIDOTE engine: seeded randomness. PURE - never use Math.random here or anywhere in engines. */
(function (root) {
  'use strict';
  var A = root.ANTIDOTE = root.ANTIDOTE || {};

  var STREAMS = ['TERRAIN', 'NEST', 'LOOT', 'POI', 'ZONE', 'INTERIOR', 'WEATHER', 'HIVE'];

  // FNV-1a 32-bit with a murmur3 finalizer so short/similar strings spread well.
  function hashSeed(text) {
    var s = String(text);
    var h = 2166136261 >>> 0;
    for (var i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    h ^= h >>> 16;
    h = Math.imul(h, 2246822507);
    h ^= h >>> 13;
    h = Math.imul(h, 3266489909);
    h ^= h >>> 16;
    return h >>> 0;
  }

  function mulberry32Step(a) {
    a = (a + 0x6D2B79F5) | 0;
    var t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return { a: a >>> 0, v: ((t ^ (t >>> 14)) >>> 0) / 4294967296 };
  }

  function mulberry32(seed) {
    var a = seed >>> 0;
    return function () {
      var r = mulberry32Step(a);
      a = r.a;
      return r.v;
    };
  }

  // Seed text rule: trimmed, inner whitespace collapsed, case-insensitive.
  function normalizeSeedText(text) {
    return String(text == null ? '' : text).trim().replace(/\s+/g, ' ').toLowerCase();
  }

  function seedFromText(text) {
    return hashSeed('antidote-seed|' + normalizeSeedText(text));
  }

  // Wrapper with helpers. The internal counter is exposed via getState/setState
  // (a plain number) so RNG positions can live in JSON state if ever needed.
  function createRng(seed) {
    var a = seed >>> 0;
    function next() {
      var r = mulberry32Step(a);
      a = r.a;
      return r.v;
    }
    return {
      next: next,
      float: function (min, max) { return min + next() * (max - min); },
      int: function (min, maxInclusive) { return min + Math.floor(next() * (maxInclusive - min + 1)); },
      chance: function (p) { return next() < p; },
      pick: function (list) { return list[Math.floor(next() * list.length)]; },
      weighted: function (list, weightKey) {
        var key = weightKey || 'weight';
        var total = 0;
        for (var i = 0; i < list.length; i++) total += list[i][key];
        var roll = next() * total;
        for (var j = 0; j < list.length; j++) {
          roll -= list[j][key];
          if (roll < 0) return list[j];
        }
        return list[list.length - 1];
      },
      getState: function () { return a; },
      setState: function (s) { a = s >>> 0; }
    };
  }

  function streamSeed(worldSeed, cx, cz, streamName) {
    if (STREAMS.indexOf(streamName) < 0) {
      throw new Error('[Engine:rng] unknown stream ' + streamName);
    }
    return hashSeed((worldSeed >>> 0) + '|' + (cx | 0) + '|' + (cz | 0) + '|' + streamName);
  }

  function chunkRng(worldSeed, cx, cz, streamName) {
    return createRng(streamSeed(worldSeed, cx, cz, streamName));
  }

  A.rng = {
    STREAMS: STREAMS.slice(),
    hashSeed: hashSeed,
    mulberry32: mulberry32,
    createRng: createRng,
    chunkRng: chunkRng,
    streamSeed: streamSeed,
    normalizeSeedText: normalizeSeedText,
    seedFromText: seedFromText
  };
})(globalThis);
