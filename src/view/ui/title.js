/* ANTIDOTE view: title / session setup screen for the M0 harness. */
(function (root) {
  'use strict';
  var A = root.ANTIDOTE = root.ANTIDOTE || {};

  function show(parent, onStart, problems, defaults) {
    var doc = root.document;
    var d = defaults || {};
    var wrap = doc.createElement('div');
    wrap.className = 'title';
    wrap.innerHTML =
      '<div class="title-card">' +
      '<h1>ANTIDOTE</h1><div class="sub">First-Person Restorer &middot; M2 restore loop</div>' +
      '<label>World seed <input id="t-seed" value="antidote" maxlength="64"></label>' +
      '<label>Local players (couch) <select id="t-local"><option>1</option><option>2</option><option>3</option><option selected>4</option></select></label>' +
      '<label>Simulated LAN players <select id="t-remote"><option selected>0</option><option>1</option><option>2</option><option>3</option></select></label>' +
      '<label>Difficulty <select id="t-diff"><option>casual</option><option selected>standard</option><option>hard</option></select></label>' +
      '<div class="title-note" id="t-note"></div>' +
      '<button id="t-start">Start</button>' +
      (problems && problems.length ? '<div class="title-error">' + problems.join('<br>') + '</div>' : '') +
      '</div>';
    parent.appendChild(wrap);
    var $ = function (id) { return doc.getElementById(id); };
    if (d.seed != null) $('t-seed').value = String(d.seed).slice(0, 64);
    var max = A.dataApi.bal('session.maxPlayers');

    function clamp() {
      var local = parseInt($('t-local').value, 10);
      var remote = parseInt($('t-remote').value, 10);
      if (local + remote > max) $('t-remote').value = String(max - local);
      $('t-note').textContent = 'Total players: ' + (local + parseInt($('t-remote').value, 10)) + ' / ' + max;
    }
    $('t-local').addEventListener('change', clamp);
    $('t-remote').addEventListener('change', clamp);
    clamp();

    function go() {
      var opts = {
        seedText: $('t-seed').value,
        localPlayers: parseInt($('t-local').value, 10),
        remotePlayers: parseInt($('t-remote').value, 10),
        difficulty: $('t-diff').value
      };
      wrap.parentNode.removeChild(wrap);
      onStart(opts);
    }
    $('t-start').addEventListener('click', go);
    $('t-seed').addEventListener('keydown', function (e) { if (e.key === 'Enter') go(); });
    $('t-start').focus();
    return { start: go };
  }

  A.view = A.view || {};
  A.view.title = { show: show };
})(globalThis);
