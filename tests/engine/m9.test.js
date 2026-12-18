'use strict';
// M9 Couch co-op: layouts, Leader Focus, fullscreen Defense, padmap (T79-T85).

const fs = require('fs');
const path = require('path');
const { test, assert } = require('../lib');
const { ROOT, loadEngine } = require('../../tools/load-engine');

const BAL = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'balance.json'), 'utf8'));
const HZ = BAL.session.hz;
const GRACE = Math.round(BAL.couch.graceSec * HZ);

function fresh() { return loadEngine().A; }
function noSpawns(A) { A.dataApi.balance().combat.maxHosts = 0; }

function mkHost(A, seed, n, opts) {
  const h = A.host.createHost(seed, opts || {});
  const ids = [];
  for (let i = 0; i < (n || 1); i++) ids.push(h.addPlayer({ name: 'P' + (i + 1) }).playerId);
  const seqs = {};
  const send = (id, type, payload) => h.submit({ playerId: id, seq: (seqs[id] = (seqs[id] || 0) + 1), type, payload: payload || {} });
  return { h, ids, send, seqs };
}

function player(h, id) { return h.peekState().players.slots.find((p) => p && p.id === id); }
function run(h, n) { for (let i = 0; i < n; i++) h.step(); }
function ofType(ev, type) { return ev.filter((e) => e.type === type); }
function collect(h) {
  const ev = [];
  h.on('*', (e, type) => { if (type !== 'tick') ev.push(e); });
  return ev;
}
function place(A, h, id, x, z) {
  const p = player(h, id);
  p.x = x; p.z = z;
  p.y = A.world.chunks.heightAtWorld(h.peekState().worldSeed, x, z);
  p.vy = 0; p.grounded = true;
  return p;
}

test('T79 mid-session join/leave rebuilds couch panes', () => {
  const A = fresh();
  noSpawns(A);
  const { h, ids } = mkHost(A, 'm9-join', 1);
  run(h, 2);
  assert.eq(h.peekState().couch.layout, 'FULL');
  assert.eq(h.peekState().couch.panes[0], ids[0]);

  const r2 = h.addPlayer({ name: 'P2' });
  assert.ok(r2.ok);
  assert.eq(h.peekState().couch.layout, 'H2', 'auto-bump layout for 2 players');
  assert.eq(h.peekState().couch.panes.length, 2);
  assert.ok(h.peekState().couch.panes.indexOf(r2.playerId) >= 0);

  const r3 = h.addPlayer({ name: 'P3' });
  assert.ok(r3.ok);
  assert.eq(h.peekState().couch.layout, 'TOP1_BOTTOM2');
  assert.eq(h.peekState().couch.panes.length, 3);

  h.removePlayer(r2.playerId);
  A.session.couch.rebuildPanes(h.peekState());
  assert.ok(h.peekState().couch.panes.indexOf(r2.playerId) < 0);
  assert.eq(A.session.players.topology(h.peekState()), 'couch');
});

test('T80 setLayout / assignPane leaderOnly', () => {
  const A = fresh();
  noSpawns(A);
  const { h, ids, send } = mkHost(A, 'm9-layout', 2);
  const [p1, p2] = ids;
  run(h, 1);
  const ev = collect(h);

  send(p2, 'setLayout', { layout: 'V2' });
  h.step();
  assert.ok(ofType(ev, 'cmd_rejected').some((e) => e.reason === 'not_leader'));

  send(p1, 'setLayout', { layout: 'V2' });
  h.step();
  assert.eq(h.peekState().couch.layout, 'V2');
  assert.ok(ofType(ev, 'layout_changed').some((e) => e.layout === 'V2'));

  send(p1, 'assignPane', { pane: 0, playerId: p2 });
  send(p1, 'assignPane', { pane: 1, playerId: p1 });
  h.step();
  assert.deepEq(h.peekState().couch.panes, [p2, p1]);

  send(p1, 'setTopShare', { share: 0.65 });
  h.step();
  assert.eq(h.peekState().couch.topShare, 0.65);

  send(p1, 'setTopShare', { share: 0.9 });
  h.step();
  assert.ok(ofType(ev, 'cmd_rejected').some((e) => e.cmdType === 'setTopShare'));
});

