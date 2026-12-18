/* ANTIDOTE boot: title -> session -> frame loop. Loaded last (manifest group "boot"). */
(function (root) {
  'use strict';
  var A = root.ANTIDOTE = root.ANTIDOTE || {};

  // Same page with only the view flags kept (canvas/seed), plus `extra`.
  function urlWith(extra) {
    var keep = [];
    var m = /[?&](canvas=1)/.exec(root.location.search);
    if (m) keep.push(m[1]);
    if (extra) keep.push(extra);
    return root.location.pathname + (keep.length ? '?' + keep.join('&') : '');
  }

  function saveLabel(info) {
    if (!info) return null;
    return '"' + info.seedText + '", day ' + info.day + ', ' + info.survivors + ' survivor' + (info.survivors === 1 ? '' : 's') +
      (info.savedAt ? ', ' + info.savedAt.slice(0, 16).replace('T', ' ') : '');
  }

  function start(opts) {
    var doc = root.document;
    var viewport = doc.getElementById('viewport');
    var ui = doc.getElementById('ui');
    var session = A.connector.session.start(opts);
    var saver = A.connector.save.create(A.connector.save.browserStorage());
    var renderer = A.view.renderer.create(viewport, { forceCanvas: /[?&]canvas=1/.test(root.location.search) });
    var world = A.connector.world.create(renderer);
    var hud = A.view.hud.create(ui, renderer.kind);
    var canLock = renderer.kind === 'three' && !!viewport.requestPointerLock;
    function locked() { return canLock && doc.pointerLockElement === viewport; }

    var panels = A.view.panels.create(ui, {
      invMove: function (payload) {
        var id = session.activeId();
        if (id) session.send(id, 'invMove', payload);
      },
      craft: function (recipeId) {
        var id = session.activeId();
        if (id) session.send(id, 'craft', { recipeId: recipeId });
      },
      unlockSkill: function (tree, node) {
        var id = session.activeId();
        if (id) session.send(id, 'unlockSkill', { tree: tree, node: node });
      },
      equipGear: function (slot, invIndex) {
        var id = session.activeId();
        if (id) session.send(id, 'equipGear', { slot: slot, invIndex: invIndex });
      },
      unequipGear: function (slot) {
        var id = session.activeId();
        if (id) session.send(id, 'unequipGear', { slot: slot });
      },
      setLayout: function (layout) {
        var id = session.activeId();
        if (id) session.send(id, 'setLayout', { layout: layout });
      },
      setLeaderFocus: function (on) {
        var id = session.activeId();
        if (id) session.send(id, 'setLeaderFocus', { on: on });
      },
      toggleFullscreenDefense: function () {
        var snap = session.snapshot();
        if (!snap || !snap.state.couch) return;
        var id = session.activeId();
        if (id) session.send(id, 'setFullscreenDefense', { on: !snap.state.couch.fullscreen });
      },
      save: function () {
        var r = saver.save(session.saveState(), { savedAt: new Date().toISOString() });
        if (r.ok) hud.toast('Game saved', 'good');
        return r;
      },
      load: function () { root.location.href = urlWith('load=1'); },
      quit: function () { root.location.href = urlWith(null); },
      notify: hud.toast
    });

    function openPanel(name) {
      var on = panels.toggle(name);
      if (on && locked()) doc.exitPointerLock();
    }

    var map = A.connector.map.create(session, {
      element: viewport,
      screenToWorld: renderer.screenToWorld,
      notify: hud.toast,
      blocked: function () { return panels.isOpen(); }
    });

    var defense = A.connector.defense.create(session, {
      element: viewport,
      screenToWorld: renderer.screenToWorld,
      notify: hud.toast,
      blocked: function () { return panels.isOpen(); }
    });

    // The click that grabs the pointer must not also fire; without pointer lock every click fires.
    var input = A.connector.input.create(root, session, hud.toast, {
      pointerLocked: locked,
      canFire: function () { return (locked() || !canLock) && !panels.isOpen() && activeMode() === 'field'; },
      mapKey: map.key,
      defenseKey: defense.key,
      onInventory: function () {
        openPanel('inv');
        var id = session.activeId();
        if (id && panels.isOpen('inv')) session.send(id, 'tutorialHint', { kind: 'inventory' });
      },
      onCharacter: function () {
        openPanel('char');
        var id = session.activeId();
        if (id && panels.isOpen('char')) session.send(id, 'tutorialHint', { kind: 'character' });
      },
      onSkipTutorial: function () {
        var snap = session.snapshot();
        if (!snap || !snap.state.tutorial || !snap.state.tutorial.active) return false;
        var id = session.activeId();
        if (id) session.send(id, 'skipTutorial', {});
        return true;
      },
      onMenu: function () {
        if (panels.isOpen('inv') && !panels.isOpen('menu')) { panels.toggle('inv', false); return; }
        if (panels.isOpen('char') && !panels.isOpen('menu')) { panels.toggle('char', false); return; }
        openPanel('menu');
      }
    });

    var pads = A.connector.gamepad.create(session, {
      notify: hud.toast,
      onInventory: function () { openPanel('inv'); },
      onMenu: function () { openPanel('menu'); }
    });

    function activeMode() {
      var snap = session.snapshot();
      var p = snap && A.session.players.byId(snap.state, session.activeId());
      return p ? p.mode : null;
    }

    // Mouse look only in Field and with no panel open; Map/Defense give the cursor back.
    viewport.addEventListener('click', function () {
      if (canLock && !locked() && activeMode() === 'field' && !panels.isOpen()) viewport.requestPointerLock();
    });
    doc.addEventListener('pointerlockerror', function () { console.error('[Connector:app] pointer lock refused'); });

    session.onEvent(function (e) {
      var snap = session.snapshot();
      if (!snap) return;
      var msg = A.connector.hud.formatEvent(e, snap.state, session);
      if (msg) hud.toast(msg.text, msg.kind);
    });

    function resize() { renderer.resize(root.innerWidth, root.innerHeight); }
    root.addEventListener('resize', resize);
    resize();
    if (session.loaded) hud.toast('Save loaded - welcome back', 'good');

    var last = null;
    var frames = 0;
    var paused = false;
    function frame(t) {
      var dt = last === null ? 1 / 60 : Math.min(0.1, (t - last) / 1000);
      last = t;
      input.flush();
      pads.poll();
      var pre = session.snapshot();
      // The Esc menu pauses only where pausing is allowed (solo/couch, everyone in the Haven).
      paused = panels.isOpen('menu') && !!pre && A.session.permissions.canPause(pre.state);
      if (!paused) session.update(dt);
      var snap = session.snapshot();
      if (snap) {
        if (locked() && (activeMode() !== 'field' || panels.isOpen())) doc.exitPointerLock();
        world.sync(snap.state);
        var vm = A.connector.hud.build(snap.state, session);
        vm.map = map.build(snap.state);
        vm.defense = defense.build(snap.state);
        hud.update(vm, { pointerLocked: locked(), canLock: canLock, panelOpen: panels.isOpen() });
        panels.update(vm, { paused: paused, save: saveLabel(saver.info()) });
        renderer.render(snap.state, vm);
      }
      frames++;
      root.requestAnimationFrame(frame);
    }
    root.requestAnimationFrame(frame);

    A.app = {
      session: session,
      renderer: renderer,
      world: world,
      input: input,
      pads: pads,
      map: map,
      defense: defense,
      panels: panels,
      saver: saver,
      frames: function () { return frames; }
    };
    return A.app;
  }

  function boot() {
    var check = A.connector.data.verify();
    var ui = root.document.getElementById('ui');
    var params = root.location.search;
    var seed = /[?&]seed=([^&]*)/.exec(params);
    var saver = A.connector.save.create(A.connector.save.browserStorage());
    var title = A.view.title.show(ui, start, check.ok ? null : check.problems, {
      seed: seed ? decodeURIComponent(seed[1].replace(/\+/g, ' ')) : null,
      save: saveLabel(saver.info()),
      loadSave: function () {
        var r = saver.load();
        if (!r.ok) console.error('[Connector:app] save not loadable: ' + r.reason);
        return r.ok ? r.state : null;
      }
    });
    if (/[?&]load=1/.test(params)) title.load();
    else if (/[?&]autostart=1/.test(params)) title.start();
  }

  if (root.document.readyState === 'loading') root.document.addEventListener('DOMContentLoaded', boot);
  else boot();
})(globalThis);
