'use strict';
// Runs in both the worker and the page. Every position here is detached and seat-visible.
globalThis.CM = globalThis.CM || {};
(function () {
  const WIN = 10000;
  const EASY_CARD_COST = .9;
  const SHORTLIST = 8;
  const WORK_LIMIT = 24000;
  const EMPTY = [];

  function rng(seed) {
    return () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32);
  }

  function options(node, seat) {
    const mover = controller(node.s, node.s.turn);
    return legalActions(node.s, mover === seat ? node.hand : EMPTY, node.used[mover], true);
  }

  function engineState({state, previousSeat}) {
    return {...state, ...(previousSeat && {lastMove: {mover: previousSeat}})};
  }

  function accepts(snapshot, action) {
    return !!action && actionLegal(engineState(snapshot), action, snapshot.hand, snapshot.used[snapshot.seat]);
  }

  function positionValue(s, seat) {
    const own = controller(s, 'White') === seat ? 'White' : 'Black';
    let score = material(s, own) - material(s, enemy(own));
    s.b.forEach((piece, at) => {
      if (!piece) return;
      const army = side(piece), sign = army === own ? 1 : -1;
      const rank = army === 'White' ? 7 - (at >> 3) : at >> 3;
      const center = 7 - Math.abs(3.5 - at % 8) - Math.abs(3.5 - (at >> 3));
      switch (piece.toLowerCase()) {
        case 'p': score += sign * (.07 * rank + .05 * center); break;
        case 'n': case 'b': score += sign * (.09 * center + (rank > 0 ? .14 : 0)); break;
        case 'k':
          if (s.mode === 'race') score += sign * (.62 * rank + .025 * center);
          else if (s.mode === 'hill') score += sign * .38 * center;
          else score += sign * (rank === 0 && (at % 8 === 2 || at % 8 === 6) ? .25 : -.13 * center);
          break;
      }
    });
    for (const mark of s.status || EMPTY) {
      const army = side(s.b[mark.at]);
      if (!army || mark.kind === 'trap') continue;
      const sign = army === own ? 1 : -1;
      if (mark.kind === 'sick') score -= sign * .27 * MATERIAL[s.b[mark.at].toLowerCase()];
      if (mark.kind === 'scorch') score -= sign * .12 * mark.n;
      if (mark.kind === 'shield' || mark.kind === 'taunt') score += sign * .13;
    }
    if (threat(s, kingSquare(s, s.turn), s.turn)) score += s.turn === own ? -.48 : .48;
    return score;
  }

  function objectiveValue(before, after, seat) {
    const winner = objectiveWinner(after);
    return winner ? (controller(before, winner) === seat ? WIN : -WIN) : null;
  }

  function terminalValue(node, seat, score) {
    const {s, hand, handCount} = node, mover = controller(s, s.turn);
    const unknown = handCount[mover] > (mover === seat ? hand.length : 0);
    if (!threat(s, kingSquare(s, s.turn), s.turn)) return unknown ? score * .65 : 0;
    return (mover === seat ? -1 : 1) * (unknown ? 24 : WIN);
  }

  function prepare(node, action, mover, seat) {
    const card = actionCard(action), hand = node.hand.slice();
    const used = {...node.used}, handCount = {...node.handCount}, deckCount = {...node.deckCount};
    if (card) {
      if (mover === seat) hand.splice(hand.indexOf(card), 1);
      used[mover] = [...used[mover], card];
      handCount[mover]--;
    }
    return {hand, used, handCount, deckCount};
  }

  function afterAction(node, action, seat, out, cast, sample) {
    const mover = controller(node.s, node.s.turn);
    const s = resolveAction(node.s, action, {outcome: out, cast, random: sample});
    const info = prepare(node, out === 'refused' ? {...action, card: null} : action, mover, seat), other = enemy(mover);
    const extra = s.lastMove.effects;
    const draws = Math.min(info.deckCount[mover], extra.some(e => e.kind === 'draw') ? 2 : 1);
    info.handCount[mover] += draws;
    info.deckCount[mover] -= draws;
    if (extra.some(e => e.kind === 'discard') && info.handCount[other] > 0) {
      // Keep any known cards as possible until the private discard has actually happened.
      info.handCount[other]--;
    }
    // Only these effects change the public board through a random draw. Hand and deck identities stay unknown.
    applyEffects({s}, mover, extra.filter(e => e.kind === 'trade' || e.kind === 'grow'), sample);
    return {s, ...info};
  }

  function cardValue(action, node, after, seat, extraCost = 0) {
    const card = actionCard(action);
    if (!card || after.s.lastMove.outcome === 'refused') return 0;
    let value = -.32 - extraCost;
    if (card === 'watch') value += .39;
    if (card === 'post' && node.deckCount[seat]) value += .35;
    if (card === 'pickpocket' && node.handCount[enemy(seat)]) value += .45;
    if (card === 'found' && node.used[seat].length) value += .26;
    if (controller(after.s, after.s.turn) === seat) value += .32;
    return value;
  }

  function* outcomes(node, action, seat, seed, duel, allCasts = true) {
    const {s} = node, {t, from, to} = action;
    let casts = t === 'cast' ? castOutcomes(s, from, to) : [undefined];
    if (!allCasts) casts = casts.slice(0, 1);
    const branches = duel ? ['capture won', 'defended'] : [null];
    const success = oblivionChance(s, action) / 100;
    if (success < 1) yield {after: afterAction(node, action, seat, 'refused'), weight: 1 - success};
    const seeds = action.card === NUCLEAR_BOMB && allCasts ? [seed, seed ^ 0x9e3779b9, seed ^ 0x85ebca6b] : [seed];
    const weight = success / (casts.length * branches.length * seeds.length);
    for (const cast of casts) {
      for (const out of branches) for (const branchSeed of seeds) {
        const after = afterAction(node, action, seat, out, cast, rng(branchSeed));
        const sampled = after.s.lastMove.effects.some(e => e.kind === 'trade' || e.kind === 'grow');
        yield {after, weight: sampled ? weight / 2 : weight};
        if (sampled) {
          yield {after: afterAction(node, action, seat, out, cast, rng(branchSeed ^ 0x9e3779b9)), weight: weight / 2};
        }
      }
    }
  }

  // Average public chance outcomes, with a penalty for the mover's downside in a live duel.
  function combined(scores, mover, seat, duel) {
    const mean = scores.reduce((sum, [value, weight]) => sum + value * weight, 0);
    if (!duel) return mean;
    const values = scores.map(([value]) => value);
    return .65 * mean + .35 * (mover === seat ? Math.min(...values) : Math.max(...values));
  }

  function* replyValue(node, action, seat, seed) {
    const values = [], mover = controller(node.s, node.s.turn), duel = isDuel(node.s, action);
    for (const {after, weight} of outcomes(node, action, seat, seed, duel)) {
      const objective = objectiveValue(node.s, after.s, seat);
      let value = objective ?? positionValue(after.s, seat);
      yield;
      // Spot immediate mating replies. The same scan also finds cast/merge and known card escapes.
      if (objective === null && threat(after.s, kingSquare(after.s, after.s.turn), after.s.turn)) {
        let escaped = false;
        for (const defense of options(after, seat)) {
          if (defense) { escaped = true; break; }
          yield;
        }
        if (!escaped) value = terminalValue(after, seat, value);
      }
      values.push([value, weight]);
    }
    return combined(values, mover, seat, duel);
  }

  function isDuel(s, action) {
    const {t, from, to, card, place} = action;
    return t === 'move' && duelOpens(s, from, to, card, place ?? undefined);
  }

  function* immediateValue(root, action, after, seat) {
    const score = positionValue(after.s, seat);
    const card = cardValue(action, root, after, seat, EASY_CARD_COST);
    // Check whether the game can continue without evaluating the next player's moves.
    for (const next of options(after, seat)) {
      if (next) return score + card;
      yield;
    }
    const terminal = terminalValue(after, seat, score);
    return Math.abs(terminal) === WIN ? terminal : terminal + card;
  }

  function* lookAhead(root, action, seat, seed) {
    const values = [], duel = isDuel(root.s, action);
    for (const {after: node, weight} of outcomes(root, action, seat, seed, duel)) {
      const objective = objectiveValue(root.s, node.s, seat);
      if (objective !== null) { values.push([objective, weight]); yield; continue; }
      const ownTurn = controller(node.s, node.s.turn) === seat;
      let best = ownTurn ? -Infinity : Infinity;
      for (const reply of options(node, seat)) {
        if (!reply) { yield; continue; }
        const value = yield* replyValue(node, reply, seat, seed);
        best = ownTurn ? Math.max(best, value) : Math.min(best, value);
        if (best === (ownTurn ? WIN : -WIN)) break;
        yield;
      }
      const initial = positionValue(node.s, seat);
      if (!Number.isFinite(best)) best = terminalValue(node, seat, initial);
      const value = Math.abs(best) >= WIN ? best : .24 * initial + .76 * best + cardValue(action, root, node, seat);
      values.push([value, weight]);
    }
    return combined(values, seat, seat, duel);
  }

  function keepRoot(shortlist, item) {
    const same = shortlist.filter(x => x.route === item.route);
    if (same.length >= 2) {
      const last = same.at(-1);
      if (last.score >= item.score) return;
      shortlist.splice(shortlist.indexOf(last), 1);
    }
    shortlist.push(item);
    shortlist.sort((a, b) => b.score - a.score || b.tie - a.tie);
    if (shortlist.length > SHORTLIST) shortlist.pop();
  }

  function* search(snapshot, seed, progress) {
    const {seat, hand, used, handCount, deckCount} = snapshot, roll = rng(seed);
    const easy = snapshot.difficulty === 'easy';
    const s = engineState(snapshot);
    const root = {s, hand, used, handCount, deckCount}, shortlist = [];
    let checking = null;
    for (const action of options(root, seat)) {
      if (!action) { yield; continue; }
      if (!progress.fallback) {
        progress.action = progress.fallback = action;
        yield; // The controller can retain a legal fallback before any speculative search.
      }
      const tie = roll(), sampleSeed = Math.floor(roll() * 2 ** 32);
      const values = [], duel = isDuel(s, action);
      let check = false;
      for (const {after, weight} of outcomes(root, action, seat, sampleSeed, duel, easy)) {
        if (!easy) check ||= threat(after.s, kingSquare(after.s, after.s.turn), after.s.turn);
        const objective = objectiveValue(s, after.s, seat);
        const value = objective ?? (easy ? yield* immediateValue(root, action, after, seat)
          : positionValue(after.s, seat) + cardValue(action, root, after, seat));
        values.push([value, weight]);
        yield;
      }
      const value = combined(values, seat, seat, duel);
      // A single sampled cast outcome cannot establish a guaranteed win.
      const wins = easy ? values.every(([score]) => score === WIN) : value === WIN && action.t !== 'cast';
      if (wins) { progress.action = action; return; }
      const item = {action, score: value, tie, seed: sampleSeed, route: `${action.t}/${action.from}/${action.to}`};
      keepRoot(shortlist, item);
      if (check && (!checking || value > checking.score)) checking = item;
      progress.action = shortlist[0].action;
    }
    if (easy) return;
    if (checking && !shortlist.includes(checking)) shortlist[shortlist.length - 1] = checking;

    let best = -Infinity, bestTie = -Infinity;
    // Interleave candidates so one crowded branch cannot prevent the others getting reply time.
    const queued = shortlist.map(item => ({item, job: lookAhead(root, item.action, seat, item.seed)}));
    while (queued.length) {
      for (let i = queued.length - 1; i >= 0; i--) {
        const {item, job} = queued[i], step = job.next();
        if (step.done) {
          queued.splice(i, 1);
          if (step.value > best + .04 || (Math.abs(step.value - best) <= .04 && item.tie > bestTie)) {
            best = step.value;
            bestTie = item.tie;
            progress.action = item.action;
          }
          if (best === WIN) return;
        }
        yield;
      }
    }
  }

  function plan(snapshot, seed = 0) {
    const progress = {fallback: null, action: null, done: false, limited: false, steps: 0};
    const work = search(snapshot, seed, progress);
    return {
      advance(ms = 5, fallbackOnly = false) {
        const deadline = performance.now() + ms;
        while (!progress.done && (!fallbackOnly || !progress.fallback)) {
          const step = work.next();
          progress.limited = !step.done && ++progress.steps >= WORK_LIMIT;
          progress.done = step.done || progress.limited;
          if (performance.now() >= deadline) break;
        }
        return {...progress};
      }
    };
  }

  CM.soloPlanner = {plan, accepts, engineState};
})();
