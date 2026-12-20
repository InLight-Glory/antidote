/* ANTIDOTE engine: tiny pub/sub. Listeners live on the bus, never in state. */
(function (root) {
  'use strict';
  var A = root.ANTIDOTE = root.ANTIDOTE || {};

  function createEventBus() {
    var listeners = {};

    function on(type, fn) {
      (listeners[type] = listeners[type] || []).push(fn);
      return function off() {
        var list = listeners[type];
        if (!list) return;
        var i = list.indexOf(fn);
        if (i >= 0) list.splice(i, 1);
      };
    }

    function emit(type, payload) {
      var list = (listeners[type] || []).slice().concat((listeners['*'] || []).slice());
      for (var i = 0; i < list.length; i++) list[i](payload, type);
    }

    function clear() { listeners = {}; }

    return { on: on, emit: emit, clear: clear };
  }

  A.events = { createEventBus: createEventBus };
})(globalThis);
