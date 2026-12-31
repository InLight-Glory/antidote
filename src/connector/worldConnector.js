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

    // Combat entities as plain draw records (no engine objects reach the renderer).
    function combatView(state) {
      var cs = state.combat;
      if (!cs) return null;
      var R = A.dataApi.balance().restore;
      var admin = {};
      var ps = A.session.players.list(state);
      for (var i = 0; i < ps.length; i++) {
        if (ps[i].administering) {
          var adminSec = A.combat.restore.administerSec(state, ps[i]);
          admin[ps[i].administering.hostId] = ps[i].administering.t / adminSec;
        }
      }
      var appeal = {};
      var b = state.base;
      if (b) for (var e = 0; e < b.escorts.length; e++) if (b.escorts[e].fsm === 'appealing') appeal[b.escorts[e].hostId] = b.escorts[e].appealProgress;
      var hosts = cs.hosts.map(function (h) {
        return {
          id: h.id, kind: h.kind, x: h.x, y: h.y, z: h.z, yaw: h.yaw, fsm: h.fsm,
          progress: h.fsm === 'stabilizing' ? Math.min(1, h.phaseTimer / R.stabilizeSec) : (admin[h.id] || 0),
          vitals: h.hp / h.maxHp, darts: h.stunDarts / h.stunNeeded,
          fade: h.fsm === 'lost' ? Math.min(1, h.phaseTimer / R.lostLingerSec) : 0,
          appeal: appeal[h.id] === undefined ? null : appeal[h.id]
        };
      });
      // Survivors at the HQ draw like restored hosts.
      if (b) {
        for (var s = 0; s < b.survivors.length; s++) {
          var sv = b.survivors[s];
          hosts.push({ id: sv.id, kind: sv.kindWas, x: sv.x, y: sv.y, z: sv.z, yaw: sv.yaw, fsm: 'restored', progress: 0, vitals: 1, darts: 0, fade: 0, appeal: null, survivor: true });
        }
      }
      return {
        hosts: hosts,
        swarm: cs.swarm.map(function (u) {
          return { id: u.id, kind: u.kind, x: u.x, y: u.y, z: u.z, yaw: u.yaw, fsm: u.fsm, hp: u.hp / u.maxHp };
        }),
        gadgets: cs.gadgets.map(function (g) {
          return { id: g.id, kind: g.kind, x: g.x, y: g.y, z: g.z, left: (g.untilTick - state.tick) / state.hz };
        }),
        tracers: cs.projectiles.map(function (p) {
          return { kind: p.kind, hit: p.hit, by: p.by || null, x0: p.x0, y0: p.y0, z0: p.z0, x1: p.x1, y1: p.y1, z1: p.z1 };
        })
      };
    }

    function sync(state) {
      if (renderer.syncCombat) renderer.syncCombat(combatView(state));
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

    return { sync: sync, combatView: combatView, count: function () { return Object.keys(shown).length; } };
  }

  A.connector = A.connector || {};
  A.connector.world = { create: create };
})(globalThis);
