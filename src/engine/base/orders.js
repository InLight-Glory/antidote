/* ANTIDOTE engine: survivor orders, stances, morale, alerts, deaths (M6). Map-view commands move
   survivors around the HQ; tactical pause is enforced in host.tick. Pure: no DOM / Math.random. */
(function (root) {
  'use strict';
  var A = root.ANTIDOTE = root.ANTIDOTE || {};
  A.base = A.base || {};

  function O() { return A.dataApi.balance().orders; }
  function SB() { return A.dataApi.balance().base.survivors; }
  function K() { return A.combat.core; }

  function byId(state, id) {
    var list = state.base ? state.base.survivors : [];
    for (var i = 0; i < list.length; i++) if (list[i].id === id) return list[i];
    return null;
  }

  function createAlerts() { return []; }

  function pushAlert(state, type, severity, payload) {
    if (!state.alerts) state.alerts = [];
    var a = {
      id: A.ids.nextId(state, 'al'), type: type, severity: severity || 'info',
      tick: state.tick, payload: payload || {}
    };
    state.alerts.push(a);
    var max = O().alertsMax;
    while (state.alerts.length > max) state.alerts.shift();
    return a;
  }

  function clampMorale(v) {
    return Math.round(Math.max(0, Math.min(1, v)) * 1000) / 1000;
  }

  function addMorale(s, delta) {
    s.morale = clampMorale((s.morale || 0.5) + delta);
  }

  function migrateSurvivor(s) {
    var cfg = O();
    if (!s.role || cfg.roles.indexOf(s.role) < 0) {
      s.role = (cfg.defaultRole && cfg.defaultRole[s.kindWas]) || 'scout';
    }
    if (!s.stance || cfg.stances.indexOf(s.stance) < 0) s.stance = 'defend';
    if (!s.order) s.order = null;
    if (typeof s.hp !== 'number') { s.hp = SB().hp; s.maxHp = SB().hp; }
    if (typeof s.maxHp !== 'number') s.maxHp = SB().hp;
    if (typeof s.leaveTimer !== 'number') s.leaveTimer = 0;
    if (typeof s.gatherTimer !== 'number') s.gatherTimer = 0;
    if (typeof s.skittishTimer !== 'number') s.skittishTimer = 0;
    if (typeof s.patrolOut !== 'boolean') s.patrolOut = true;
    // Legacy fsm idle/working -> manning/working
    if (s.fsm === 'idle') s.fsm = 'manning';
  }

  function migrate(state) {
    if (!state.alerts) state.alerts = createAlerts();
    if (!state.meta) state.meta = { saveVersion: A.base.core.SAVE_VERSION };
    if (typeof state.meta.tacticalPause !== 'boolean') state.meta.tacticalPause = false;
    var sv = state.base ? state.base.survivors : [];
    for (var i = 0; i < sv.length; i++) migrateSurvivor(sv[i]);
  }

  function yieldItem(s) {
    var y = O().roleYield[s.role];
    if (y) return y;
    var legacy = SB().roles[s.kindWas];
    return legacy ? legacy.yield : 'scrap';
  }

  function setRole(state, id, role) {
    if (O().roles.indexOf(role) < 0) return { ok: false, reason: 'bad_role' };
    var s = byId(state, id);
    if (!s || s.fsm === 'dead') return { ok: false, reason: 'no_survivor' };
    var from = s.role;
    s.role = role;
    return { ok: true, events: [{ type: 'survivor_role', survivorId: s.id, from: from, role: role }] };
  }

  function applyStancePreset(s, stance) {
    if (stance === 'auto_defend') {
      s.stance = 'defend';
      s.order = { type: 'man_post', x: s.postX, z: s.postZ, targetId: null, issuedTick: 0 };
      s.fsm = 'manning';
      return 'defend';
    }
    if (stance === 'auto_work') {
      s.stance = 'hold';
      s.order = { type: 'man_post', x: s.postX, z: s.postZ, targetId: null, issuedTick: 0 };
      s.fsm = 'manning';
      return 'hold';
    }
    s.stance = stance;
    return stance;
  }

  function setStance(state, ids, stance) {
    var cfg = O();
    var okStance = cfg.stances.indexOf(stance) >= 0 || stance === 'auto_defend' || stance === 'auto_work';
    if (!okStance) return { ok: false, reason: 'bad_stance' };
    var events = [];
    for (var i = 0; i < ids.length; i++) {
      var s = byId(state, ids[i]);
      if (!s || s.fsm === 'dead') continue;
      var applied = applyStancePreset(s, stance);
      events.push({ type: 'survivor_stance', survivorId: s.id, stance: applied, preset: stance });
    }
    if (!events.length) return { ok: false, reason: 'no_survivor' };
    return { ok: true, events: events };
  }

  function canOrderHere(state, p) {
    if (!p) return false;
    if (state.meta && state.meta.tacticalPause) return true;
    return p.mode === 'map';
  }

  function issueOrder(state, p, payload) {
    if (!canOrderHere(state, p)) return { ok: false, reason: 'wrong_mode' };
    var type = payload.order;
    if (O().orderTypes.indexOf(type) < 0) return { ok: false, reason: 'bad_order' };
    var ids = payload.ids || [];
    if (!ids.length) return { ok: false, reason: 'no_survivor' };
    var needPoint = type === 'move' || type === 'patrol' || type === 'gather';
    if (needPoint) {
      if (typeof payload.x !== 'number' || typeof payload.z !== 'number') return { ok: false, reason: 'bad_payload' };
    }
    var events = [];
    for (var i = 0; i < ids.length; i++) {
      var s = byId(state, ids[i]);
      if (!s || s.fsm === 'dead') continue;
      s.order = {
        type: type,
        x: payload.x == null ? s.x : payload.x,
        z: payload.z == null ? s.z : payload.z,
        targetId: payload.targetId || null,
        issuedTick: state.tick
      };
      s.gatherTimer = 0;
      s.patrolOut = true;
      if (type === 'hold') s.fsm = 'holding';
      else if (type === 'man_post') s.fsm = 'manning';
      else if (type === 'retreat') s.fsm = 'retreating';
      else if (type === 'follow') s.fsm = 'following';
      else if (type === 'assist_cure') s.fsm = 'moving';
      else if (type === 'gather') { s.fsm = 'gathering'; s.gatherTimer = 0; }
      else if (type === 'patrol') s.fsm = 'patrolling';
      else s.fsm = 'moving';
      events.push({
        type: 'survivor_order', survivorId: s.id, order: type,
        x: s.order.x, z: s.order.z, playerId: p.id
      });
    }
    if (!events.length) return { ok: false, reason: 'no_survivor' };
    return { ok: true, events: events };
  }

  function nearestPlayer(state) {
    var ps = A.session.players.list(state);
    var best = null;
    for (var i = 0; i < ps.length; i++) {
      if (!(ps[i].hp > 0)) continue;
      if (A.session.players.isLeader(state, ps[i].id)) return ps[i];
      if (!best || ps[i].slot < best.slot) best = ps[i];
    }
    return best;
  }

  function nearestPatient(state, s) {
    var hs = state.combat ? state.combat.hosts : [];
    var best = null, bd = Infinity;
    for (var i = 0; i < hs.length; i++) {
      var h = hs[i];
      if (h.fsm !== 'stabilizing' && h.fsm !== 'administering') continue;
      var d = K().dist(s.x, s.z, h.x, h.z);
      if (d < bd) { bd = d; best = h; }
    }
    return best;
  }

  function nearestSwarm(state, s, range) {
    var sw = state.combat ? state.combat.swarm : [];
    var best = null, bd = range * range;
    for (var i = 0; i < sw.length; i++) {
      if (!(sw[i].hp > 0)) continue;
      var d = (sw[i].x - s.x) * (sw[i].x - s.x) + (sw[i].z - s.z) * (sw[i].z - s.z);
      if (d <= bd) { bd = d; best = sw[i]; }
    }
    return best;
  }

  function walkSpeed(s) {
    var dm = A.dataApi.balance().combat.hosts[s.kindWas] || A.dataApi.balance().combat.hosts.drifter;
    return dm.walk * 1.5;
  }

  function seekTo(state, s, x, z, dt, range) {
    var dm = A.dataApi.balance().combat.hosts[s.kindWas] || A.dataApi.balance().combat.hosts.drifter;
    return K().seek(state, s, x, z, walkSpeed(s), dt, range || 0.35, dm.radius, dm.height);
  }

  function die(state, s, by, events) {
    if (s.fsm === 'dead') return;
    s.fsm = 'dead';
    s.hp = 0;
    s.order = null;
    events.push({ type: 'survivor_died', survivorId: s.id, name: s.name, role: s.role, perkId: s.perkId, by: by || null });
    pushAlert(state, 'survivor_died', 'warn', { survivorId: s.id, name: s.name });
    // Peer morale hit.
    var peers = state.base.survivors;
    for (var i = 0; i < peers.length; i++) {
      if (peers[i].id === s.id || peers[i].fsm === 'dead') continue;
      addMorale(peers[i], O().morale.peerDied);
    }
    state.base.survivors = peers.filter(function (x) { return x.id !== s.id; });
    state.base.stats.left = (state.base.stats.left || 0) + 1;
  }

  function stepCombat(state, s, dt, events) {
    // Inside the Haven ring survivors are safe from swarm melee.
    if (A.session.permissions.distanceToHaven(state, s) <= state.world.haven.radius) return;
    var u = nearestSwarm(state, s, 1.4);
    if (!u) return;
    var dm = A.dataApi.balance().combat.swarm[u.kind];
    // Simple proximity damage once per second equivalent.
    s._swarmAcc = (s._swarmAcc || 0) + dt;
    if (s._swarmAcc < (dm.attackCd || 1)) return;
    s._swarmAcc = 0;
    s.hp = Math.max(0, s.hp - dm.dmg);
    events.push({ type: 'survivor_hurt', survivorId: s.id, hp: s.hp, by: u.id });
    if (s.hp <= 0) die(state, s, u.id, events);
  }

  function stepSkittish(state, s, dt) {
    if (s.stance !== 'skittish') return false;
    var u = nearestSwarm(state, s, O().skittishRange);
    if (u) {
      s.skittishTimer = O().skittishSec;
      var hq = state.base.hq;
      seekTo(state, s, hq.x, hq.z, dt, 1.5);
      s.fsm = 'retreating';
      return true;
    }
    if (s.skittishTimer > 0) {
      s.skittishTimer -= dt;
      var hq2 = state.base.hq;
      seekTo(state, s, hq2.x, hq2.z, dt, 1.5);
      return true;
    }
    return false;
  }

  function stepOne(state, s, dt, events) {
    if (s.fsm === 'dead') return;
    migrateSurvivor(s);
    if (stepSkittish(state, s, dt)) { stepCombat(state, s, dt, events); return; }
    var ord = s.order;
    var hq = state.base.hq;
    var cfg = O();

    if (!ord || ord.type === 'man_post') {
      if (seekTo(state, s, s.postX, s.postZ, dt, 0.25)) {
        s.fsm = 'working';
        s.yaw = K().yawTo(hq.x - s.x, hq.z - s.z);
        s.yieldTimer = (s.yieldTimer || 0) + dt;
        if (s.yieldTimer >= SB().yieldSec - 1e-9) {
          s.yieldTimer = 0;
          var item = yieldItem(s);
          state.base.stockpile[item] = (state.base.stockpile[item] || 0) + 1;
          events.push({ type: 'survivor_yield', survivorId: s.id, itemId: item, qty: 1 });
        }
      } else {
        s.fsm = 'manning';
      }
      stepCombat(state, s, dt, events);
      return;
    }

    if (ord.type === 'hold') {
      s.fsm = 'holding';
      stepCombat(state, s, dt, events);
      return;
    }

    if (ord.type === 'move') {
      if (seekTo(state, s, ord.x, ord.z, dt, 0.4)) {
        s.fsm = 'holding';
        s.order = { type: 'hold', x: s.x, z: s.z, targetId: null, issuedTick: state.tick };
      } else s.fsm = 'moving';
      stepCombat(state, s, dt, events);
      return;
    }

    if (ord.type === 'retreat') {
      if (seekTo(state, s, hq.x, hq.z, dt, 2.0)) {
        s.fsm = 'holding';
        s.order = { type: 'hold', x: s.x, z: s.z, targetId: null, issuedTick: state.tick };
      } else s.fsm = 'retreating';
      stepCombat(state, s, dt, events);
      return;
    }

    if (ord.type === 'follow') {
      var pl = nearestPlayer(state);
      if (pl) {
        seekTo(state, s, pl.x, pl.z, dt, cfg.followRange);
        s.fsm = 'following';
      } else s.fsm = 'holding';
      stepCombat(state, s, dt, events);
      return;
    }

    if (ord.type === 'patrol') {
      var tx = s.patrolOut ? ord.x : s.postX;
      var tz = s.patrolOut ? ord.z : s.postZ;
      if (seekTo(state, s, tx, tz, dt, 0.5)) s.patrolOut = !s.patrolOut;
      s.fsm = 'patrolling';
      stepCombat(state, s, dt, events);
      return;
    }

    if (ord.type === 'gather') {
      if (K().dist(s.x, s.z, ord.x, ord.z) > cfg.gatherRange) {
        seekTo(state, s, ord.x, ord.z, dt, cfg.gatherRange);
        s.fsm = 'gathering';
      } else {
        s.gatherTimer += dt;
        s.fsm = 'gathering';
        if (s.gatherTimer >= cfg.gatherSec - 1e-9) {
          s.gatherTimer = 0;
          var gItem = yieldItem(s);
          state.base.stockpile[gItem] = (state.base.stockpile[gItem] || 0) + 1;
          events.push({ type: 'survivor_yield', survivorId: s.id, itemId: gItem, qty: 1, gathered: true });
          s.order = { type: 'man_post', x: s.postX, z: s.postZ, targetId: null, issuedTick: state.tick };
          s.fsm = 'manning';
        }
      }
      stepCombat(state, s, dt, events);
      return;
    }

    if (ord.type === 'assist_cure') {
      var patient = nearestPatient(state, s);
      if (patient) {
        seekTo(state, s, patient.x, patient.z, dt, cfg.assistRange);
        s.fsm = 'moving';
        s.order.targetId = patient.id;
      } else {
        s.order = { type: 'man_post', x: s.postX, z: s.postZ, targetId: null, issuedTick: state.tick };
        s.fsm = 'manning';
      }
      stepCombat(state, s, dt, events);
    }
  }

  function stepMorale(state, dt, prior, events) {
    var m = O().morale;
    var i, e, s;
    for (i = 0; i < (prior || []).length; i++) {
      e = prior[i];
      if (e.type === 'raid_end') {
        var dlt = e.survived ? m.survivedRaid : m.failedRaid;
        for (var j = 0; j < state.base.survivors.length; j++) addMorale(state.base.survivors[j], dlt);
        pushAlert(state, 'raid_end', e.survived ? 'good' : 'warn', { survived: e.survived, side: e.side });
      } else if (e.type === 'wall_breached') {
        for (var k = 0; k < state.base.survivors.length; k++) addMorale(state.base.survivors[k], m.wallBreached);
        pushAlert(state, 'wall_breached', 'warn', { kind: e.kind });
      } else if (e.type === 'hq_hit') {
        for (var n = 0; n < state.base.survivors.length; n++) addMorale(state.base.survivors[n], m.hqHit);
      } else if (e.type === 'raid_start') {
        pushAlert(state, 'raid_start', 'warn', { side: e.side, strength: e.strength });
      } else if (e.type === 'raid_forecast') {
        pushAlert(state, 'raid_forecast', 'info', { side: e.side, strength: e.strength });
      }
    }
    // Daily slow decay toward 0.55 (neutral).
    var dayFrac = dt / Math.max(1, state.clock.dayLengthSec || A.dataApi.bal('clock.dayLengthSec'));
    var leave = [];
    for (i = 0; i < state.base.survivors.length; i++) {
      s = state.base.survivors[i];
      if (s.fsm === 'dead') continue;
      if (s.morale > 0.55) s.morale = clampMorale(s.morale - m.decayPerDay * dayFrac);
      else if (s.morale < 0.55) s.morale = clampMorale(s.morale + m.decayPerDay * dayFrac * 0.5);
      if (s.morale < O().leaveAt) {
        s.leaveTimer = (s.leaveTimer || 0) + dt;
        if (s.leaveTimer >= O().leaveSec - 1e-9) {
          var roll = K().roll(state.worldSeed + '|' + s.id + '|leave|' + state.clock.day);
          if (roll > s.morale + 0.15) leave.push(s);
          else s.leaveTimer = 0;
        }
      } else {
        s.leaveTimer = 0;
      }
    }
    for (i = 0; i < leave.length; i++) {
      s = leave[i];
      events.push({ type: 'survivor_left_morale', survivorId: s.id, name: s.name, morale: s.morale });
      pushAlert(state, 'survivor_left_morale', 'warn', { name: s.name, morale: s.morale });
      state.base.survivors = state.base.survivors.filter(function (x) { return x.id !== s.id; });
      state.base.stats.left++;
    }
  }

  function step(state, dt, prior) {
    var events = [];
    if (!state.base) return events;
    migrate(state);
    stepMorale(state, dt, prior || [], events);
    // Snapshot list — deaths mutate the array.
    var list = state.base.survivors.slice();
    for (var i = 0; i < list.length; i++) {
      if (!byId(state, list[i].id)) continue;
      stepOne(state, list[i], dt, events);
    }
    return events;
  }

  A.base.orders = {
    byId: byId,
    migrate: migrate,
    migrateSurvivor: migrateSurvivor,
    setRole: setRole,
    setStance: setStance,
    issueOrder: issueOrder,
    canOrderHere: canOrderHere,
    yieldItem: yieldItem,
    pushAlert: pushAlert,
    step: step,
    ROLES: function () { return O().roles.slice(); },
    ORDERS: function () { return O().orderTypes.slice(); },
    STANCES: function () { return O().stances.slice(); }
  };
})(globalThis);
