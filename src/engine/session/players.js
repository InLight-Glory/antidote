/* ANTIDOTE engine: player slots, leadership, topology, movement. */
(function (root) {
  'use strict';
  var A = root.ANTIDOTE = root.ANTIDOTE || {};

  function createState(hostClientId) {
    var max = A.dataApi.bal('session.maxPlayers');
    var slots = [];
    for (var i = 0; i < max; i++) slots.push(null);
    return { slots: slots, leaderSlot: -1, hostClientId: hostClientId || 'local' };
  }

  function list(state) {
    var out = [];
    var slots = state.players.slots;
    for (var i = 0; i < slots.length; i++) if (slots[i]) out.push(slots[i]);
    return out;
  }

  function byId(state, id) {
    var slots = state.players.slots;
    for (var i = 0; i < slots.length; i++) if (slots[i] && slots[i].id === id) return slots[i];
    return null;
  }

  function bySlot(state, slot) { return state.players.slots[slot] || null; }

  function leader(state) { return bySlot(state, state.players.leaderSlot); }

  function isLeader(state, id) {
    var l = leader(state);
    return !!l && l.id === id;
  }

  function isLocal(state, p) { return p.clientId === state.players.hostClientId; }

  function sanitizeName(name, slot) {
    var s = String(name == null ? '' : name).replace(/[^\w \-.]/g, '').trim().slice(0, 16);
    return s || ('P' + (slot + 1));
  }

  function spawnPosition(slot) {
    var r = A.dataApi.bal('session.spawnRadius');
    var ang = slot * Math.PI / 2;
    return { x: Math.round(Math.cos(ang) * r * 1000) / 1000, z: Math.round(Math.sin(ang) * r * 1000) / 1000 };
  }

  // Next occupied slot after `from`, wrapping; -1 when none other than `from`.
  function nextOccupied(state, from) {
    var slots = state.players.slots;
    for (var k = 1; k <= slots.length; k++) {
      var s = (from + k) % slots.length;
      if (slots[s] && s !== from) return s;
    }
    return -1;
  }

  function add(state, opts) {
    var o = opts || {};
    var slots = state.players.slots;
    var slot = -1;
    if (o.slot != null) {
      if (!(o.slot >= 0 && o.slot < slots.length)) return { ok: false, reason: 'bad_slot' };
      if (slots[o.slot]) return { ok: false, reason: 'slot_taken' };
      slot = o.slot;
    } else {
      for (var i = 0; i < slots.length; i++) if (!slots[i]) { slot = i; break; }
      if (slot < 0) return { ok: false, reason: 'full' };
    }
    var colors = A.dataApi.bal('session.colors');
    var glyphs = A.dataApi.bal('session.glyphs');
    var pos = spawnPosition(slot);
    var p = {
      id: A.ids.nextId(state, 'pl'),
      slot: slot,
      name: sanitizeName(o.name, slot),
      color: colors[slot % colors.length],
      glyph: glyphs[slot % glyphs.length],
      clientId: o.clientId || state.players.hostClientId,
      x: pos.x,
      z: pos.z,
      y: A.world.chunks.heightAtWorld(state.worldSeed, pos.x, pos.z),
      vy: 0,
      yaw: 0,
      pitch: 0,
      view: 'first',
      mode: 'field',
      stance: 'stand',
      sprinting: false,
      grounded: true,
      jumpHeld: false,
      vaulting: null,
      intent: emptyIntent(false),
      safe: true,
      invulnerable: false,
      suspended: false,
      rpg: A.rpg.createRpg(o.origin)
    };
    A.combat.core.equip(p);
    A.base.core.equipPlayer(p);
    slots[slot] = p;
    A.rpg.applyMaxHp(p, state);
    A.rpg.ensurePack(state, p);
    var events = [{ type: 'player_joined', playerId: p.id, slot: slot }];
    if (state.players.leaderSlot < 0 || !slots[state.players.leaderSlot]) {
      state.players.leaderSlot = slot;
      events.push({ type: 'leader_changed', from: null, to: p.id, slot: slot, reason: 'first' });
    }
    return { ok: true, player: p, events: events };
  }

  function setLeaderSlot(state, slot, reason) {
    var prev = leader(state);
    state.players.leaderSlot = slot;
    var next = leader(state);
    var events = [{ type: 'leader_changed', from: prev ? prev.id : null, to: next ? next.id : null, slot: slot, reason: reason }];
    if (prev && prev !== next && prev.mode === 'defense') {
      prev.mode = 'field';
      events.push({ type: 'mode_forced', playerId: prev.id, mode: 'field', reason: 'lost_leadership' });
    }
    return events;
  }

  function remove(state, id) {
    var p = byId(state, id);
    if (!p) return { ok: false, reason: 'no_player' };
    var wasLeader = isLeader(state, id);
    var events = [{ type: 'player_left', playerId: id, slot: p.slot }];
    if (wasLeader) {
      var nxt = nextOccupied(state, p.slot);
      events = events.concat(setLeaderSlot(state, nxt, 'succession'));
    }
    state.players.slots[p.slot] = null;
    delete state.cmd.lastSeq[id];
    return { ok: true, events: events };
  }

  function passLeadership(state, fromId, toSlot) {
    if (!isLeader(state, fromId)) return { ok: false, reason: 'not_leader' };
    var from = byId(state, fromId);
    var target = toSlot == null ? nextOccupied(state, from.slot) : toSlot;
    if (target < 0) return { ok: false, reason: 'no_target' };
    if (!bySlot(state, target)) return { ok: false, reason: 'bad_slot' };
    if (target === from.slot) return { ok: false, reason: 'already_leader' };
    return { ok: true, events: setLeaderSlot(state, target, 'passed') };
  }

  // solo: one machine, <=1 player. couch: one machine, 2+ players.
  // lan: 2+ machines with one player each. mixed: 2+ machines, one of them couch.
  function topology(state) {
    var ps = list(state);
    var perClient = {};
    var clients = [];
    for (var i = 0; i < ps.length; i++) {
      var c = ps[i].clientId;
      if (!perClient[c]) { perClient[c] = 0; clients.push(c); }
      perClient[c]++;
    }
    var hasRemote = false;
    for (var j = 0; j < clients.length; j++) if (clients[j] !== state.players.hostClientId) hasRemote = true;
    if (!hasRemote && clients.length <= 1) return ps.length <= 1 ? 'solo' : 'couch';
    for (var k = 0; k < clients.length; k++) if (perClient[clients[k]] > 1) return 'mixed';
    return 'lan';
  }

  function clampUnit(v) { return v > 1 ? 1 : (v < -1 ? -1 : v); }

  function emptyIntent(crouch) {
    return { mx: 0, mz: 0, turn: 0, sprint: false, crouch: !!crouch, jump: false, vault: false, jumpTap: false, vaultTap: false, lookDx: 0, lookDy: 0 };
  }

  function wrapAngle(a) {
    if (a > Math.PI || a < -Math.PI) a -= 2 * Math.PI * Math.floor((a + Math.PI) / (2 * Math.PI));
    return a;
  }

  function finishVault(p) {
    var v = p.vaulting;
    p.x = v.endX;
    p.z = v.endZ;
    p.y = v.endY;
    p.vy = 0;
    p.grounded = true;
    p.vaulting = null;
  }

  function stepVault(p, dt) {
    var v = p.vaulting;
    v.t += dt;
    var k = v.t / v.duration;
    if (k >= 1 - 1e-9) { finishVault(p); return; }
    var mid = (v.startY + v.endY) / 2;
    p.x = v.startX + (v.endX - v.startX) * k;
    p.z = v.startZ + (v.endZ - v.startZ) * k;
    p.y = v.startY + (v.endY - v.startY) * k + 4 * (v.peakY - mid) * k * (1 - k);
  }

  // Gravity, ground snap and landing against `support` (terrain or a low solid).
  function settle(p, support, mv, dt, events) {
    if (p.grounded && p.vy <= 0 && support >= p.y - mv.stepUp) {
      p.y = support;
      p.vy = 0;
      return;
    }
    if (support > p.y) {
      p.y = support;
      p.vy = 0;
      p.grounded = true;
      return;
    }
    p.vy -= mv.gravity * dt;
    p.y += p.vy * dt;
    if (p.y > support) { p.grounded = false; return; }
    var drop = p.vy * p.vy / (2 * mv.gravity);
    if (drop > mv.fallDamageAbove) events.push({ type: 'hard_landing', playerId: p.id, height: Math.round(drop * 100) / 100 });
    p.y = support;
    p.vy = 0;
    p.grounded = true;
  }

  // Field: look, jump/vault, collide-and-slide, gravity. Map/Defense: the avatar only settles.
  // Returns events.
  function stepMovement(state, dt) {
    var mv = A.dataApi.balance().movement;
    var C = A.world.collision;
    var limit = A.dataApi.bal('world.limit');
    var ps = list(state);
    var events = [];
    for (var i = 0; i < ps.length; i++) {
      var p = ps[i];
      if (p.dead) continue;
      var it = p.intent;
      var wantJump = !!(it.jump || it.jumpTap);
      var edge = (wantJump || it.vault || it.vaultTap) && !p.jumpHeld;
      p.jumpHeld = !!(it.jump || it.vault);
      it.jumpTap = false;
      it.vaultTap = false;
      // M9: suspended seats are frozen (same settle-only path as Map/Defense).
      if (p.suspended || p.mode !== 'field') {
        p.sprinting = false;
        it.lookDx = 0;
        it.lookDy = 0;
        if (p.suspended) p.intent = emptyIntent(it.crouch);
        if (p.vaulting) finishVault(p);
        settle(p, C.supportAt(state, p.x, p.z, p.y), mv, dt, events);
        continue;
      }
      p.yaw = wrapAngle(p.yaw + clampUnit(it.turn) * mv.turnRate * dt - it.lookDx * mv.lookSensitivity);
      p.pitch = Math.max(mv.pitchMin, Math.min(mv.pitchMax, p.pitch - it.lookDy * mv.lookSensitivity));
      it.lookDx = 0;
      it.lookDy = 0;
      p.stance = it.crouch ? 'crouch' : 'stand';

      if (p.vaulting) {
        p.sprinting = false;
        stepVault(p, dt);
        continue;
      }
      if (edge && p.grounded) {
        var vt = C.findVaultTarget(state, p);
        if (vt) {
          p.vaulting = {
            t: 0, duration: mv.vaultDuration,
            startX: p.x, startZ: p.z, startY: p.y,
            endX: vt.endX, endZ: vt.endZ, endY: vt.endY, peakY: vt.peakY
          };
          p.sprinting = false;
          events.push({ type: 'vault', playerId: p.id });
          stepVault(p, dt);
          continue;
        }
        if (wantJump) {
          p.vy = mv.jumpSpeed;
          p.grounded = false;
        }
      }

      var mx = clampUnit(it.mx);
      var mz = clampUnit(it.mz);
      var len = Math.sqrt(mx * mx + mz * mz);
      p.sprinting = !!it.sprint && !it.crouch && !p.aim && len > 0 && mz > 0;
      var support;
      if (len === 0) {
        support = C.supportAt(state, p.x, p.z, p.y);
      } else {
        var speed = it.crouch ? mv.crouch : (p.sprinting ? mv.sprint : mv.walk);
        if (p.aim) speed *= A.dataApi.bal('combat.aimSpeedMul');
        mx /= len; mz /= len;
        // yaw 0 faces -Z; forward = (-sin, -cos), right = (cos, -sin)
        var s = Math.sin(p.yaw);
        var c = Math.cos(p.yaw);
        var vx = (mz * -s + mx * c) * speed;
        var vz = (mz * -c + mx * -s) * speed;
        var res = C.resolveCapsuleMove(state, p, vx * dt, vz * dt, 0);
        p.x = Math.max(-limit, Math.min(limit, res.x));
        p.z = Math.max(-limit, Math.min(limit, res.z));
        support = res.support;
      }
      settle(p, support, mv, dt, events);
    }
    return events;
  }

  A.session = A.session || {};
  A.session.players = {
    createState: createState,
    list: list,
    byId: byId,
    bySlot: bySlot,
    leader: leader,
    isLeader: isLeader,
    isLocal: isLocal,
    add: add,
    remove: remove,
    passLeadership: passLeadership,
    topology: topology,
    spawnPosition: spawnPosition,
    emptyIntent: emptyIntent,
    stepMovement: stepMovement
  };
})(globalThis);
