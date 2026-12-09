'use strict';
// CM.bus: tiny synchronous event bus. CM.bus.on(name, fn) → off(); CM.bus.emit(name, detail).
// A throwing listener never stops the others; its error is reported as uncaught.
window.CM = window.CM || {};
(function () {
  const listeners = new Map();
  function report(error) {
    if (typeof reportError === 'function') reportError(error);
    else setTimeout(() => { throw error; });
  }
  function on(name, fn) {
    let set = listeners.get(name);
    if (!set) listeners.set(name, set = new Set());
    set.add(fn);
    return () => set.delete(fn);
  }
  function emit(name, detail) {
    const set = listeners.get(name);
    if (!set) return;
    for (const fn of [...set]) {
      if (!set.has(fn)) continue; // removed by an earlier listener during this emit
      try { fn(detail, name); } catch (error) { report(error); }
    }
  }
  CM.bus = {on, emit};
  CM.report = report;
})();
