'use strict';
importScripts('../../game.js', 'solo-planner.js');

self.onmessage = ({data: {snapshot, seed, budget}}) => {
  const plan = CM.soloPlanner.plan(snapshot, seed);
  const started = performance.now(), deadline = started + budget;
  let result;
  do {
    result = plan.advance(5);
  } while (!result.done && performance.now() < deadline);
  self.postMessage({...result, searchMs: performance.now() - started});
};
