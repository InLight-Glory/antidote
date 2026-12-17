/* ANTIDOTE boot: title -> session -> frame loop. Loaded last (manifest group "boot"). */
(function (root) {
  'use strict';
  var A = root.ANTIDOTE = root.ANTIDOTE || {};

  function start(opts) {
    var doc = root.document;
    var viewport = doc.getElementById('viewport');
    var ui = doc.getElementById('ui');
    var session = A.connector.session.start(opts);
    var renderer = A.view.renderer.create(viewport, { forceCanvas: /[?&]canvas=1/.test(root.location.search) });
    var world = A.connector.world.create(renderer);
    var hud = A.view.hud.create(ui, renderer.kind);
    var canLock = renderer.kind === 'three' && !!viewport.requestPointerLock;
    function locked() { return canLock && doc.pointerLockElement === viewport; }
    // The click that grabs the pointer must not also fire; without pointer lock every click fires.
    var input = A.connector.input.create(root, session, hud.toast, {
      pointerLocked: locked,
      canFire: function () { return locked() || !canLock; }
    });

    function activeMode() {
      var snap = session.snapshot();
      var p = snap && A.session.players.byId(snap.state, session.activeId());
      return p ? p.mode : null;
    }

    // Mouse look only in Field; Map/Defense give the cursor back.
    viewport.addEventListener('click', function () {
      if (canLock && !locked() && activeMode() === 'field') viewport.requestPointerLock();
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

    var last = null;
    var frames = 0;
    function frame(t) {
      var dt = last === null ? 1 / 60 : Math.min(0.1, (t - last) / 1000);
      last = t;
      input.flush();
      session.update(dt);
      var snap = session.snapshot();
      if (snap) {
        if (locked() && activeMode() !== 'field') doc.exitPointerLock();
        world.sync(snap.state);
        var vm = A.connector.hud.build(snap.state, session);
        hud.update(vm, { pointerLocked: locked(), canLock: canLock });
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
      frames: function () { return frames; }
    };
    return A.app;
  }

  function boot() {
    var check = A.connector.data.verify();
    var ui = root.document.getElementById('ui');
    var params = root.location.search;
    var seed = /[?&]seed=([^&]*)/.exec(params);
    var title = A.view.title.show(ui, start, check.ok ? null : check.problems, { seed: seed ? decodeURIComponent(seed[1].replace(/\+/g, ' ')) : null });
    if (/[?&]autostart=1/.test(params)) title.start();
  }

  if (root.document.readyState === 'loading') root.document.addEventListener('DOMContentLoaded', boot);
  else boot();
})(globalThis);
