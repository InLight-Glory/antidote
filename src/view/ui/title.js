/* ANTIDOTE view: title / session setup screen (new session or continue the saved one). */
(function (root) {
  'use strict';
  var A = root.ANTIDOTE = root.ANTIDOTE || {};

  // defaults = { seed, save: label|null, loadSave: () -> state|null }
  function show(parent, onStart, problems, defaults) {
    var doc = root.document;
    var d = defaults || {};
    var origins = A.dataApi.rpg().origins;
    var originIds = Object.keys(origins);
    var originOpts = originIds.map(function (id) {
      return '<option value="' + id + '"' + (id === 'ranger' ? ' selected' : '') + '>' +
        origins[id].name + '</option>';
    }).join('');
    var wrap = doc.createElement('div');
    wrap.className = 'title';
    wrap.innerHTML =
      '<div class="title-card">' +
      '<h1>ANTIDOTE</h1><div class="sub">First-Person Restorer &middot; M8 hive bosses &amp; Hardcore</div>' +
      '<label>World seed <input id="t-seed" value="antidote" maxlength="64"></label>' +
      '<label>Origin <select id="t-origin">' + originOpts + '</select></label>' +
      '<div class="title-note" id="t-origin-desc"></div>' +
      '<label>Local players (couch) <select id="t-local"><option>1</option><option>2</option><option>3</option><option selected>4</option></select></label>' +
      '<label>Simulated LAN players <select id="t-remote"><option selected>0</option><option>1</option><option>2</option><option>3</option></select></label>' +
      '<label>Difficulty <select id="t-diff"><option>casual</option><option selected>standard</option><option>hard</option></select></label>' +
      '<label class="check"><input type="checkbox" id="t-hardcore"> Hardcore <span class="dim">(no pause · permanent death)</span></label>' +
      '<div class="title-note" id="t-note"></div>' +
      '<button id="t-start">New game</button>' +
      '<button id="t-load" class="secondary"' + (d.save ? '' : ' disabled') + '>Continue' +
      (d.save ? '<span class="save-info">' + d.save.replace(/</g, '&lt;') + '</span>' : '<span class="save-info">no save yet</span>') + '</button>' +
      '<div class="title-error" id="t-error">' + (problems && problems.length ? problems.join('<br>') : '') + '</div>' +
      '</div>';
    parent.appendChild(wrap);
    var $ = function (id) { return doc.getElementById(id); };
    if (d.seed != null) $('t-seed').value = String(d.seed).slice(0, 64);
    var max = A.dataApi.bal('session.maxPlayers');

    function originDesc() {
      var id = $('t-origin').value;
      var o = origins[id];
      $('t-origin-desc').textContent = o ? o.desc : '';
    }
    $('t-origin').addEventListener('change', originDesc);
    originDesc();

    function clamp() {
      var local = parseInt($('t-local').value, 10);
      var remote = parseInt($('t-remote').value, 10);
      if (local + remote > max) $('t-remote').value = String(max - local);
      $('t-note').textContent = 'Total players: ' + (local + parseInt($('t-remote').value, 10)) + ' / ' + max;
    }
    $('t-local').addEventListener('change', clamp);
    $('t-remote').addEventListener('change', clamp);
    clamp();

    function close() { if (wrap.parentNode) wrap.parentNode.removeChild(wrap); }

    function go() {
      var opts = {
        seedText: $('t-seed').value,
        localPlayers: parseInt($('t-local').value, 10),
        remotePlayers: parseInt($('t-remote').value, 10),
        difficulty: $('t-diff').value,
        origin: $('t-origin').value,
        hardcore: !!$('t-hardcore').checked
      };
      close();
      onStart(opts);
    }

    function load() {
      var state = d.loadSave ? d.loadSave() : null;
      if (!state) { $('t-error').textContent = 'No loadable save found.'; return; }
      close();
      onStart({ fromState: state });
    }

    $('t-start').addEventListener('click', go);
    $('t-load').addEventListener('click', load);
    $('t-seed').addEventListener('keydown', function (e) { if (e.key === 'Enter') go(); });
    $('t-start').focus();
    return { start: go, load: load };
  }

  A.view = A.view || {};
  A.view.title = { show: show };
})(globalThis);
