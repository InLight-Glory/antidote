/* ANTIDOTE engine: deterministic ids. Counters live in state.ids (plain JSON). */
(function (root) {
  'use strict';
  var A = root.ANTIDOTE = root.ANTIDOTE || {};

  function chunkKey(cx, cz) { return cx + ',' + cz; }

  function parseChunkKey(key) {
    var p = String(key).split(',');
    return { cx: parseInt(p[0], 10), cz: parseInt(p[1], 10) };
  }

  // Ordering used everywhere a key list must be stable: by cz, then cx.
  function compareChunkKeys(a, b) {
    var pa = parseChunkKey(a);
    var pb = parseChunkKey(b);
    return pa.cz - pb.cz || pa.cx - pb.cx;
  }

  function nextId(state, prefix) {
    state.ids = state.ids || {};
    var n = (state.ids[prefix] || 0) + 1;
    state.ids[prefix] = n;
    return prefix + '_' + n;
  }

  function entityId(kind, cx, cz, index) { return kind + ':' + cx + ':' + cz + ':' + index; }

  A.ids = {
    chunkKey: chunkKey,
    parseChunkKey: parseChunkKey,
    compareChunkKeys: compareChunkKeys,
    nextId: nextId,
    entityId: entityId
  };
})(globalThis);
