/* ANTIDOTE view: DOM HUD. Reads only the view-model from hudConnector. */
(function (root) {
  'use strict';
  var A = root.ANTIDOTE = root.ANTIDOTE || {};

  var MODE_LABEL = { field: 'FIELD', map: 'MAP', defense: 'DEFENSE' };

  function el(tag, cls, parent) {
    var e = root.document.createElement(tag);
    if (cls) e.className = cls;
    if (parent) parent.appendChild(e);
    return e;
  }

  function create(parent, rendererKind) {
    var rootEl = el('div', 'hud', parent);
    var banner = el('div', 'hud-banner', rootEl);
    var bannerTitle = el('div', 'hud-banner-title', banner);
    var bannerDetail = el('div', 'hud-banner-detail', banner);
    var roster = el('div', 'hud-roster', rootEl);
    var info = el('div', 'hud-info', rootEl);
    var toasts = el('div', 'hud-toasts', rootEl);
    var crosshair = el('div', 'hud-crosshair', rootEl);
    var status = el('div', 'hud-status', rootEl);
    var lockHint = el('div', 'hud-lockhint', rootEl);
    lockHint.textContent = 'Click to look around (Esc releases the mouse)';
    var help = el('div', 'hud-help', rootEl);
    help.innerHTML = '<b>WASD</b> move &middot; <b>Mouse</b> look &middot; <b>Space</b> jump / vault &middot; <b>V</b> 1st/3rd person &middot; ' +
      '<b>Shift</b> sprint &middot; <b>C</b> crouch &middot; <b>Q/E</b> turn &middot; ' +
      '<b>Tab</b> next local player &middot; <b>L</b> pass leadership &middot; <b>M</b> Map &middot; <b>B</b> Defense (leader) &middot; ' +
      '<b>F</b> interact &middot; <b>P</b> mark POI';
    var lastRoster = '';
    var lastStatus = '';

    // view = { pointerLocked, canLock } from app.js (view-side state, not engine state).
    function update(vm, view) {
      var v = view || {};
      var a = vm.active;
      if (a) {
        banner.className = 'hud-banner ' + (a.banner === 'SAFE' ? 'safe' : 'exposed');
        bannerTitle.textContent = a.banner;
        bannerDetail.textContent = a.detail;
      }
      var field = !!a && a.mode === 'field';
      crosshair.style.display = field && a.view !== 'third' ? 'block' : 'none';
      lockHint.style.display = field && v.canLock && !v.pointerLocked ? 'block' : 'none';
      var statusHtml = (a ? '<span class="tag mode-' + a.mode + '">' + MODE_LABEL[a.mode] + '</span>' +
        (field ? ' <span class="tag view">' + (a.view === 'third' ? '3RD PERSON' : '1ST PERSON') + '</span>' : '') +
        (a.vaulting ? ' <span class="tag act">VAULT</span>' : (field && !a.grounded ? ' <span class="tag act">AIR</span>' : '')) : '') +
        (vm.weather.raining ? ' <span class="tag rain">RAIN</span>' : '');
      if (statusHtml !== lastStatus) { status.innerHTML = statusHtml; lastStatus = statusHtml; }
      var rosterHtml = vm.players.map(function (p) {
        return '<div class="hud-player' + (p.active ? ' active' : '') + '">' +
          '<span class="glyph" style="color:' + p.color + '">' + p.glyph + '</span> ' +
          '<span class="pname">' + p.name + '</span>' +
          (p.leader ? ' <span class="tag leader">LEADER</span>' : '') +
          (p.local ? '' : ' <span class="tag remote">LAN</span>') +
          ' <span class="tag mode-' + p.mode + '">' + MODE_LABEL[p.mode] + '</span>' +
          (p.invulnerable ? ' <span class="tag inv">INVULN</span>' : '') +
          '<span class="ppos">' + (p.safe ? 'safe' : 'out') + ' ' + p.x.toFixed(0) + ',' + p.z.toFixed(0) +
          (p.stance === 'crouch' ? ' crouch' : '') + (p.sprinting ? ' sprint' : '') + '</span></div>';
      }).join('');
      if (rosterHtml !== lastRoster) { roster.innerHTML = rosterHtml; lastRoster = rosterHtml; }
      info.innerHTML =
        '<div>Day ' + vm.clock.day + ' &middot; ' + vm.clock.text + ' &middot; ' + vm.clock.phase + '</div>' +
        '<div>Seed "' + vm.seedText.replace(/</g, '&lt;') + '" &middot; ' + vm.difficulty + '</div>' +
        '<div>Topology: <b>' + vm.topology + '</b></div>' +
        '<div>Pause allowed: <b class="' + (vm.canPause ? 'yes' : 'no') + '">' + (vm.canPause ? 'yes' : 'no') + '</b>' +
        ' &middot; Fullscreen Defense: <b class="' + (vm.canFullscreenDefense ? 'yes' : 'no') + '">' + (vm.canFullscreenDefense ? 'yes' : 'no') + '</b></div>' +
        '<div>Chunks: ' + vm.chunks.loaded + ' (r=' + vm.chunks.radius + ', clusters=' + vm.chunks.clusters + ')</div>' +
        '<div>Tick ' + vm.tick + ' &middot; renderer ' + rendererKind + '</div>';
    }

    function toast(text, kind) {
      var t = el('div', 'hud-toast ' + (kind || 'info'), toasts);
      t.textContent = text;
      while (toasts.children.length > 5) toasts.removeChild(toasts.firstChild);
      root.setTimeout(function () { if (t.parentNode) t.parentNode.removeChild(t); }, 3500);
    }

    return { update: update, toast: toast };
  }

  A.view = A.view || {};
  A.view.hud = { create: create };
})(globalThis);
