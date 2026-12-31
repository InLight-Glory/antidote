/* ANTIDOTE connector: snapshot -> HUD view-model, and events -> toast text. */
(function (root) {
  'use strict';
  var A = root.ANTIDOTE = root.ANTIDOTE || {};

  var REASONS = {
    not_leader: 'leader only',
    rate_limited: 'too many commands this tick',
    nothing_here: 'nothing in reach',
    wrong_mode: 'only in Field view',
    no_target: 'no other player to pass to',
    full: 'magazine full',
    no_ammo: 'no ammo left',
    no_reload: 'nothing to reload',
    reloading: 'already reloading',
    no_gadget: 'none left',
    full_hp: 'already at full health',
    not_available: 'not available yet',
    down: 'you are down',
    not_near_stash: 'stand at the HQ stash',
    not_near_workshop: 'stand at the HQ workshop',
    missing_ingredients: 'missing ingredients',
    no_space: 'no room in backpack or stash',
    empty_slot: 'empty slot',
    stack_full: 'stack is full',
    occupied: 'slot taken by another item',
    bad_slot: 'invalid slot',
    no_container: 'no container',
    not_revealed: 'zone not scouted yet',
    home_zone: 'the HQ zone needs no beacon',
    in_haven: 'too close to the HQ',
    zone_has_beacon: 'this zone already has a beacon',
    zone_restored: 'zone already restored',
    blocked: 'something is in the way',
    cant_afford: 'not enough resources in the stockpile / stash',
    too_many: 'building limit reached',
    out_of_bounds: 'outside the world',
    already_looted: 'already searched',
    nothing_to_deposit: 'no resources in your backpack',
    locked: 'a restored zone keeps its beacon',
    no_building: 'no building there',
    not_near_outpost: 'stand near the HQ (or a restored outpost) to open Defense',
    too_far: 'outside the outpost build radius',
    bad_kind: 'cannot remove that here',
    pause_denied: 'pause needs solo/couch with everyone in the Haven',
    bad_order: 'unknown order',
    bad_role: 'unknown role',
    bad_stance: 'unknown stance',
    no_survivor: 'no survivor selected',
    bad_tree: 'unknown skill tree',
    bad_node: 'unknown skill',
    already_unlocked: 'already unlocked',
    prereq: 'unlock the previous skill first',
    no_points: 'no skill points',
    bad_gear: 'that item does not fit this slot',
    no_hive: 'no hive in reach',
    hive_dormant: 'infestation still too high to awaken the hive',
    already_restored: 'zone already restored'
  };

  var ZONE_NAMES = ['Ashfield', 'Cold Hollow', 'Rustwater', 'Pinefall', 'Grey Acre', 'Lantern Rise', 'Briar Flats', 'Stillbrook',
    'Copper Vale', 'Hushwood', 'Mire End', 'Old Quarry', 'Saltmarsh', 'Thornridge', 'Wren Moor', 'Emberlea'];
  var ZONE_STATE_LABEL = { infested: 'INFESTED', contested: 'CONTESTED', restored: 'RESTORED', thriving: 'THRIVING' };
  var BUILDING_NAMES = { beacon: 'Beacon', stockpile: 'Stockpile', outpost_marker: 'Outpost marker' };
  var DEFENSE_NAMES = {
    wall: 'Wall', gate: 'Gate', dart_turret: 'Dart turret', purge_turret: 'Purge turret',
    flare_tower: 'Flare tower', repel_plate: 'Repel plate', flare_mine: 'Flare mine'
  };
  var POI_NAMES = { shack: 'shack', watchtower: 'watchtower', depot: 'depot' };

  var WEAPON_NAMES = { tranq: 'Tranq pistol', baton: 'Baton', purge: 'Purge launcher' };
  var KIND_NAMES = { drifter: 'Drifter', howler: 'Howler', brute: 'Brute', skitter: 'Skitter', guard: 'Guard' };
  var CANCEL_TEXT = { released: 'released E', out_of_range: 'moved away', interrupted: 'interrupted' };
  var FLASH_TICKS = 24;
  var ESCORT_NEAR = 60;
  var BELT = ['tranq_dart', 'purge_canister', 'flare', 'stim', 'antidote_vial'];

  function itemName(id) {
    var d = A.base.inventory.itemDef(id);
    return d ? d.name : id;
  }

  function gridVm(g) {
    if (!g) return null;
    return {
      w: g.w, h: g.h,
      cells: g.grid.map(function (c) {
        if (!c) return null;
        var d = A.base.inventory.itemDef(c.itemId);
        return { id: c.itemId, qty: c.qty, name: d ? d.name : c.itemId, kind: d ? d.kind : 'resource' };
      })
    };
  }

  // HQ, backpack/stash, crafting, escorts and survivors for the active player.
  function baseVm(state, ap) {
    var b = state.base;
    if (!b || !ap) return null;
    var O = A.base.outpost;
    var I = A.base.inventory;
    var S = A.base.survivors;
    var cfg = A.dataApi.balance().base;
    var nearW = O.near(state, ap, 'workshop');
    var recipes = A.base.craft.ids().map(function (id) {
      var r = A.dataApi.recipe(id);
      var ok = true;
      var ins = Object.keys(r.in).sort().map(function (k) {
        var need = A.rpg ? A.rpg.craftNeed(state, ap, k, r.in[k]) : r.in[k];
        var have = A.base.craft.have(state, ap, k);
        if (have < need) ok = false;
        return { id: k, name: itemName(k), need: need, have: have };
      });
      return { id: id, name: r.name, ins: ins, out: { id: r.out.item, name: itemName(r.out.item), qty: r.out.qty }, ok: ok && nearW, hasAll: ok };
    });
    var escorts = [];
    for (var i = 0; i < b.escorts.length; i++) {
      var e = b.escorts[i];
      if (e.fsm === 'stabilizing') continue;
      var h = A.combat.core.byId(state.combat.hosts, e.hostId);
      if (!h) continue;
      var d = Math.sqrt((h.x - ap.x) * (h.x - ap.x) + (h.z - ap.z) * (h.z - ap.z));
      if (e.rescuerId !== ap.id && d > ESCORT_NEAR) continue;
      escorts.push({
        hostId: e.hostId, kind: KIND_NAMES[e.kind] || e.kind, fsm: e.fsm, mine: e.rescuerId === ap.id,
        progress: e.appealProgress, dist: d,
        hqDist: Math.max(0, Math.sqrt((h.x - b.hq.x) * (h.x - b.hq.x) + (h.z - b.hq.z) * (h.z - b.hq.z)) - b.hq.radius)
      });
    }
    var perks = S.activePerks(state).map(function (id) {
      var pk = A.dataApi.perk(id);
      return { id: id, name: pk ? pk.name : id, desc: pk ? pk.desc : '' };
    });
    return {
      hq: { x: b.hq.x, z: b.hq.z, radius: b.hq.radius, tier: b.hq.tier, inside: O.inHq(state, ap.x, ap.z) },
      near: { stash: O.near(state, ap, 'stash'), workshop: nearW, infirmary: O.near(state, ap, 'infirmary') },
      inv: gridVm(ap.inv),
      stash: gridVm(b.stash),
      belt: BELT.map(function (id) { return { id: id, name: itemName(id), qty: I.beltCount(ap, id), pack: I.count(ap.inv, id) }; }),
      stockpile: Object.keys(b.stockpile).sort().map(function (k) { return { id: k, name: itemName(k), qty: b.stockpile[k] }; }),
      recipes: recipes,
      escorts: escorts,
      survivors: b.survivors.map(function (sv) {
        var pk = sv.perkId ? A.dataApi.perk(sv.perkId) : null;
        return {
          id: sv.id, name: sv.name, kind: KIND_NAMES[sv.kindWas] || sv.kindWas,
          role: sv.role, stance: sv.stance, trait: sv.trait, perk: pk ? pk.name : null, fsm: sv.fsm,
          morale: sv.morale, hp: sv.hp, maxHp: sv.maxHp,
          order: sv.order ? sv.order.type : null
        };
      }),
      perks: perks,
      stats: b.stats,
      appealSec: cfg.appeal.sec,
      hqHp: b.hq.hp, hqMaxHp: b.hq.maxHp
    };
  }

  function alertsVm(state) {
    var list = state.alerts || [];
    return list.slice(-8).reverse().map(function (a) {
      return { id: a.id, type: a.type, severity: a.severity, tick: a.tick, payload: a.payload };
    });
  }

  function combatVm(state, ap) {
    if (!ap || !state.combat || typeof ap.hp !== 'number') return null;
    var B = A.dataApi.balance();
    var c = B.combat;
    var r = B.restore;
    var w = ap.weapon;
    var wc = c.weapons[w];
    var gun = w !== 'baton';
    var weapon = {
      id: w, name: WEAPON_NAMES[w], slot: A.combat.weapons.WEAPONS.indexOf(w) + 1,
      mag: gun ? ap.mag[w] : null, magSize: gun ? wc.mag : null, reserve: gun ? A.base.inventory.available(ap, wc.ammo) : null,
      reload: ap.reloadTimer > 0 ? 1 - ap.reloadTimer / (ap.reloadDuration || wc.reloadSec) : null,
      range: A.combat.weapons.weaponRange(state, ap)
    };
    var prompt = null;
    var vials = A.base.inventory.available(ap, 'antidote_vial');
    if (ap.administering) {
      prompt = { text: 'ADMINISTERING ANTIDOTE - keep holding E', progress: Math.min(1, ap.administering.t / A.combat.restore.administerSec(state, ap)), kind: 'busy' };
    } else if (ap.mode === 'field') {
      var near = A.combat.restore.administerTarget(state, ap);
      if (near) {
        prompt = vials > 0
          ? { text: 'HOLD E - administer antidote (' + vials + ' left)', progress: null, kind: 'ready' }
          : { text: 'No antidote - restock in the Haven', progress: null, kind: 'warn' };
      }
    }
    var stab = null;
    var hs = state.combat.hosts;
    for (var i = 0; i < hs.length; i++) {
      var h = hs[i];
      if (h.fsm !== 'stabilizing') continue;
      var d = Math.sqrt((h.x - ap.x) * (h.x - ap.x) + (h.z - ap.z) * (h.z - ap.z));
      if (h.rescuerId !== ap.id && d > 40) continue;
      if (!stab || h.rescuerId === ap.id) stab = { hostId: h.id, progress: Math.min(1, h.phaseTimer / r.stabilizeSec), vitals: h.hp / h.maxHp, dist: d };
    }
    var threats = 0;
    var sw = state.combat.swarm;
    for (var j = 0; j < sw.length; j++) {
      if (Math.abs(sw[j].x - ap.x) < 30 && Math.abs(sw[j].z - ap.z) < 30) threats++;
    }
    var noiseAge = state.tick - ap.lastNoiseTick;
    return {
      hp: ap.hp, maxHp: ap.maxHp, overwhelmed: !!ap.overwhelmed, grace: ap.graceTimer,
      weapon: weapon, aim: !!ap.aim, yaw: ap.yaw,
      gadget: { id: ap.gadget, count: A.base.inventory.available(ap, ap.gadget) },
      items: { flare: A.base.inventory.available(ap, 'flare'), stim: A.base.inventory.available(ap, 'stim'), antidote: vials },
      compass: A.combat.core.compassTarget(state, ap.id),
      target: A.combat.weapons.traceAim(state, ap),
      prompt: prompt,
      stabilize: stab,
      noise: ap.lastNoiseTick >= 0 && noiseAge < FLASH_TICKS ? { r: ap.lastNoiseR, loud: ap.lastNoiseR >= B.noise.loudAt, fade: 1 - noiseAge / FLASH_TICKS } : null,
      hurt: ap.hurtTick >= 0 && state.tick - ap.hurtTick < FLASH_TICKS ? 1 - (state.tick - ap.hurtTick) / FLASH_TICKS : 0,
      threats: threats,
      stats: state.combat.stats
    };
  }

  // Seeded flavour name for a zone (view only).
  function zoneName(state, key) {
    if (key === state.zones.homeKey) return 'Haven';
    return ZONE_NAMES[A.rng.hashSeed(state.worldSeed + '|zone|' + key) % ZONE_NAMES.length];
  }

  function beaconVm(state, z) {
    if (!z.beacon) return null;
    var b = A.world.build.byId(state, z.beacon.id);
    if (!b) return null;
    return {
      id: b.id, x: b.x, z: b.z, hp: b.hp, maxHp: b.maxHp, dawns: z.beacon.dawns,
      nextWaveSec: z.state === 'contested' ? Math.max(0, Math.ceil((z.beacon.nextWaveTick - state.tick) / state.hz)) : null,
      underAttack: z.beacon.lastHitTick >= 0 && state.tick - z.beacon.lastHitTick < state.hz * 1.5,
      heldSec: Math.floor((state.tick - z.beacon.plantedTick) / state.hz)
    };
  }

  function zoneVm(state, z) {
    var bd = A.world.zones.bounds(z.zx, z.zz);
    return {
      key: z.key, name: zoneName(state, z.key), zx: z.zx, zz: z.zz, x0: bd.x0, z0: bd.z0, size: bd.size,
      state: z.state, label: ZONE_STATE_LABEL[z.state], tier: z.tier, revealed: z.revealed,
      hive: z.hive ? { x: z.hive.x, z: z.hive.z, cleared: !!z.hive.cleared, active: !!z.hive.activeId } : null,
      home: z.key === state.zones.homeKey,
      infestation: Math.round(z.infestation), heat: z.heat, beacon: beaconVm(state, z),
      hostsRestored: z.hostsRestored, nestsCleared: z.nestsCleared
    };
  }

  // Zone grid, buildings and the active player's zone / POI / stockpile prompts.
  function zonesVm(state, ap) {
    if (!state.zones) return null;
    var Z = A.world.zones;
    var keys = Object.keys(state.zones.byKey).sort();
    var list = keys.map(function (k) { return zoneVm(state, state.zones.byKey[k]); });
    var cur = ap ? Z.zoneAt(state, ap.x, ap.z) : null;
    var cfg = A.dataApi.balance();
    var buildings = (state.world.buildings || []).map(function (b) {
      var z = Z.get(state, b.zone);
      var defKind = A.world.defense && A.world.defense.isDefenseKind(b.kind);
      return {
        id: b.id, kind: b.kind,
        name: (defKind ? DEFENSE_NAMES[b.kind] : BUILDING_NAMES[b.kind]) || b.kind,
        x: b.x, y: b.y, z: b.z, zone: b.zone,
        hp: b.hp === undefined ? null : b.hp, maxHp: b.maxHp === undefined ? null : b.maxHp,
        zoneState: z ? z.state : null, live: A.world.beacon.isLive(state, b),
        defense: !!defKind, wall: !!(defKind && A.world.defense.isWall(b.kind)),
        underAttack: !!(z && z.beacon && z.beacon.id === b.id && z.beacon.lastHitTick >= 0 && state.tick - z.beacon.lastHitTick < state.hz * 1.5)
      };
    });
    var prompt = null;
    if (ap && ap.mode === 'field') {
      var near = A.world.poi.nearest(state, ap);
      if (near) {
        var looted = A.world.poi.isLooted(state, near.key, near.poi.id);
        prompt = looted ? { text: 'The ' + POI_NAMES[near.poi.kind] + ' has been searched', kind: 'dim' }
          : { text: 'F - search the ' + POI_NAMES[near.poi.kind], kind: 'ready' };
      } else if (A.world.build.nearestOfKind(state, ap, 'stockpile', cfg.buildings.kinds.stockpile.depositRange)) {
        prompt = { text: 'STOCKPILE - F to drop your resources', kind: 'ready' };
      }
    }
    return {
      list: list,
      current: cur ? zoneVm(state, cur) : null,
      buildings: buildings,
      prompt: prompt,
      restoreAt: cfg.zones.restoreAt,
      thrivingAt: cfg.zones.thrivingAt,
      counts: {
        restored: list.filter(function (z) { return !z.home && (z.state === 'restored' || z.state === 'thriving'); }).length,
        contested: list.filter(function (z) { return z.state === 'contested'; }).length,
        scouted: list.filter(function (z) { return z.revealed && !z.home; }).length
      }
    };
  }

  function clockText(clock) {
    var tod = A.clock.timeOfDay(clock);
    var mins = Math.floor(tod * 24 * 60);
    var hh = Math.floor(mins / 60);
    var mm = mins % 60;
    return (hh < 10 ? '0' : '') + hh + ':' + (mm < 10 ? '0' : '') + mm;
  }

  function rpgVm(state, ap) {
    if (!ap || !ap.rpg || !state.quests) return null;
    var data = A.dataApi.rpg();
    var origin = data.origins[ap.rpg.origin] || { name: ap.rpg.origin, desc: '' };
    var trees = [];
    for (var tid in data.trees) {
      var t = data.trees[tid];
      trees.push({
        id: tid, name: t.name,
        nodes: t.nodes.map(function (n) {
          return {
            id: n.id, name: n.name, desc: n.desc, cost: n.cost || 1, req: n.req || null,
            unlocked: !!(ap.rpg.skills[tid] && ap.rpg.skills[tid][n.id]),
            canUnlock: !!(ap.rpg.points >= (n.cost || 1) && !(ap.rpg.skills[tid] && ap.rpg.skills[tid][n.id]) &&
              (!n.req || (ap.rpg.skills[tid] && ap.rpg.skills[tid][n.req])))
          };
        })
      });
    }
    var gear = data.gearSlots.map(function (slot) {
      var gid = ap.rpg.gear[slot];
      var g = gid && data.gear[gid];
      return { slot: slot, itemId: gid, name: g ? g.name : null };
    });
    var mainBeat = data.quests.main[state.quests.main.beat] || data.quests.main[data.quests.main.length - 1];
    var main = {
      id: state.quests.main.id, status: state.quests.main.status,
      progress: state.quests.main.progress, need: state.quests.main.need,
      name: mainBeat ? mainBeat.name : state.quests.main.id,
      desc: mainBeat ? mainBeat.desc : ''
    };
    return {
      origin: ap.rpg.origin, originName: origin.name, originDesc: origin.desc,
      level: ap.rpg.level, xp: ap.rpg.xp, xpToNext: ap.rpg.xpToNext, points: ap.rpg.points,
      xpFrac: ap.rpg.xpToNext > 0 ? ap.rpg.xp / ap.rpg.xpToNext : 1,
      trees: trees, gear: gear,
      quests: { main: main, active: state.quests.active.slice(), done: state.quests.done.slice() },
      bonuses: A.rpg.bonuses(state, ap.id)
    };
  }

  function build(state, session) {
    var P = A.session.players;
    var M = A.session.permissions;
    var activeId = session.activeId();
    var players = P.list(state).map(function (p) {
      return {
        id: p.id, name: p.name, slot: p.slot, color: p.color, glyph: p.glyph,
        leader: P.isLeader(state, p.id), local: P.isLocal(state, p), active: p.id === activeId,
        mode: p.mode, safe: p.safe, invulnerable: p.invulnerable, suspended: !!p.suspended,
        stance: p.stance, sprinting: p.sprinting, weapon: p.weapon || 'tranq',
        x: p.x, z: p.z, hp: p.hp, maxHp: p.maxHp,
        level: p.rpg ? p.rpg.level : 1
      };
    });
    var ap = P.byId(state, activeId);
    var active = null;
    if (ap) {
      var s = M.safety(state, ap);
      active = {
        id: ap.id, name: ap.name, color: ap.color, glyph: ap.glyph, mode: ap.mode, view: ap.view,
        grounded: ap.grounded, vaulting: !!ap.vaulting,
        leader: P.isLeader(state, ap.id),
        banner: s.inSafeZone ? 'SAFE' : 'EXPOSED',
        detail: s.inSafeZone
          ? (s.invulnerable ? 'Inside Haven - invulnerable while in ' + ap.mode.toUpperCase() : 'Inside Haven - no immunity in FIELD view')
          : s.distanceToSafety + ' m to safety' + (s.exposed ? ' - VULNERABLE in ' + ap.mode.toUpperCase() : ''),
        safety: s
      };
    }
    return {
      tick: state.tick,
      seedText: state.seedText,
      difficulty: state.difficulty,
      players: players,
      active: active,
      clock: { day: state.clock.day, phase: state.clock.phase, text: clockText(state.clock), tod: A.clock.timeOfDay(state.clock) },
      weather: { raining: state.weather.raining, intensity: state.weather.intensity },
      topology: P.topology(state),
      canPause: M.canPause(state),
      canFullscreenDefense: ap ? M.canFullscreenDefense(state, ap.id) : false,
      chunks: { loaded: state.world.loaded.length, radius: state.world.stream.radius, clusters: state.world.stream.clusters },
      marks: state.marks,
      combat: combatVm(state, ap),
      base: baseVm(state, ap),
      zones: zonesVm(state, ap),
      alerts: alertsVm(state),
      tacticalPause: !!(state.meta && state.meta.tacticalPause),
      hardcore: !!(state.meta && state.meta.hardcore),
      rpg: rpgVm(state, ap),
      boss: bossVm(state, ap),
      tutorial: tutorialVm(state),
      hivePrompt: hivePromptVm(state, ap),
      couch: couchVm(state, session)
    };
  }

  function couchVm(state, session) {
    if (!state.couch || !A.session.couch) return null;
    var c = state.couch;
    var rects = A.session.couch.paneRects(c.layout, c.topShare);
    var panes = [];
    for (var i = 0; i < c.panes.length; i++) {
      var pid = c.panes[i];
      var pl = pid ? A.session.players.byId(state, pid) : null;
      panes.push({
        index: i,
        playerId: pid,
        name: pl ? pl.name : null,
        color: pl ? pl.color : null,
        glyph: pl ? pl.glyph : null,
        mode: pl ? pl.mode : null,
        suspended: !!(pl && pl.suspended),
        active: !!(session && pid && session.activeId && session.activeId() === pid),
        rect: rects[i] || null
      });
    }
    var leader = A.session.players.leader(state);
    return {
      layout: c.layout,
      layouts: A.dataApi.balance().couch.layouts.slice(),
      leaderFocus: c.leaderFocus,
      topShare: c.topShare,
      fullscreen: c.fullscreen,
      panes: panes,
      canFullscreen: leader ? A.session.permissions.canFullscreenDefense(state, leader.id) : false
    };
  }

  function bossVm(state, ap) {
    if (!state.combat || !ap) return null;
    var sw = state.combat.swarm;
    var best = null, bd = Infinity;
    for (var i = 0; i < sw.length; i++) {
      if (sw[i].kind !== 'broodmother' || !(sw[i].hp > 0)) continue;
      var d = Math.sqrt((sw[i].x - ap.x) * (sw[i].x - ap.x) + (sw[i].z - ap.z) * (sw[i].z - ap.z));
      if (d < bd) { bd = d; best = sw[i]; }
    }
    if (!best || bd > 60) return null;
    return {
      id: best.id, kind: 'broodmother', name: 'Broodmother',
      hp: best.hp, maxHp: best.maxHp, phase: best.phase || 0, dist: Math.round(bd)
    };
  }

  function tutorialVm(state) {
    var cur = A.session.tutorial.current(state);
    if (!cur) return null;
    return { id: cur.id, text: cur.text, step: state.tutorial.step + 1, total: A.dataApi.tutorial().steps.length };
  }

  function hivePromptVm(state, ap) {
    if (!ap || ap.mode !== 'field' || !A.world.hive) return null;
    var z = A.world.hive.nearestUncleared(state, ap);
    if (!z) return null;
    var chk = A.world.hive.canChallenge(state, z);
    if (chk.ok) return { text: 'F - challenge the Hive (Broodmother)', kind: 'ready' };
    if (chk.reason === 'hive_dormant') {
      return { text: 'Hive dormant - lower infestation to ' + A.dataApi.balance().hive.awakenAt + '% (now ' + Math.round(z.infestation) + '%)', kind: 'dim' };
    }
    return null;
  }

  function zoneLabel(state, key) {
    return state.zones ? zoneName(state, key) + ' (' + key + ')' : key;
  }

  function itemsText(items, lost) {
    if (!items || !items.length) return 'nothing useful';
    return items.map(function (it) { return it.qty + ' ' + itemName(it.itemId); }).join(', ') + (lost ? ' (' + lost + ' left behind: backpack full)' : '');
  }

  // Zone / Map / POI toasts (M4).
  function formatZone(e, state, session) {
    var mine = e.playerId && session.isLocal(e.playerId);
    switch (e.type) {
      case 'zone_revealed': return { text: 'Scouted ' + zoneLabel(state, e.key) + ': tier ' + e.tier + ', ' + e.infestation + '% infested', kind: 'info' };
      case 'zone_changed':
        if (e.to === 'contested') return { text: zoneLabel(state, e.key) + ' CONTESTED - hold the beacon until dawn', kind: 'warn' };
        if (e.to === 'restored' && e.reason !== 'survivors') return { text: zoneLabel(state, e.key) + ' RESTORED!', kind: 'good' };
        if (e.to === 'thriving') return { text: zoneLabel(state, e.key) + ' is THRIVING', kind: 'good' };
        if (e.to === 'infested' && e.reason === 'beacon_withdrawn') return { text: 'Beacon withdrawn - ' + zoneLabel(state, e.key) + ' falls back to the infestation', kind: 'warn' };
        return null;
      case 'beacon_destroyed': return { text: 'BEACON DESTROYED - ' + zoneLabel(state, e.key) + ' lost to the infestation', kind: 'warn' };
      case 'beacon_wave':
        return e.attended ? { text: 'Swarm wave heading for the beacon (' + e.count + ')' + (e.night ? ' - night raid' : ''), kind: 'warn' }
          : { text: 'Unattended beacon in ' + zoneLabel(state, e.key) + ' took ' + e.dmg + ' damage', kind: 'warn' };
      case 'beacon_low': return { text: 'Beacon under 30% - defend it!', kind: 'warn' };
      case 'contest_hold': return { text: 'Dawn: beacon held, but infestation ' + Math.round(e.infestation) + '% > ' + e.need + '% - keep curing', kind: 'warn' };
      case 'building_placed': return { text: nameOf(state, e.playerId) + ' placed a ' + (BUILDING_NAMES[e.kind] || e.kind) + ' in ' + zoneLabel(state, e.key), kind: 'good' };
      case 'building_removed': return { text: (BUILDING_NAMES[e.kind] || e.kind) + ' removed', kind: 'info' };
      case 'poi_looted': return { text: nameOf(state, e.playerId) + ' searched the ' + (POI_NAMES[e.kind] || e.kind) + ': ' + itemsText(e.items, e.lost), kind: e.lost ? 'warn' : 'good' };
      case 'stockpile_deposit': return mine ? { text: 'Dropped ' + itemsText(e.items, 0) + ' at the stockpile', kind: 'good' } : null;
      default: return null;
    }
  }

  function formatOrders(e, state, session) {
    switch (e.type) {
      case 'survivor_order':
        return { text: (e.order || 'order') + ' -> squad', kind: 'info' };
      case 'survivor_role':
        return { text: 'Role set to ' + e.role, kind: 'info' };
      case 'survivor_stance':
        return { text: 'Stance: ' + (e.preset || e.stance), kind: 'info' };
      case 'survivor_died':
        return { text: (e.name || 'A survivor') + ' fell' + (e.perkId ? ' - perk lost' : ''), kind: 'warn' };
      case 'survivor_left_morale':
        return { text: (e.name || 'A survivor') + ' left (morale ' + Math.round((e.morale || 0) * 100) + '%)', kind: 'warn' };
      case 'tactical_pause':
        return { text: e.on ? 'TACTICAL PAUSE' : 'Resumed', kind: e.on ? 'warn' : 'info' };
      default: return null;
    }
  }

  // Defense / raid toasts (M5). Turret shots are silent; breaches and forecasts are loud.
  function formatDefense(e, state, session) {
    switch (e.type) {
      case 'defense_placed':
        return { text: nameOf(state, e.playerId) + ' built a ' + (DEFENSE_NAMES[e.kind] || e.kind), kind: 'good' };
      case 'defense_removed':
        return { text: (DEFENSE_NAMES[e.kind] || e.kind) + ' removed', kind: 'info' };
      case 'raid_forecast':
        return { text: 'Watchtower: tonight\'s raid from the ' + e.side + ' (strength ' + e.strength + ', ' + e.size + ' swarm)', kind: 'warn' };
      case 'raid_start':
        return { text: 'RAID! Swarm from the ' + e.side + ' - strength ' + e.strength, kind: 'warn' };
      case 'raid_wave':
        return e.unattended ? { text: 'Unattended raid grinding the ' + e.side + ' perimeter', kind: 'warn' }
          : { text: e.count + ' swarm closing on the ' + e.side + ' wall', kind: 'warn' };
      case 'wall_breached':
        return { text: (DEFENSE_NAMES[e.kind] || e.kind) + ' BREACHED', kind: 'warn' };
      case 'hq_hit':
        return e.hp / e.maxHp < 0.4 ? { text: 'HQ core under fire (' + Math.round(e.hp) + '/' + e.maxHp + ')', kind: 'warn' } : null;
      case 'hq_breached':
        return { text: 'HQ CORE BREACHED - the outpost nearly fell', kind: 'warn' };
      case 'raid_end':
        return {
          text: e.survived
            ? ('Dawn report: raid survived. Walls lost ' + e.wallsBroken + ', HQ ' + Math.round(e.hqHp) + ' hp')
            : ('Dawn report: heavy losses. Walls lost ' + e.wallsBroken + ', HQ ' + Math.round(e.hqHp) + ' hp'),
          kind: e.survived ? 'good' : 'warn'
        };
      case 'trap_trigger':
        return { text: (DEFENSE_NAMES[e.kind] || e.kind) + ' triggered', kind: 'info' };
      default: return null;
    }
  }

  function hostName(state, id) {
    var h = state.combat ? A.combat.core.byId(state.combat.hosts, id) : null;
    return h ? KIND_NAMES[h.kind] : 'Host';
  }

  // Combat toasts; player-specific ones only for this machine's players.
  function formatCombat(e, state, session) {
    var mine = e.playerId && session.isLocal(e.playerId);
    switch (e.type) {
      case 'host_stunned': return { text: KIND_NAMES[e.kind] + ' subdued - get close and HOLD E', kind: 'good' };
      case 'host_hit': return mine ? { text: hostName(state, e.hostId) + ' resists: ' + e.darts + '/' + e.needed + ' darts', kind: 'warn' } : null;
      case 'host_shoved': return mine ? { text: hostName(state, e.hostId) + ' shoved back', kind: 'info' } : null;
      case 'host_woke': return { text: hostName(state, e.hostId) + ' woke up', kind: 'warn' };
      case 'howler_scream': return { text: 'A Howler screams - the swarm is listening', kind: 'warn' };
      case 'administer_start': return mine ? { text: 'Administering antidote... (loud!)', kind: 'info' } : null;
      case 'administer_cancel': return mine ? { text: 'Antidote cancelled (' + (CANCEL_TEXT[e.reason] || e.reason) + ')', kind: 'warn' } : null;
      case 'no_antidote': return mine ? { text: 'No antidote vials - restock in the Haven', kind: 'warn' } : null;
      case 'stabilize_start': return { text: 'Stabilizing - protect the patient!', kind: 'warn' };
      case 'swarm_wave': return { text: 'Swarm wave ' + (e.wave + 1) + ' incoming (' + e.count + ')', kind: 'warn' };
      case 'host_restored': return { text: 'Patient restored!', kind: 'good' };
      case 'greet': return { text: '"' + e.line + '"', kind: 'good' };
      case 'host_lost': return { text: 'Patient lost (' + (e.reason === 'swarm' ? 'the swarm got through' : 'you were overwhelmed') + ')', kind: 'warn' };
      case 'host_departed': return { text: 'A restored host wandered off', kind: 'info' };
      case 'escort_start': return { text: 'Escort them back to the HQ', kind: 'info' };
      case 'escort_waiting': return mine ? { text: 'Your escort is waiting where you fell - go back for them', kind: 'warn' } : null;
      case 'escort_resumed': return { text: nameOf(state, e.playerId) + ' picked up a waiting escort', kind: 'good' };
      case 'appeal_start': return { text: 'At the HQ: the ' + KIND_NAMES[e.kind] + ' is deciding whether to stay...', kind: 'info' };
      case 'survivor_joined': return { text: e.name + ' (' + KIND_NAMES[e.kind] + ') joins the HQ as ' + e.role + (e.perkId ? ' - perk: ' + perkName(e.perkId) : ''), kind: 'good' };
      case 'appeal_failed': return { text: 'The ' + KIND_NAMES[e.kind] + ' decided not to stay', kind: 'warn' };
      case 'crafted': return mine ? { text: 'Crafted ' + e.qty + 'x ' + itemName(e.itemId) + (e.toStash ? ' (' + e.toStash + ' to the stash)' : ''), kind: 'good' } : null;
      case 'overwhelmed': return { text: nameOf(state, e.playerId) + ' was OVERWHELMED - back at the Haven', kind: 'warn' };
      case 'no_ammo': return mine ? { text: 'Out of ammo - restock in the Haven', kind: 'warn' } : null;
      case 'resupplied': return mine ? { text: nameOf(state, e.playerId) + ' restocked at the Haven', kind: 'info' } : null;
      case 'gadget_used': return mine ? { text: e.gadget === 'stim' ? 'Stim: +health' : 'Flare thrown - the swarm keeps away', kind: 'info' } : null;
      case 'weapon_changed': return null;
      case 'level_up': return mine ? { text: 'Level up! You are now level ' + e.level + ' (+1 skill point)', kind: 'good' } : null;
      case 'skill_unlocked': return mine ? { text: 'Skill unlocked: ' + e.node, kind: 'good' } : null;
      case 'quest_ready': return { text: 'Quest: ' + (e.name || e.questId), kind: 'info' };
      case 'quest_done': return { text: 'Quest complete: ' + e.questId, kind: 'good' };
      case 'gear_equipped': return mine ? { text: 'Equipped ' + itemName(e.itemId) + ' (' + e.slot + ')', kind: 'info' } : null;
      case 'xp_gain': return null;
      case 'hive_awakened': return { text: 'Hive awakened - the Broodmother rises!', kind: 'warn' };
      case 'boss_phase': return { text: 'Broodmother enraged (phase ' + e.phase + ') - adds incoming', kind: 'warn' };
      case 'boss_killed': return { text: 'Broodmother slain - hive cleared', kind: 'good' };
      case 'hive_cleared': return { text: 'Hive cleared in ' + zoneLabel(state, e.key), kind: 'good' };
      case 'player_dead': return mine ? { text: 'You fell. Hardcore - permanent death.', kind: 'warn' } : { text: nameOf(state, e.playerId) + ' has fallen (Hardcore)', kind: 'warn' };
      case 'tutorial_done': return e.skipped ? { text: 'Tutorial skipped', kind: 'info' } : { text: 'Tutorial complete', kind: 'good' };
      case 'layout_changed': return { text: 'Layout ' + e.layout, kind: 'info' };
      case 'fullscreen_defense': return e.on
        ? { text: 'Fullscreen Defense - others suspended', kind: 'warn' }
        : { text: 'Fullscreen Defense ended (' + (e.reason || 'exit') + ')', kind: 'info' };
      case 'grace_started': return { text: 'Safe return grace', kind: 'good' };
      case 'player_suspended': return e.on
        ? { text: 'Suspended for fullscreen Defense', kind: 'warn' }
        : null;
      default: return null;
    }
  }

  function perkName(id) {
    var pk = A.dataApi.perk(id);
    return pk ? pk.name + ' (' + pk.desc.replace(/\.$/, '').toLowerCase() + ')' : id;
  }

  function lootText(e) {
    if (!e.items || !e.items.length) return 'loot';
    return e.items.map(function (it) { return it.qty + ' ' + itemName(it.itemId); }).join(', ') + (e.lost ? ' (' + e.lost + ' left behind: backpack full)' : '');
  }

  function nameOf(state, id) {
    var p = A.session.players.byId(state, id);
    return p ? p.name : id;
  }

  // Returns {text, kind} or null. Rejections are only shown for this machine's players.
  function formatEvent(e, state, session) {
    switch (e.type) {
      case 'cmd_rejected':
        if (!session.isLocal(e.playerId) || e.cmdType === 'input') return null;
        return { text: nameOf(state, e.playerId) + ': ' + e.cmdType + ' refused (' + (REASONS[e.reason] || e.reason) + ')', kind: 'warn' };
      case 'leader_changed':
        return e.to ? { text: 'Leader is now ' + nameOf(state, e.to), kind: 'info' } : null;
      case 'mode_changed':
        return { text: nameOf(state, e.playerId) + ' -> ' + e.mode.toUpperCase(), kind: 'info' };
      case 'mode_forced':
        return { text: nameOf(state, e.playerId) + ' left Defense (' + e.reason + ')', kind: 'warn' };
      case 'dawn': return { text: 'Dawn - day ' + e.day, kind: 'info' };
      case 'dusk': return { text: 'Dusk falls', kind: 'warn' };
      case 'loot_taken': return { text: nameOf(state, e.playerId) + ' took ' + lootText(e), kind: e.lost ? 'warn' : 'info' };
      case 'nest_cured': return { text: nameOf(state, e.playerId) + ' cured a nest', kind: 'info' };
      case 'difficulty_changed': return { text: 'Difficulty: ' + e.level, kind: 'info' };
      case 'weather_changed': return { text: e.raining ? 'Rain is coming in' : 'The rain clears', kind: 'info' };
      case 'view_changed':
        return session.isLocal(e.playerId) ? { text: nameOf(state, e.playerId) + ': ' + (e.view === 'third' ? 'third' : 'first') + ' person', kind: 'info' } : null;
      case 'hard_landing':
        return session.isLocal(e.playerId) ? { text: nameOf(state, e.playerId) + ': hard landing (' + e.height.toFixed(1) + ' m)', kind: 'warn' } : null;
      default: return formatZone(e, state, session) || formatDefense(e, state, session) || formatOrders(e, state, session) || formatCombat(e, state, session);
    }
  }

  A.connector = A.connector || {};
  A.connector.hud = {
    build: build, formatEvent: formatEvent, zoneName: zoneName,
    BUILDING_NAMES: BUILDING_NAMES, DEFENSE_NAMES: DEFENSE_NAMES
  };
})(globalThis);