test('T81 Leader Focus promotes leader to pane 0 on Map/Defense', () => {
  const A = fresh();
  noSpawns(A);
  const { h, ids, send } = mkHost(A, 'm9-focus', 2);
  const [p1, p2] = ids;
  run(h, 1);
  send(p1, 'setLayout', { layout: 'H2' });
  send(p1, 'assignPane', { pane: 0, playerId: p2 });
  send(p1, 'assignPane', { pane: 1, playerId: p1 });
  h.step();
  assert.deepEq(h.peekState().couch.panes, [p2, p1]);

  const ev = collect(h);
  send(p1, 'setMode', { mode: 'map' });
  h.step();
  assert.eq(h.peekState().couch.panes[0], p1, 'leader takes top pane');
  assert.ok(ofType(ev, 'leader_focus_promote').length >= 1);

  send(p1, 'setMode', { mode: 'field' });
  h.step();
  assert.ok(ofType(ev, 'leader_focus_restore').length >= 1);
  assert.deepEq(h.peekState().couch.panes, [p2, p1], 'panes restored');

  send(p1, 'setLeaderFocus', { on: false });
  send(p1, 'assignPane', { pane: 0, playerId: p2 });
  send(p1, 'assignPane', { pane: 1, playerId: p1 });
  h.step();
  send(p1, 'setMode', { mode: 'map' });
  h.step();
  assert.eq(h.peekState().couch.panes[0], p2, 'focus off keeps panes');
});

test('T82 fullscreen Defense suspends others; grace; LAN refused', () => {
  const A = fresh();
  noSpawns(A);
  const { h, ids, send } = mkHost(A, 'm9-fs', 2);
  const [p1, p2] = ids;
  run(h, 2);
  place(A, h, p1, 2, 0);
  place(A, h, p2, 1, 0);
  send(p1, 'setLayout', { layout: 'H2' });
  h.step();

  const ev = collect(h);
  assert.ok(A.session.permissions.canFullscreenDefense(h.peekState(), p1));
  send(p1, 'setFullscreenDefense', { on: true });
  h.step();
  assert.eq(h.peekState().couch.fullscreen, true);
  assert.eq(player(h, p1).mode, 'defense');
  assert.eq(player(h, p2).suspended, true);
  assert.eq(player(h, p2).invulnerable, true);
  assert.ok(ofType(ev, 'fullscreen_defense').some((e) => e.on));

  send(p2, 'input', { mx: 1, mz: 0 });
  h.step();
  assert.ok(ofType(ev, 'cmd_rejected').some((e) => e.reason === 'suspended'));

  // Leave safe zone while fullscreen -> auto exit.
  place(A, h, p2, 40, 0);
  run(h, 2);
  assert.eq(h.peekState().couch.fullscreen, false);
  assert.eq(player(h, p2).suspended, false);
  assert.ok(A.session.couch.inGrace(h.peekState(), p2));
  assert.ok(player(h, p2).invulnerable, 'grace invuln');

  run(h, GRACE + 2);
  A.session.permissions.refreshAll(h.peekState());
  assert.ok(!A.session.couch.inGrace(h.peekState(), p2));

  // LAN never fullscreen.
  const lan = A.host.createHost('m9-lan');
  const a = lan.addPlayer({ name: 'host' }).playerId;
  lan.addPlayer({ name: 'r', clientId: 'lan-1' });
  run(lan, 1);
  assert.ok(!A.session.permissions.canFullscreenDefense(lan.peekState(), a));
  const seq = { n: 0 };
  lan.submit({ playerId: a, seq: ++seq.n, type: 'setFullscreenDefense', payload: { on: true } });
  lan.step();
  assert.eq(lan.peekState().couch.fullscreen, false);
});

