/* ANTIDOTE connector: verifies the data mirrors loaded before anything starts. */
(function (root) {
  'use strict';
  var A = root.ANTIDOTE = root.ANTIDOTE || {};

  function verify() {
    var problems = [];
    var d = A.data || {};
    if (!d._hash) problems.push('data/_hash.json.js not loaded');
    var files = (d._hash && d._hash.files) || ['balance', 'items', 'perks'];
    for (var i = 0; i < files.length; i++) {
      if (!d[files[i]]) problems.push('data/' + files[i] + '.json.js not loaded');
    }
    if (problems.length) console.error('[Connector:data] ' + problems.join('; '));
    return { ok: problems.length === 0, problems: problems, hash: d._hash ? d._hash.hash : null };
  }

  A.connector = A.connector || {};
  A.connector.data = { verify: verify };
})(globalThis);
