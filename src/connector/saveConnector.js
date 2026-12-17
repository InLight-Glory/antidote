/* ANTIDOTE connector: save / load. The engine only exposes host.getState() and
   createHost({fromState}); this file wraps the JSON state in a small envelope and keeps it in a
   key-value storage (window.localStorage in the browser, injected so Node tests can use a fake). */
(function (root) {
  'use strict';
  var A = root.ANTIDOTE = root.ANTIDOTE || {};

  var KEY = 'antidote2.m3.save';
  var FORMAT = 'antidote2.save';
  var SUPPORTED_VERSION = 1;

  function survivorsOf(state) { return state.base && state.base.survivors ? state.base.survivors.length : 0; }

  function encode(state, meta) {
    var m = meta || {};
    return JSON.stringify({
      format: FORMAT,
      saveVersion: state.meta && state.meta.saveVersion ? state.meta.saveVersion : SUPPORTED_VERSION,
      savedAt: m.savedAt || null,
      seedText: state.seedText,
      tick: state.tick,
      day: state.clock ? state.clock.day : 0,
      survivors: survivorsOf(state),
      state: state
    });
  }

  function decode(text) {
    var payload;
    try {
      payload = JSON.parse(text);
    } catch (err) {
      return { ok: false, reason: 'corrupt' };
    }
    if (!payload || payload.format !== FORMAT) return { ok: false, reason: 'not_a_save' };
    if (!(payload.saveVersion <= SUPPORTED_VERSION)) return { ok: false, reason: 'newer_version' };
    var st = payload.state;
    if (!st || typeof st !== 'object' || !st.players || !st.world || typeof st.tick !== 'number') return { ok: false, reason: 'bad_state' };
    return { ok: true, state: st, payload: payload };
  }

  function create(storage) {
    function read() {
      try {
        return storage ? storage.getItem(KEY) : null;
      } catch (err) {
        console.error('[Connector:save] storage read failed: ' + err.message);
        return null;
      }
    }

    function load() {
      var text = read();
      if (text == null) return { ok: false, reason: 'no_save' };
      return decode(text);
    }

    return {
      has: function () { return read() != null; },
      info: function () {
        var r = load();
        if (!r.ok) return null;
        var p = r.payload;
        return { seedText: p.seedText, tick: p.tick, day: p.day, survivors: p.survivors, savedAt: p.savedAt };
      },
      save: function (state, meta) {
        if (!storage) return { ok: false, reason: 'no_storage' };
        var text = encode(state, meta);
        try {
          storage.setItem(KEY, text);
        } catch (err) {
          console.error('[Connector:save] storage write failed: ' + err.message);
          return { ok: false, reason: 'write_failed' };
        }
        return { ok: true, bytes: text.length };
      },
      load: load,
      clear: function () { try { if (storage) storage.removeItem(KEY); } catch (err) { console.error('[Connector:save] clear failed: ' + err.message); } }
    };
  }

  // Browser storage, or null when it is unavailable (privacy mode, sandboxed file://).
  function browserStorage() {
    try {
      return root.localStorage || null;
    } catch (err) {
      return null;
    }
  }

  A.connector = A.connector || {};
  A.connector.save = { KEY: KEY, FORMAT: FORMAT, create: create, encode: encode, decode: decode, browserStorage: browserStorage };
})(globalThis);
