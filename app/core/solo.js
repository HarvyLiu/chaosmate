'use strict';
(function () {
  const workerURL = typeof document === 'undefined' ? null : new URL('solo-worker.js', document.currentScript.src);
  const MIN_THINK = 300, MAX_THINK = 520, CLOCK_MARGIN = 60, SLICE = 5;
  let pending = null, idleWorker = null;

  function analyze(snapshot, {seed = 0, createWorker, minThink = MIN_THINK, maxThink = MAX_THINK} = {}) {
    const started = performance.now();
    const available = snapshot.clockRunning === false ? Infinity : Math.max(0, snapshot.clocks[snapshot.seat] - CLOCK_MARGIN);
    const earliest = started + Math.min(minThink, available);
    const deadline = started + Math.min(maxThink, available);
    let plan;
    try { plan = CM.soloPlanner.plan(snapshot, seed); } catch {}
    const fallback = () => {
      const s = CM.soloPlanner.engineState(snapshot);
      const cards = snapshot.hand.filter(id => cardReady(s, id, snapshot.used[snapshot.seat]));
      deliver({action: progress.fallback || randomAction(s, Math.random, cards), source: 'fallback', reason: 'planner-error'});
    };
    let worker = null, sliceTimer, watchdog, delivery, finished = false, local = false;
    let result = null, resolve, progress = {fallback: null, done: false}, failure = null, worstSlice = 0;
    const promise = new Promise(done => { resolve = done; });

    function release(reuse) {
      if (!worker) return;
      worker.onmessage = worker.onerror = worker.onmessageerror = null;
      if (reuse && !createWorker && !idleWorker) idleWorker = worker;
      else worker.terminate();
      worker = null;
    }

    function close(value) {
      finished = true;
      clearTimeout(sliceTimer);
      clearTimeout(watchdog);
      clearTimeout(delivery);
      release(false);
      resolve({...value, worstSlice, elapsedMs: performance.now() - started});
    }

    function deliver(value) {
      if (finished || result) return;
      result = {...value, readyMs: performance.now() - started};
      clearTimeout(watchdog);
      clearTimeout(sliceTimer);
      const delay = earliest - performance.now();
      if (delay > 0) delivery = setTimeout(() => close(result), delay);
      else close(result);
    }

    function deadlineResult() {
      // Keep scanning for the first complete action if a long card-only scan outlasts the budget.
      // The session clock still wins if it runs out before submission.
      if (!progress.fallback && !progress.done) {
        release(false);
        failure ||= 'deadline';
        return;
      }
      if (local && (progress.done || progress.action !== progress.fallback)) {
        deliver({action: progress.action, source: 'local', reason: failure, limited: progress.limited || !progress.done});
      } else deliver({action: progress.fallback, source: 'fallback', reason: failure || 'deadline'});
    }

    function slice() {
      if (finished || result) return;
      const t = performance.now(), expired = t >= deadline;
      try { progress = plan.advance(SLICE, !local || expired); } catch { fallback(); return; }
      worstSlice = Math.max(worstSlice, performance.now() - t);
      if (expired) deadlineResult();
      else if (local && progress.done) deliver({action: progress.action, source: 'local', reason: failure, limited: progress.limited});
      if (!finished && !result && (!progress.fallback && !progress.done || local)) sliceTimer = setTimeout(slice, 0);
    }

    function switchToLocal(reason) {
      if (finished || result || local) return;
      release(false);
      local = true;
      failure = reason;
      clearTimeout(sliceTimer);
      sliceTimer = setTimeout(slice, 0);
    }

    if (deadline > started) {
      try {
        if (createWorker) worker = createWorker();
        else {
          worker = idleWorker || new Worker(workerURL);
          idleWorker = null;
        }
        worker.onmessage = ({data}) => {
          if (finished || result || local) return;
          if (performance.now() >= deadline) { deadlineResult(); return; }
          if (!data?.action) { switchToLocal('worker-incomplete'); return; }
          if (!CM.soloPlanner.accepts(snapshot, data.action)) { switchToLocal('worker-invalid-action'); return; }
          release(true);
          deliver({action: data.action, source: 'worker', reason: null, searchMs: data.searchMs, limited: data.limited || !data.done});
        };
        worker.onerror = event => { event.preventDefault(); switchToLocal('worker-error'); };
        worker.onmessageerror = () => switchToLocal('worker-message-error');
        worker.postMessage({snapshot, seed, budget: Math.max(1, deadline - started - 80)});
      } catch {
        switchToLocal('worker-unavailable');
      }
    }
    clearTimeout(sliceTimer);
    sliceTimer = setTimeout(slice, 0);
    watchdog = setTimeout(deadlineResult, Math.max(0, deadline - performance.now()));
    return {
      promise,
      cancel() {
        if (!finished) close({action: null, source: null, reason: 'cancelled'});
      }
    };
  }

  function cancelTurn() {
    if (!pending) return;
    const {job} = pending;
    pending = null;
    job.cancel();
  }

  // The presentation layer calls this once a computer ply is actionable.
  // Keep one job per token, and go through the session again even after a worker has returned.
  function playTurn(options) {
    const context = CM.session.computerPosition();
    if (!context) return Promise.resolve({committed: false});
    if (pending && CM.session.computerTurn(pending.token)) return pending.promise;
    cancelTurn();
    const {token, snapshot} = context;
    const job = analyze(snapshot, {seed: token.ply + token.generation * 65537, ...options});
    const request = {token, job};
    pending = request;
    request.promise = job.promise.then(result => {
      if (pending !== request) return {...result, committed: false};
      pending = null;
      let committed = !!result.action && CM.session.submitComputer(token, result.action);
      if (!committed && CM.session.computerTurn(token)) {
        // Retry from the same seat-visible position, including when a hidden obstruction causes rejection.
        const rejected = JSON.stringify(result.action);
        const s = CM.soloPlanner.engineState(snapshot);
        for (const action of legalActions(s, snapshot.hand, snapshot.used[snapshot.seat])) {
          if (!CM.session.computerTurn(token)) break;
          if (JSON.stringify(action) !== rejected && CM.session.submitComputer(token, action)) {
            committed = true;
            break;
          }
        }
      }
      return {...result, committed};
    });
    return request.promise;
  }

  for (const event of ['start', 'quit', 'move', 'duel', 'over']) CM.bus.on(event, () => {
    if (pending && !CM.session.computerTurn(pending.token)) cancelTurn();
  });
  CM.bus.on('screen', ({name}) => {
    if (name === 'table') return;
    cancelTurn();
    if (idleWorker) { idleWorker.terminate(); idleWorker = null; }
  });

  CM.solo = {analyze, playTurn, cancelTurn};
})();
