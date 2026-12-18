/* ANTIDOTE engine: registered command types. Every entry MUST declare leaderOnly (test T08). */
(function (root) {
  'use strict';
  var A = root.ANTIDOTE = root.ANTIDOTE || {};

  function finiteIn(v, lo, hi) { return typeof v === 'number' && isFinite(v) && v >= lo && v <= hi; }
  function optBool(v) { return v === undefined || typeof v === 'boolean'; }

  var defs = {};

  function register(def) {
    if (typeof def.leaderOnly !== 'boolean') throw new Error('[Engine:commandset] ' + def.type + ' must declare leaderOnly');
    defs[def.type] = def;
  }

  // Mouse deltas in pixels per command; the per-tick sum is clamped to the same bound.
  var LOOK_MAX = 4000;

  function clampLook(v) { return Math.max(-LOOK_MAX, Math.min(LOOK_MAX, v)); }

  // Held state (move, sprint, crouch, jump, vault) replaces the intent. Look deltas and jump/vault
  // presses accumulate until the next tick consumes them, so a press and release that land in the
  // same tick still count.
  register({
    type: 'input',
    leaderOnly: false,
    validate: function (p) {
      var keys = ['mx', 'mz', 'turn'];
      for (var i = 0; i < keys.length; i++) {
        if (p[keys[i]] !== undefined && !finiteIn(p[keys[i]], -1, 1)) return 'bad_payload';
      }
      var look = ['lookDx', 'lookDy'];
      for (var j = 0; j < look.length; j++) {
        if (p[look[j]] !== undefined && !finiteIn(p[look[j]], -LOOK_MAX, LOOK_MAX)) return 'bad_payload';
      }
      if (!optBool(p.sprint) || !optBool(p.crouch) || !optBool(p.jump) || !optBool(p.vault) || !optBool(p.aim)) return 'bad_payload';
      return null;
    },
    apply: function (state, cmd) {
      var pl = A.session.players.byId(state, cmd.playerId);
      if (pl.suspended) return { ok: false, reason: 'suspended' };
      var p = cmd.payload;
      var prev = pl.intent;
      pl.intent = {
        mx: p.mx || 0, mz: p.mz || 0, turn: p.turn || 0, sprint: !!p.sprint, crouch: !!p.crouch,
        jump: !!p.jump, vault: !!p.vault,
        jumpTap: !!prev.jumpTap || !!p.jump, vaultTap: !!prev.vaultTap || !!p.vault,
        lookDx: clampLook((prev.lookDx || 0) + (p.lookDx || 0)),
        lookDy: clampLook((prev.lookDy || 0) + (p.lookDy || 0))
      };
      pl.aim = !!p.aim && pl.mode === 'field';
      return { ok: true };
    }
  });

  // ---- M2 combat. None are leaderOnly: every player fights and restores. ----

  function fieldPlayer(state, cmd) {
    var pl = A.session.players.byId(state, cmd.playerId);
    return pl.mode === 'field' ? pl : null;
  }

  // Queued; resolved by combat.step after movement so the shot uses this tick's look.
  register({
    type: 'fire',
    leaderOnly: false,
    validate: function () { return null; },
    apply: function (state, cmd) {
      var pl = fieldPlayer(state, cmd);
      if (!pl) return { ok: false, reason: 'wrong_mode' };
      pl.fireReq = true;
      return { ok: true };
    }
  });

  register({
    type: 'reload',
    leaderOnly: false,
    validate: function () { return null; },
    apply: function (state, cmd) {
      var pl = fieldPlayer(state, cmd);
      if (!pl) return { ok: false, reason: 'wrong_mode' };
      var events = [];
      var res = A.combat.weapons.startReload(state, pl, events);
      return res.ok ? { ok: true, events: events } : res;
    }
  });

  register({
    type: 'setWeapon',
    leaderOnly: false,
    validate: function (p) { return A.combat.weapons.WEAPONS.indexOf(p.weapon) < 0 ? 'bad_payload' : null; },
    apply: function (state, cmd) {
      var pl = fieldPlayer(state, cmd);
      if (!pl) return { ok: false, reason: 'wrong_mode' };
      return A.combat.weapons.setWeapon(pl, cmd.payload.weapon);
    }
  });

  register({
    type: 'useGadget',
    leaderOnly: false,
    validate: function (p) {
      return p.gadget === undefined || A.combat.weapons.GADGETS.indexOf(p.gadget) >= 0 ? null : 'bad_payload';
    },
    apply: function (state, cmd) {
      var pl = A.session.players.byId(state, cmd.playerId);
      return A.combat.weapons.useGadget(state, pl, cmd.payload.gadget);
    }
  });

  register({
    type: 'setGadget',
    leaderOnly: false,
    validate: function (p) { return A.combat.weapons.GADGETS.indexOf(p.gadget) < 0 ? 'bad_payload' : null; },
    apply: function (state, cmd) { return A.combat.weapons.setGadget(A.session.players.byId(state, cmd.playerId), cmd.payload.gadget); }
  });

  // Hold E: {hold: true} on press, {hold: false} on release. combat.step starts/continues/cancels.
  register({
    type: 'administer',
    leaderOnly: false,
    validate: function (p) { return typeof p.hold === 'boolean' ? null : 'bad_payload'; },
    apply: function (state, cmd) { return A.combat.restore.setHeld(A.session.players.byId(state, cmd.playerId), cmd.payload.hold); }
  });

  register({
    type: 'setView',
    leaderOnly: false,
    validate: function (p) { return p.view === 'first' || p.view === 'third' ? null : 'bad_payload'; },
    apply: function (state, cmd) {
      var pl = A.session.players.byId(state, cmd.playerId);
      if (pl.mode !== 'field') return { ok: false, reason: 'wrong_mode' };
      if (pl.view === cmd.payload.view) return { ok: true };
      pl.view = cmd.payload.view;
      return { ok: true, events: [{ type: 'view_changed', playerId: pl.id, view: pl.view }] };
    }
  });

  register({
    type: 'setMode',
    leaderOnly: false, // 'defense' is leader-only; enforced per mode in permissions.setMode
    validate: function (p) { return A.session.permissions.MODES.indexOf(p.mode) < 0 ? 'bad_mode' : null; },
    apply: function (state, cmd) { return A.session.permissions.setMode(state, cmd.playerId, cmd.payload.mode); }
  });

  register({
    type: 'passLeadership',
    leaderOnly: true,
    validate: function (p) {
      return p.toSlot === undefined || Number.isInteger(p.toSlot) ? null : 'bad_payload';
    },
    apply: function (state, cmd) { return A.session.players.passLeadership(state, cmd.playerId, cmd.payload.toSlot); }
  });

  register({
    type: 'setDifficulty',
    leaderOnly: true,
    validate: function (p) {
      return Object.prototype.hasOwnProperty.call(A.dataApi.bal('difficulty.levels'), p.level) ? null : 'bad_payload';
    },
    apply: function (state, cmd) {
      var from = state.difficulty;
      state.difficulty = cmd.payload.level;
      return { ok: true, events: [{ type: 'difficulty_changed', from: from, level: state.difficulty }] };
    }
  });

  register({
    type: 'markPoi',
    leaderOnly: false,
    validate: function (p) {
      var lim = A.dataApi.bal('world.limit');
      return finiteIn(p.x, -lim, lim) && finiteIn(p.z, -lim, lim) ? null : 'bad_payload';
    },
    apply: function (state, cmd) {
      var list = state.marks[cmd.playerId] = state.marks[cmd.playerId] || [];
      list.push({ x: Math.round(cmd.payload.x * 10) / 10, z: Math.round(cmd.payload.z * 10) / 10 });
      if (list.length > 8) list.shift();
      var events = [];
      if (state.zones) A.world.zones.scoutMark(state, cmd.payload.x, cmd.payload.z, cmd.playerId, events);
      return { ok: true, events: events };
    }
  });

  // Loot crate / nest first (M0), then a POI interior, then a stockpile deposit (M4), then hive.
  register({
    type: 'interact',
    leaderOnly: false,
    validate: function () { return null; },
    apply: function (state, cmd) {
      var res = A.world.chunks.interact(state, cmd.playerId);
      if (res.ok) { A.base.core.onInteract(state, res.events); return res; }
      if (res.reason !== 'nothing_here') return res;
      var pl = A.session.players.byId(state, cmd.playerId);
      var poi = A.world.poi.interact(state, pl);
      if (poi && poi.ok) return poi;
      var dep = A.world.build.deposit(state, pl);
      if (dep && dep.ok) return dep;
      var hive = A.world.hive.challenge(state, pl);
      if (hive && hive.ok) return hive;
      return poi || dep || (hive && !hive.ok && hive.reason !== 'no_hive' ? hive : res);
    }
  });

  // ---- M4 Map building placement. Leader only, from Map mode; validity in world.build.check. ----

  register({
    type: 'mapPlace',
    leaderOnly: true,
    validate: function (p) {
      var lim = A.dataApi.bal('world.limit');
      if (A.world.build.KINDS.indexOf(p.kind) < 0) return 'bad_payload';
      return finiteIn(p.x, -lim, lim) && finiteIn(p.z, -lim, lim) ? null : 'bad_payload';
    },
    apply: function (state, cmd) {
      return A.world.build.place(state, A.session.players.byId(state, cmd.playerId), cmd.payload);
    }
  });

  register({
    type: 'mapCancel',
    leaderOnly: true,
    validate: function (p) { return typeof p.id === 'string' && p.id.length < 32 ? null : 'bad_payload'; },
    apply: function (state, cmd) {
      return A.world.build.cancel(state, A.session.players.byId(state, cmd.playerId), cmd.payload.id);
    }
  });

  // ---- M6 Survivors RTS. Orders from Map (or any mode while tactical pause). Pause needs canPause.

  register({
    type: 'setTacticalPause',
    leaderOnly: false,
    validate: function (p) { return typeof p.on === 'boolean' ? null : 'bad_payload'; },
    apply: function (state, cmd) {
      if (!A.session.permissions.canPause(state)) return { ok: false, reason: 'pause_denied' };
      if (!state.meta) state.meta = { saveVersion: A.base.core.SAVE_VERSION };
      var on = !!cmd.payload.on;
      if (!!state.meta.tacticalPause === on) return { ok: true };
      state.meta.tacticalPause = on;
      return { ok: true, events: [{ type: 'tactical_pause', on: on, playerId: cmd.playerId }] };
    }
  });

  register({
    type: 'survivorOrder',
    leaderOnly: true,
    validate: function (p) {
      if (!Array.isArray(p.ids) || !p.ids.length || p.ids.length > 16) return 'bad_payload';
      for (var i = 0; i < p.ids.length; i++) if (typeof p.ids[i] !== 'string' || p.ids[i].length > 32) return 'bad_payload';
      if (A.base.orders.ORDERS().indexOf(p.order) < 0) return 'bad_payload';
      var lim = A.dataApi.bal('world.limit');
      if (p.x !== undefined && !finiteIn(p.x, -lim, lim)) return 'bad_payload';
      if (p.z !== undefined && !finiteIn(p.z, -lim, lim)) return 'bad_payload';
      if (p.targetId !== undefined && (typeof p.targetId !== 'string' || p.targetId.length > 32)) return 'bad_payload';
      return null;
    },
    apply: function (state, cmd) {
      return A.base.orders.issueOrder(state, A.session.players.byId(state, cmd.playerId), cmd.payload);
    }
  });

  register({
    type: 'setSurvivorRole',
    leaderOnly: true,
    validate: function (p) {
      if (typeof p.id !== 'string' || p.id.length > 32) return 'bad_payload';
      return A.base.orders.ROLES().indexOf(p.role) < 0 ? 'bad_payload' : null;
    },
    apply: function (state, cmd) {
      return A.base.orders.setRole(state, cmd.payload.id, cmd.payload.role);
    }
  });

  register({
    type: 'setStance',
    leaderOnly: true,
    validate: function (p) {
      if (!Array.isArray(p.ids) || !p.ids.length || p.ids.length > 16) return 'bad_payload';
      var ok = A.base.orders.STANCES().indexOf(p.stance) >= 0 || p.stance === 'auto_defend' || p.stance === 'auto_work';
      return ok ? null : 'bad_payload';
    },
    apply: function (state, cmd) {
      return A.base.orders.setStance(state, cmd.payload.ids, cmd.payload.stance);
    }
  });

  // ---- M5 Defense fortifications. Leader only, from Defense mode; validity in world.defense.check.

  register({
    type: 'defPlace',
    leaderOnly: true,
    validate: function (p) {
      var lim = A.dataApi.bal('world.limit');
      if (A.world.defense.KINDS.indexOf(p.kind) < 0) return 'bad_payload';
      return finiteIn(p.x, -lim, lim) && finiteIn(p.z, -lim, lim) ? null : 'bad_payload';
    },
    apply: function (state, cmd) {
      return A.world.defense.place(state, A.session.players.byId(state, cmd.playerId), cmd.payload);
    }
  });

  register({
    type: 'defCancel',
    leaderOnly: true,
    validate: function (p) { return typeof p.id === 'string' && p.id.length < 32 ? null : 'bad_payload'; },
    apply: function (state, cmd) {
      return A.world.defense.cancel(state, A.session.players.byId(state, cmd.playerId), cmd.payload.id);
    }
  });

  // ---- M3 outpost. Not leaderOnly: everyone manages their own pack, the shared stash and crafting.
  // Allowed in any mode (the stash/workshop range check is the gate).

  register({
    type: 'invMove',
    leaderOnly: false,
    validate: function (p) { return A.base.inventory.validateMove(p); },
    apply: function (state, cmd) {
      var pl = A.session.players.byId(state, cmd.playerId);
      A.base.core.equipPlayer(pl);
      return A.base.inventory.invMove(state, pl, cmd.payload);
    }
  });

  register({
    type: 'craft',
    leaderOnly: false,
    validate: function (p) { return typeof p.recipeId === 'string' && A.dataApi.recipe(p.recipeId) ? null : 'bad_payload'; },
    apply: function (state, cmd) {
      var pl = A.session.players.byId(state, cmd.playerId);
      A.base.core.equipPlayer(pl);
      return A.base.craft.craft(state, pl, cmd.payload.recipeId);
    }
  });

  register({
    type: 'leave',
    leaderOnly: false,
    validate: function () { return null; },
    apply: function (state, cmd) { return A.session.players.remove(state, cmd.playerId); }
  });

  // ---- M7 RPG. Unlock skills / equip gear; origin is chosen at addPlayer. ----

  register({
    type: 'unlockSkill',
    leaderOnly: false,
    validate: function (p) {
      return typeof p.tree === 'string' && typeof p.node === 'string' && p.tree.length < 32 && p.node.length < 32
        ? null : 'bad_payload';
    },
    apply: function (state, cmd) {
      return A.rpg.unlockSkill(state, A.session.players.byId(state, cmd.playerId), cmd.payload.tree, cmd.payload.node);
    }
  });

  register({
    type: 'equipGear',
    leaderOnly: false,
    validate: function (p) {
      if (typeof p.slot !== 'string' || p.slot.length > 24) return 'bad_payload';
      if (!Number.isInteger(p.invIndex) || p.invIndex < 0 || p.invIndex > 255) return 'bad_payload';
      return null;
    },
    apply: function (state, cmd) {
      return A.rpg.equipGear(state, A.session.players.byId(state, cmd.playerId), cmd.payload.slot, cmd.payload.invIndex);
    }
  });

  register({
    type: 'unequipGear',
    leaderOnly: false,
    validate: function (p) {
      return typeof p.slot === 'string' && p.slot.length <= 24 ? null : 'bad_payload';
    },
    apply: function (state, cmd) {
      return A.rpg.unequipGear(state, A.session.players.byId(state, cmd.playerId), cmd.payload.slot);
    }
  });

  // ---- M8 Hive / tutorial ----

  register({
    type: 'challengeHive',
    leaderOnly: false,
    validate: function () { return null; },
    apply: function (state, cmd) {
      return A.world.hive.challenge(state, A.session.players.byId(state, cmd.playerId));
    }
  });

  register({
    type: 'skipTutorial',
    leaderOnly: false,
    validate: function () { return null; },
    apply: function (state) { return A.session.tutorial.skip(state); }
  });

  register({
    type: 'tutorialHint',
    leaderOnly: false,
    validate: function (p) {
      return p.kind === 'inventory' || p.kind === 'character' ? null : 'bad_payload';
    },
    apply: function (state, cmd) {
      var ev = A.session.tutorial.markHint(state, cmd.payload.kind);
      return { ok: true, events: ev };
    }
  });

  // ---- M9 Couch co-op ----

  register({
    type: 'setLayout',
    leaderOnly: true,
    validate: function (p) {
      return A.dataApi.balance().couch.layouts.indexOf(p.layout) < 0 ? 'bad_payload' : null;
    },
    apply: function (state, cmd) { return A.session.couch.setLayout(state, cmd.payload.layout); }
  });

  register({
    type: 'setLeaderFocus',
    leaderOnly: true,
    validate: function (p) { return typeof p.on === 'boolean' ? null : 'bad_payload'; },
    apply: function (state, cmd) { return A.session.couch.setLeaderFocus(state, cmd.payload.on); }
  });

  register({
    type: 'setTopShare',
    leaderOnly: true,
    validate: function (p) { return typeof p.share === 'number' ? null : 'bad_payload'; },
    apply: function (state, cmd) { return A.session.couch.setTopShare(state, cmd.payload.share); }
  });

  register({
    type: 'assignPane',
    leaderOnly: true,
    validate: function (p) {
      if (!Number.isInteger(p.pane) || p.pane < 0) return 'bad_payload';
      if (p.playerId !== undefined && p.playerId !== null && typeof p.playerId !== 'string') return 'bad_payload';
      return null;
    },
    apply: function (state, cmd) {
      return A.session.couch.assignPane(state, cmd.payload.pane, cmd.payload.playerId);
    }
  });

  register({
    type: 'setFullscreenDefense',
    leaderOnly: true,
    validate: function (p) { return typeof p.on === 'boolean' ? null : 'bad_payload'; },
    apply: function (state, cmd) {
      return A.session.couch.setFullscreenDefense(state, cmd.payload.on);
    }
  });

  A.session = A.session || {};
  A.session.commandset = {
    get: function (type) { return Object.prototype.hasOwnProperty.call(defs, type) ? defs[type] : null; },
    types: function () { return Object.keys(defs).sort(); },
    register: register
  };
})(globalThis);