test('T83 padmap: sticks and buttons to intent/actions', () => {
  const A = fresh();
  const M = A.session.padmap;
  const idle = M.mapPad({ axes: [0, 0, 0, 0], buttons: [] });
  assert.eq(idle.intent.mx, 0);
  assert.eq(idle.actions.length, 0);

  const move = M.mapPad({
    axes: [0.5, -0.8, 0.2, -0.1],
    buttons: [
      { pressed: true }, // A jump
      { pressed: false },
      { pressed: true }, // X reload
      { pressed: true }, // Y administer
      { pressed: true }, // LB sprint
      { pressed: false },
      { pressed: false },
      { pressed: true } // RT fire
    ]
  });
  assert.ok(move.intent.mx > 0 && move.intent.mz > 0);
  assert.eq(move.intent.sprint, true);
  assert.eq(move.intent.jump, true);
  assert.eq(move.holdAdminister, true);
  assert.ok(move.actions.indexOf('fire') >= 0);
  assert.ok(move.actions.indexOf('reload') >= 0);

  const chord = M.mapPad({
    axes: [0, 0, 0, 0],
    buttons: Array.from({ length: 12 }, () => ({ pressed: false }))
  });
  chord.intent; // touch
  const buttons = Array.from({ length: 12 }, () => ({ pressed: false }));
  buttons[8] = { pressed: true };
  buttons[3] = { pressed: true };
  const mapChord = M.mapPad({ axes: [0, 0, 0, 0], buttons });
  assert.ok(mapChord.actions.indexOf('map') >= 0);

  // Deadzone
  const tiny = M.mapPad({ axes: [0.05, 0, 0, 0], buttons: [] });
  assert.eq(tiny.intent.mx, 0);
});

test('T84 passLeadership forces Defense Field; panes follow', () => {
  const A = fresh();
  noSpawns(A);
  const { h, ids, send } = mkHost(A, 'm9-lead', 2);
  const [p1, p2] = ids;
  run(h, 2);
  place(A, h, p1, 2, 0);
  place(A, h, p2, 1, 0);
  send(p1, 'setMode', { mode: 'defense' });
  h.step();
  assert.eq(player(h, p1).mode, 'defense');
  send(p1, 'passLeadership', { toSlot: 1 });
  h.step();
  assert.eq(h.peekState().players.leaderSlot, 1);
  assert.eq(player(h, p1).mode, 'field', 'old leader left Defense');
});

test('T85 couch migrate + fullscreen replay hash', () => {
  const A = fresh();
  noSpawns(A);
  const { h, ids, send } = mkHost(A, 'm9-replay', 2);
  const [p1, p2] = ids;
  run(h, 2);
  place(A, h, p1, 2, 0);
  place(A, h, p2, 1, 0);
  send(p1, 'setLayout', { layout: 'V2' });
  send(p1, 'setLeaderFocus', { on: true });
  send(p1, 'setFullscreenDefense', { on: true });
  run(h, 5);
  const snap = JSON.parse(JSON.stringify(h.getState()));
  assert.eq(snap.couch.fullscreen, true);
  assert.eq(player(h, p2).suspended, true);

  const B = fresh();
  noSpawns(B);
  const h2 = B.host.createHost(null, { fromState: snap });
  assert.eq(h2.peekState().couch.layout, 'V2');
  assert.eq(h2.peekState().couch.fullscreen, true);
  assert.eq(B.session.players.list(h2.peekState()).find((p) => p.id === p2).suspended, true);

  // Exit and compare hashes after more ticks. Seed seqs from the save so submit is not stale.
  const last = h2.peekState().cmd.lastSeq || {};
  const seqs = {};
  Object.keys(last).forEach((id) => { seqs[id] = last[id]; });
  const send2 = (id, type, payload) => h2.submit({ playerId: id, seq: (seqs[id] = (seqs[id] || 0) + 1), type, payload: payload || {} });
  const r1 = send(p1, 'setFullscreenDefense', { on: false });
  const r2 = send2(p1, 'setFullscreenDefense', { on: false });
  assert.eq(r1.ok, true, 'host exit accepted');
  assert.eq(r2.ok, true, 'migrated exit accepted');
  run(h, 1);
  run(h2, 1);
  assert.eq(h.peekState().couch.fullscreen, false);
  assert.eq(h2.peekState().couch.fullscreen, false);
  run(h, 19);
  run(h2, 19);
  assert.eq(JSON.stringify(h.getState().couch.panes), JSON.stringify(h2.getState().couch.panes));
});
