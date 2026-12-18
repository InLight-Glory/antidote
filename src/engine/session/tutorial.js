/* ANTIDOTE engine: short tip-rail tutorial (M8). Steps come from data/tutorial.json.
   Advances on mode/events/ticks; skippable. Disabled when hardcore or loaded saves. */
(function (root) {
  'use strict';
  var A = root.ANTIDOTE = root.ANTIDOTE || {};

  function steps() { return A.dataApi.tutorial().steps; }

  function createState(opts) {
    var o = opts || {};
    if (o.hardcore || o.skip) {
      return { step: steps().length, done: [], skipped: true, active: false, holdUntil: 0 };
    }
    return { step: 0, done: [], skipped: false, active: true, holdUntil: 0 };
  }

  function migrate(state) {
    if (!state.tutorial) {
      state.tutorial = createState({ skip: true });
    }
  }

  function current(state) {
    var t = state.tutorial;
    if (!t || !t.active || t.skipped) return null;
    var list = steps();
    if (t.step < 0 || t.step >= list.length) return null;
    return list[t.step];
  }

  function advance(state, reason, events) {
    var t = state.tutorial;
    if (!t || !t.active || t.skipped) return;
    var list = steps();
    if (t.step >= list.length) { t.active = false; return; }
    var cur = list[t.step];
    t.done.push(cur.id);
    events.push({ type: 'tutorial_step', id: cur.id, next: t.step + 1 < list.length ? list[t.step + 1].id : null, reason: reason });
    t.step++;
    if (t.step >= list.length) {
      t.active = false;
      events.push({ type: 'tutorial_done' });
      return;
    }
    var next = list[t.step];
    t.holdUntil = next.after ? state.tick + next.after : 0;
  }

  function skip(state) {
    var t = state.tutorial;
    if (!t || t.skipped) return { ok: true };
    t.skipped = true;
    t.active = false;
    t.step = steps().length;
    return { ok: true, events: [{ type: 'tutorial_done', skipped: true }] };
  }

  function onEvents(state, prior, events) {
    var t = state.tutorial;
    if (!t || !t.active || t.skipped) return;
    var cur = current(state);
    if (!cur) return;
    var adv = cur.advance;
    for (var i = 0; i < prior.length; i++) {
      var e = prior[i];
      if (adv === 'host_restored' && e.type === 'host_restored') { advance(state, e.type, events); return; }
      if (adv === 'hive_cleared' && e.type === 'hive_cleared') { advance(state, e.type, events); return; }
      if (adv === 'mode_map' && e.type === 'mode_changed' && e.mode === 'map') { advance(state, e.type, events); return; }
    }
  }

  function step(state, dt, prior) {
    var events = [];
    if (!state.tutorial) migrate(state);
    var t = state.tutorial;
    if (!t.active || t.skipped) return events;
    onEvents(state, prior || [], events);
    var cur = current(state);
    if (!cur) return events;
    if (cur.advance === 'tick' || cur.advance === 'inv_hint' || cur.advance === 'char_hint') {
      if (t.holdUntil && state.tick >= t.holdUntil) advance(state, 'tick', events);
      else if (!t.holdUntil && cur.after) t.holdUntil = state.tick + cur.after;
    }
    return events;
  }

  // Soft hints: opening inv/char from the view can nudge matching steps via host.submit skip —
  // connectors call markHint(state, 'inventory'|'character').
  function markHint(state, kind) {
    var cur = current(state);
    if (!cur) return [];
    var events = [];
    if (kind === 'inventory' && cur.advance === 'inv_hint') advance(state, 'inventory', events);
    if (kind === 'character' && cur.advance === 'char_hint') advance(state, 'character', events);
    return events;
  }

  A.session = A.session || {};
  A.session.tutorial = {
    createState: createState,
    migrate: migrate,
    current: current,
    skip: skip,
    step: step,
    markHint: markHint
  };
})(globalThis);
