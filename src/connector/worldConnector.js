/* ANTIDOTE connector: turns snapshot.world (loaded keys + chunkState) into renderer chunk calls
   (view + {worldSeed, solids}).
   Chunks are regenerated from the seed on the client, exactly as LAN clients will (M10). */
(function (root) {
  'use strict';
  var A = root.ANTIDOTE = root.ANTIDOTE || {};

  function create(renderer) {
    var shown = {};
    var genSig = '';

    function build(state, key) {
      var C = A.world.chunks;
      var p = A.ids.parseChunkKey(key);
      var spec = C.generateChunk(state.worldSeed, p.cx, p.cz, C.genOpts(state));
      return C.applyChunkState(spec, state.world.chunkState[key]);
    }

    // Derived per chunk: the seed (exact terrain heights) and the colliders the camera rig avoids.
    function add(state, key) {
      var view = build(state, key);
      renderer.addChunk(key, view, { worldSeed: state.worldSeed, solids: A.world.collision.solidsForSpec(view, state.worldSeed) });
    }

    function sync(state) {
      var C = A.world.chunks;
      var o = C.genOpts(state);
      var sig = state.worldSeed + '|' + o.difficulty + '|' + o.playerCount;
      if (sig !== genSig) {
        for (var k in shown) renderer.removeChunk(k);
        shown = {};
        genSig = sig;
      }
      var loaded = state.world.loaded;
      var keep = {};
      for (var i = 0; i < loaded.length; i++) {
        var key = loaded[i];
        keep[key] = true;
        var cs = JSON.stringify(state.world.chunkState[key] || null);
        if (shown[key] === undefined) {
          add(state, key);
          shown[key] = cs;
        } else if (shown[key] !== cs) {
          renderer.removeChunk(key);
          add(state, key);
          shown[key] = cs;
        }
      }
      for (var s in shown) {
        if (!keep[s]) {
          renderer.removeChunk(s);
          delete shown[s];
        }
      }
    }

    return { sync: sync, count: function () { return Object.keys(shown).length; } };
  }

  A.connector = A.connector || {};
  A.connector.world = { create: create };
})(globalThis);
