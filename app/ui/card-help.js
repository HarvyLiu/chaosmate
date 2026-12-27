'use strict';
// "How it plays" (docs/design/cards-v2.md sections 3 and 4): card categories, help text and the mini-board player.
// CM.cardHelp.data[id] = {kind, why, fine: [[icon, label, text]], demo}; kinds and fine-print rows are UI data only.
// CM.cardHelp.simulate(id) -> {events, errors, captions, start, final}: replays a demo on the real engine (no DOM).
//   Every move step must be listed by legal(); resolveMove / applyEffects give the after board. Node runs it too
//   (tests/audit/help.cjs), so nothing here touches the DOM at load.
// CM.cardHelp.panel(id, {extra, reduced}) -> {el, destroy()}: the dialog body (card, kind and rank, board, why, fine).
// CM.miniBoard.mount(host, id, {reduced, say, dots}) -> {captions, replay(), toggle(), destroy()}.
//
// Demo format: {crop: 'a1:e5', board: 'Kg1 Pe4 pe5 ke8', turn, mode, check, hand, steps: [...]}.
// Board: piece letter + square (upper case White). check: true when the side to move starts in check on purpose.
// Steps: {say} caption (at most 90 characters) | {play: true} the card flies in | {pick: sq} select and show the
// card's legal targets | {move: 'a-b', place, duel} a move with the card | {reply: 'a-b'} a move with no card
// (laws apply) | {banner} | {clock: true} | {pov: 'Black'} | {result: true} the engine's ending() text.
(function () {
  const root = typeof window !== 'undefined' ? window : globalThis;
  const CM = root.CM = root.CM || {};

  const KIND = {movement: 'Movement', status: 'Status', board: 'Board', hand: 'Hand', tempo: 'Tempo', worlds: 'Worlds'}; // i18n-ok: kinds are English data; shown through CM.t('kind.' + k)
  const KINDS = Object.values(KIND);
  const P = d => `<svg class="kind-ico" viewBox="0 0 24 24" aria-hidden="true" focusable="false">${d}</svg>`;
  const KICON = {
    Movement: P('<path d="M4 18c4 0 5-12 12-12"/><path d="m13 3 4 3-4 3"/><circle cx="4" cy="18" r="1.6"/>'),
    Status: P('<circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="3"/>'),
    Board: P('<rect x="4" y="4" width="16" height="16" rx="2"/><path d="M12 8v8M8 12h8"/>'),
    Hand: P('<rect x="3" y="6" width="10" height="14" rx="2" transform="rotate(-10 8 13)"/><rect x="11" y="4" width="10" height="14" rx="2" transform="rotate(10 16 11)"/>'),
    Tempo: P('<path d="M7 3h10M7 21h10M8 3c0 6 8 6 8 9s-8 3-8 9M16 3c0 6-8 6-8 9"/>'),
    Worlds: P('<circle cx="12" cy="12" r="8.5"/><path d="M3.5 12h17M12 3.5c3 3 3 14 0 17M12 3.5c-3 3-3 14 0 17"/>')
  };
  // Fine-print icons (stroked, gold).
  const FI = {
    capture: '<path d="m4 20 9-9M14 4l6 6-3 1-4-4zM20 20l-9-9M10 4 4 10l3 1 4-4z"/>',
    check: '<path d="M6 20h12M8 20l1-7-3-4 3 1 3-5 3 5 3-1-3 4 1 7"/>',
    law: '<path d="M7 3h10v18l-5-3-5 3z"/><path d="M10 8h4M10 11h4"/>',
    slot: '<rect x="4" y="5" width="16" height="14" rx="2"/><path d="M4 10h16"/>',
    random: '<rect x="4" y="4" width="16" height="16" rx="3"/><circle cx="9" cy="9" r=".8"/><circle cx="15" cy="15" r=".8"/><circle cx="12" cy="12" r=".8"/>',
    hidden: '<path d="M3 12s3-6 9-6 9 6 9 6-3 6-9 6-9-6-9-6z"/><circle cx="12" cy="12" r="2.5"/>',
    time: '<circle cx="12" cy="13" r="7"/><path d="M12 9v4l3 2M10 3h4"/>',
    warn: '<path d="M12 4 2.5 20h19z"/><path d="M12 10v4M12 17v.5"/>',
    world: '<circle cx="12" cy="12" r="8.5"/><path d="M3.5 12h17M12 3.5c3 3 3 14 0 17M12 3.5c-3 3-3 14 0 17"/>',
    place: '<path d="m12 3 8 9-8 9-8-9z"/>'
  };
  // why, fine-row labels and texts, captions and banners hold string-table keys; CM.t resolves them when shown.
  const H = (kind, why, fine, demo) => ({kind: KIND[kind], why, fine, demo});
  const NO_CAPTURE = t => ['capture', 'help.label.nocapture', t];
  const WORLD_ROWS = [
    ['world', 'help.label.dormant', 'help.world.dormant.text'],
    ['world', 'help.label.inforce', 'help.world.inforce.text']];

  // ---------- help for the 35 cards in game.js (doc section 4.5) ----------
  const data = {
    // Movement
    boots: H('movement', 'help.boots.why',
      [NO_CAPTURE('help.boots.fine.1.text'), ['warn', 'help.label.enpassant', 'help.boots.fine.2.text']],
      {crop: 'c1:g5', board: 'Kg1 Re1 Pe4 pe5 ke8', steps: [
        {say: 'help.boots.say.1'}, {play: true}, {pick: 'e4'},
        {say: 'help.boots.say.2'}, {move: 'e4-d4'}, {say: 'help.boots.say.3'}]}),
    tiptoe: H('movement', 'help.tiptoe.why',
      [NO_CAPTURE('help.tiptoe.fine.1.text')],
      {crop: 'd1:h5', board: 'Kg1 Rh1 Ph2 Pf3 Pg3 ke8', steps: [
        {say: 'help.tiptoe.say.1'}, {play: true}, {pick: 'h1'},
        {say: 'help.tiptoe.say.2'}, {move: 'h1-g2'}, {say: 'help.tiptoe.say.3'}]}),
    relay: H('movement', 'help.relay.why',
      [NO_CAPTURE('help.relay.fine.1.text')],
      {crop: 'a1:h5', board: 'Ka4 Nc3 rh4 ke8', check: true, steps: [
        {say: 'help.relay.say.1'}, {play: true}, {pick: 'c3'},
        {say: 'help.relay.say.2'}, {move: 'c3-c4'}, {say: 'help.relay.say.3'}]}),
    slip: H('movement', 'help.slip.why',
      [NO_CAPTURE('help.slip.fine.1.text')],
      {crop: 'c1:h6', board: 'Kg1 Bd3 rh6 ke8', steps: [
        {say: 'help.slip.say.1'}, {play: true}, {pick: 'd3'},
        {say: 'help.slip.say.2'}, {move: 'd3-e3'}, {say: 'help.slip.say.3'}]}),
    retreat: H('movement', 'help.retreat.why',
      [NO_CAPTURE('help.retreat.fine.1.text'), ['warn', 'help.label.homerank', 'help.retreat.fine.2.text']],
      {crop: 'a1:e4', board: 'Kg1 Pb2 ba3 ke8', steps: [
        {say: 'help.retreat.say.1'}, {play: true}, {pick: 'b2'},
        {say: 'help.retreat.say.2'}, {move: 'b2-b1'}, {say: 'help.retreat.say.3'}]}),
    leap: H('movement', 'help.leap.why',
      [['capture', 'help.label.nevercaptures', 'help.leap.fine.1.text'],
        ['warn', 'help.label.enpassant', 'help.leap.fine.2.text'], ['warn', 'help.label.promotion', 'help.leap.fine.3.text']],
      {crop: 'd3:h8', board: 'Kg1 Pf5 pf6 ka8', steps: [
        {say: 'help.leap.say.1'}, {play: true}, {pick: 'f5'},
        {say: 'help.leap.say.2'}, {move: 'f5-f7'}, {say: 'help.leap.say.3'}]}),
    feint: H('movement', 'help.feint.why',
      [NO_CAPTURE('help.feint.fine.1.text')],
      {crop: 'c2:g6', board: 'Kg1 Ne5 pd6 ke8', steps: [
        {say: 'help.feint.say.1'}, {play: true}, {pick: 'e5'},
        {say: 'help.feint.say.2'}, {move: 'e5-e4'}, {say: 'help.feint.say.3'}]}),
    lance: H('movement', 'help.lance.why',
      [['capture', 'help.label.capturesonly', 'help.lance.fine.1.text'], ['check', 'help.label.asalaw', 'help.lance.fine.2.text']],
      {crop: 'c3:g7', board: 'Kg1 Pd4 nf6 ke8', steps: [
        {say: 'help.lance.say.1'}, {play: true}, {pick: 'd4'},
        {say: 'help.lance.say.2'}, {move: 'd4-f6'}, {say: 'help.lance.say.3'}]}),
    vault: H('movement', 'help.vault.why',
      [NO_CAPTURE('help.vault.fine.1.text')],
      {crop: 'a1:e5', board: 'Kg1 Ra1 Pa2 Pb2 ke8', steps: [
        {say: 'help.vault.say.1'}, {play: true}, {pick: 'a1'},
        {say: 'help.vault.say.2'}, {move: 'a1-a3'}, {say: 'help.vault.say.3'}]}),
    ram: H('movement', 'help.ram.why',
      [['capture', 'help.label.capturesonly', 'help.ram.fine.1.text']],
      {crop: 'c2:g6', board: 'Kg1 Pe4 Pd3 pe5 pf6 ke8', steps: [
        {say: 'help.ram.say.1'}, {play: true}, {pick: 'e4'},
        {say: 'help.ram.say.2'}, {move: 'e4-e5'}, {say: 'help.ram.say.3'}]}),
    understudy: H('movement', 'help.understudy.why',
      [NO_CAPTURE('help.understudy.fine.1.text'), ['warn', 'help.label.pawns', 'help.understudy.fine.2.text']],
      {crop: 'd1:h4', board: 'Kg1 Nf1 Be2 Pf2 Pg2 Ph2 ke8', steps: [
        {say: 'help.understudy.say.1'}, {play: true}, {pick: 'f1'},
        {say: 'help.understudy.say.2'}, {move: 'f1-e2'}, {say: 'help.understudy.say.3'}]}),
    bridge: H('movement', 'help.bridge.why',
      [['capture', 'help.label.captures', 'help.bridge.fine.1.text'], ['warn', 'help.label.onepiece', 'help.bridge.fine.2.text']],
      {crop: 'a1:e6', board: 'Kg1 Ra1 Pa2 na6 ke8', steps: [
        {say: 'help.bridge.say.1'}, {play: true}, {pick: 'a1'},
        {say: 'help.bridge.say.2'}, {move: 'a1-a6'}, {say: 'help.bridge.say.3'}]}),
    mask: H('movement', 'help.mask.why',
      [['capture', 'help.label.captures', 'help.mask.fine.1.text']],
      {crop: 'a1:e4', board: 'Kg1 Bc1 Pb2 Pc2 Pd2 nd3 ke8', steps: [
        {say: 'help.mask.say.1'}, {play: true}, {pick: 'c1'},
        {say: 'help.mask.say.2'}, {move: 'c1-d3'}, {say: 'help.mask.say.3'}]}),
    echo: H('movement', 'help.echo.why',
      [['capture', 'help.label.captures', 'help.echo.fine.1.text']],
      {crop: 'b2:g7', board: 'Kg1 Nd4 Pe5 rf6 ke8', steps: [
        {say: 'help.echo.say.1'}, {play: true}, {pick: 'd4'},
        {say: 'help.echo.say.2'}, {move: 'd4-f6'}, {say: 'help.echo.say.3'}]}),
    anchor: H('movement', 'help.anchor.why',
      [NO_CAPTURE('help.anchor.fine.1.text')],
      {crop: 'c1:g6', board: 'Kg1 Be5 Pe4 Pf2 Pg2 ke8', steps: [
        {say: 'help.anchor.say.1'}, {play: true}, {pick: 'e5'},
        {say: 'help.anchor.say.2'}, {move: 'e5-e3'}, {say: 'help.anchor.say.3'}]}),
    escort: H('movement', 'help.escort.why',
      [NO_CAPTURE('help.escort.fine.1.text'), ['warn', 'help.label.besidetheking', 'help.escort.fine.2.text']],
      {crop: 'd1:h5', board: 'Kg2 Pf2 Ph2 ke8', steps: [
        {say: 'help.escort.say.1'}, {play: true}, {pick: 'f2'},
        {say: 'help.escort.say.2'}, {move: 'f2-g3'}, {say: 'help.escort.say.3'}]}),
    compass: H('movement', 'help.compass.why',
      [['capture', 'help.label.captures', 'help.compass.fine.1.text'], ['warn', 'help.label.homerank', 'help.compass.fine.2.text'], ['check', 'help.label.asalaw', 'help.compass.fine.3.text']],
      {crop: 'a1:f5', board: 'Kg1 Rb2 Rf2 Pe4 nd3 ke8', steps: [
        {say: 'help.compass.say.1'}, {play: true}, {pick: 'e4'},
        {say: 'help.compass.say.2'}, {move: 'e4-d3'}, {say: 'help.compass.say.3'}]}),
    tunnel: H('movement', 'help.tunnel.why',
      [NO_CAPTURE('help.tunnel.fine.1.text'), ['warn', 'help.label.anypiece', 'help.tunnel.fine.2.text']],
      {crop: 'a2:h7', board: 'Kg1 Ra4 Pc4 pe4 ph7 kg8', steps: [
        {say: 'help.tunnel.say.1'}, {play: true}, {pick: 'a4'},
        {say: 'help.tunnel.say.2'}, {move: 'a4-h4'}, {say: 'help.tunnel.say.3'}]}),
    ferryman: H('movement', 'help.ferryman.why',
      [NO_CAPTURE('help.ferryman.fine.1.text')],
      {crop: 'a1:h3', board: 'Ke1 Nb1 Pa2 Pc2 Pd2 Pf2 Pg2 Ph2 ke8', steps: [
        {say: 'help.ferryman.say.1'}, {play: true}, {pick: 'b1'},
        {say: 'help.ferryman.say.2'}, {move: 'b1-g1'}, {say: 'help.ferryman.say.3'}]}),
    mirror: H('movement', 'help.mirror.why',
      [['capture', 'help.label.captures', 'help.mirror.fine.1.text']],
      {crop: 'a2:h6', board: 'Kg1 Bc4 Pd4 pe5 nf4 ke8', steps: [
        {say: 'help.mirror.say.1'}, {play: true}, {pick: 'c4'},
        {say: 'help.mirror.say.2'}, {move: 'c4-f4'}, {say: 'help.mirror.say.3'}]}),
    orbit: H('movement', 'help.orbit.why',
      [['capture', 'help.label.captures', 'help.orbit.fine.1.text']],
      {crop: 'a1:e5', board: 'Kg1 Qd1 ka5 re5', steps: [
        {say: 'help.orbit.say.1'}, {play: true}, {pick: 'd1'},
        {say: 'help.orbit.say.2'}, {move: 'd1-c3'}, {say: 'help.orbit.say.3'}]}),
    holiday: H('movement', 'help.holiday.why',
      [['capture', 'help.label.captures', 'help.holiday.fine.1.text']],
      {crop: 'a1:h4', board: 'Kg1 Pf2 Pg2 Ph2 ra1 ke8', check: true, steps: [
        {say: 'help.holiday.say.1'}, {play: true}, {pick: 'g1'},
        {say: 'help.holiday.say.2'}, {move: 'g1-f3'}, {say: 'help.holiday.say.3'}]}),
    tower: H('movement', 'help.tower.why',
      [['capture', 'help.label.captures', 'help.tower.fine.1.text']],
      {crop: 'a1:f6', board: 'Kg1 Ra1 Pa2 nb6 bf3 ke8', steps: [
        {say: 'help.tower.say.1'}, {play: true}, {pick: 'a1'},
        {say: 'help.tower.say.2'}, {move: 'a1-b3'}, {say: 'help.tower.say.3'}]}),
    // Status (cards v2 stage 3): the badges on the mini board come from the engine's s.status
    tin: H('status', 'help.tin.why',
      [['warn', 'help.label.promotion', 'help.tin.fine.1.text'],
        ['capture', 'help.label.uncapturable', 'help.tin.fine.2.text']],
      {crop: 'c1:h8', board: 'Kg1 Pd4 ke8 qd8', steps: [
        {say: 'help.tin.say.1'}, {play: true}, {pick: 'd4'}, {say: 'help.tin.say.2'},
        {move: 'd4-d5'}, {pick: 'd8', plain: true}, {say: 'help.tin.say.3'}, {reply: 'd8-d6'}]}),
    cloak: H('status', 'help.cloak.why',
      [['capture', 'help.label.forced', 'help.cloak.fine.1.text'],
        ['check', 'help.label.checkfirst', 'help.cloak.fine.2.text']],
      {crop: 'c1:h8', board: 'Kg1 Re1 Bf5 kg8 re8 pf7 pg7 ph7', steps: [
        {say: 'help.cloak.say.1'}, {play: true}, {pick: 'f5'},
        {say: 'help.cloak.say.2'}, {move: 'f5-c8'}, {pick: 'e8', plain: true},
        {say: 'help.cloak.say.3'}, {reply: 'e8-c8'}, {say: 'help.cloak.say.4'}]}),
    duckling: H('status', 'help.duckling.why',
      [['random', 'help.label.grows', 'help.duckling.fine.1.text'],
        ['capture', 'help.label.counting', 'help.duckling.fine.2.text'], ['warn', 'help.label.promotion', 'help.duckling.fine.3.text']],
      {crop: 'c3:g8', board: 'Kg3 Pe4 kg8 nd5 be6', steps: [
        {say: 'help.duckling.say.1'}, {play: true}, {pick: 'e4'}, {move: 'e4-d5'},
        {say: 'help.duckling.say.2'}, {reply: 'g8-f8'}, {say: 'help.duckling.say.3'},
        {reply: 'd5-e6'}, {say: 'help.duckling.say.4'}]}),
    blunder: H('status', 'help.blunder.why',
      [['capture', 'help.label.theshot', 'help.blunder.fine.1.text'],
        ['warn', 'help.label.limits', 'help.blunder.fine.2.text'], ['check', 'help.label.reach', 'help.blunder.fine.3.text']],
      {crop: 'c1:g6', board: 'Ke1 re3 nc3 kg5', check: true, steps: [
        {say: 'help.blunder.say.1'}, {play: true}, {pick: 'e1'}, {move: 'e1-e3'},
        {reply: 'g5-g6'}, {pick: 'e1', plain: true}, {say: 'help.blunder.say.2'}, {reply: 'e1-c3'}]}),
    snare: H('status', 'help.snare.why',
      [['place', 'help.label.afteryourmove', 'help.snare.fine.1.text'],
        ['capture', 'help.label.springs', 'help.snare.fine.2.text'],
        ['warn', 'help.label.held', 'help.snare.fine.3.text'],
        ['hidden', 'help.label.hidden', 'help.snare.fine.4.text']],
      {crop: 'a1:g5', board: 'Kg1 Nc3 ke8 nb4', steps: [
        {say: 'help.snare.say.1'}, {play: true}, {pick: 'c3'}, {move: 'c3-e2', place: 'd3'},
        {say: 'help.snare.say.2'}, {reply: 'b4-d3'}, {say: 'help.snare.say.3'}]}),
    potion: H('status', 'help.potion.why',
      [['capture', 'help.label.oneamove', 'help.potion.fine.1.text'],
        ['time', 'help.label.fiveturns', 'help.potion.fine.2.text'],
        ['check', 'help.label.check', 'help.potion.fine.3.text']],
      {crop: 'c1:g8', board: 'Kg1 Qc3 ke8 pc4 nd5', steps: [
        {say: 'help.potion.say.1'}, {play: true}, {pick: 'c3'}, {move: 'c3-c4', place: 'd5'},
        {say: 'help.potion.say.2'}, {reply: 'e8-f8'}, {say: 'help.potion.say.3'},
        {reply: 'c4-c8'}, {say: 'help.potion.say.4'}]}),
    plague: H('status', 'help.plague.why',
      [['warn', 'help.label.carriers', 'help.plague.fine.1.text'],
        ['random', 'help.label.spreads', 'help.plague.fine.2.text'], ['time', 'help.label.fatal', 'help.plague.fine.3.text'],
        ['warn', 'help.label.legality', 'help.plague.fine.4.text']],
      {crop: 'e3:h8', board: 'Kh3 Ne3 kh7 pe6 pg6', steps: [
        {say: 'help.plague.say.1'}, {play: true}, {pick: 'e3'}, {move: 'e3-f5'},
        {say: 'help.plague.say.2'}, {reply: 'h7-h8'}, {reply: 'h3-h4'}, {reply: 'h8-h7'}, {reply: 'h4-h3'},
        {say: 'help.plague.say.3'}, {reply: 'h7-h8'}, {reply: 'h3-h4'}, {say: 'help.plague.say.4'}]}),
    // Board
    drummer: H('board', 'help.drummer.why',
      [['place', 'help.label.youpick', 'help.drummer.fine.1.text'], ['check', 'help.label.incheck', 'help.drummer.fine.2.text'],
        ['warn', 'help.label.thepawn', 'help.drummer.fine.3.text']],
      {crop: 'a1:h5', board: 'Kg1 Pa2 Pg2 Ph2 bc5 ke8', check: true, steps: [
        {say: 'help.drummer.say.1'}, {play: true},
        {say: 'help.drummer.say.2'}, {move: 'a2-a3', place: 'f2'},
        {say: 'help.drummer.say.3'}]}),
    phoenix: H('board', 'help.phoenix.why',
      [['capture', 'help.label.onlyonawin', 'help.phoenix.fine.1.text'], ['warn', 'help.label.notthebackranks', 'help.phoenix.fine.2.text']],
      {crop: 'b2:f6', board: 'Kg1 Nd3 pe5 ke8', steps: [
        {say: 'help.phoenix.say.1'}, {play: true}, {pick: 'd3'},
        {say: 'help.phoenix.say.2'}, {move: 'd3-e5'}, {say: 'help.phoenix.say.3'}]}),
    changeling: H('board', 'help.changeling.why',
      [['capture', 'help.label.kings', 'help.changeling.fine.1.text'], ['check', 'help.label.safe', 'help.changeling.fine.2.text'],
        ['random', 'help.label.random', 'help.changeling.fine.3.text']],
      {crop: 'c1:g6', board: 'Kg1 Nc3 rf6 ke8', steps: [
        {say: 'help.changeling.say.1'}, {play: true}, {pick: 'c3'},
        {say: 'help.changeling.say.2'}, {move: 'c3-e4'}, {say: 'help.changeling.say.3'}]}),
    dragon: H('board', 'help.dragon.why',
      [['warn', 'help.label.thecost', 'help.dragon.fine.1.text'],
        ['capture', 'help.label.burns', 'help.dragon.fine.2.text'],
        ['capture', 'help.label.hardtokill', 'help.dragon.fine.3.text'],
        ['warn', 'help.label.fireballs', 'help.dragon.fine.4.text'],
        ['warn', 'help.label.thecurse', 'help.dragon.fine.5.text']],
      {crop: 'c1:h6', board: 'Kg1 Nf3 Ne2 Bc1 ph6 pf4 rh4 bf6 ke8', steps: [
        {say: 'help.dragon.say.1'}, {play: true}, {pick: 'f3'},
        {say: 'help.dragon.say.2'}, {move: 'f3-d4'},
        {say: 'help.dragon.say.3'},
        {say: 'help.dragon.say.4'}, {reply: 'h4-d4'},
        {say: 'help.dragon.say.5'}, {pick: 'd4', plain: true}, {reply: 'd4-h6'},
        {say: 'help.dragon.say.6'}, {reply: 'h4-d4'},
        {reply: 'g1-g2'}, {say: 'help.dragon.say.7'}, {reply: 'f6-d4'}]}),
    split: H('board', 'help.split.why',
      [['random', 'help.label.random', 'help.split.fine.1.text'], ['capture', 'help.split.label.fate', 'help.split.fine.2.text'],
        ['warn', 'help.split.label.merge', 'help.split.fine.3.text'], ['check', 'help.label.safe', 'help.split.fine.4.text']],
      {crop: 'b1:g5', board: 'Ka1 Qd1 kg5', steps: [
        {play: true}, {say: 'help.split.say.1'}, {pick: 'd1'}, {cast: 'd1-c2'}, {say: 'help.split.say.2'},
        {reply: 'g5-g4'}, {say: 'help.split.say.3'}, {pick: 'd1', mergeTo: 'c2'}, {merge: 'd1-c2'}, {say: 'help.split.say.4'}]}),
    // Hand
    post: H('hand', 'help.post.why',
      [['capture', 'help.label.themove', 'help.post.fine.1.text'], ['warn', 'help.label.emptydeck', 'help.post.fine.2.text'],
        ['hidden', 'help.label.online', 'help.post.fine.3.text']],
      {crop: 'c1:g4', board: 'Ke1 Pd2 Pe2 Pf2 Ng1 ke8', hand: {mine: ['tiptoe', 'leap'], deck: ['mask']}, steps: [
        {play: true}, {pick: 'e2'}, {say: 'help.post.say.1'}, {move: 'e2-e4'}, {say: 'help.post.say.2'}]}),
    found: H('hand', 'help.found.why',
      [['random', 'help.label.random', 'help.found.fine.1.text'], ['warn', 'help.label.needs', 'help.found.fine.2.text']],
      {crop: 'c1:g4', board: 'Ke1 Pd2 Pe2 Pf2 ke8', hand: {deck: ['leap', 'echo'], used: ['tower']}, steps: [
        {play: true}, {pick: 'd2'}, {say: 'help.found.say.1'}, {move: 'd2-d4'},
        {say: 'help.found.say.2'}]}),
    pickpocket: H('hand', 'help.pickpocket.why',
      [['random', 'help.label.random', 'help.pickpocket.fine.1.text'], ['hidden', 'help.label.faceup', 'help.pickpocket.fine.2.text'],
        ['warn', 'help.label.emptyhand', 'help.pickpocket.fine.3.text']],
      {crop: 'c1:g4', board: 'Ke1 Ng1 Pe2 ke8', hand: {theirs: ['tower', 'echo', 'leap']}, steps: [
        {play: true}, {pick: 'g1'}, {say: 'help.pickpocket.say.1'}, {move: 'g1-f3'},
        {say: 'help.pickpocket.say.2'}]}),
    // Tempo
    watch: H('tempo', 'help.watch.why',
      [['time', 'help.label.standard', 'help.watch.fine.1.text'], ['time', 'help.label.classic', 'help.watch.fine.2.text']],
      {crop: 'c1:g4', board: 'Ke1 Pd2 Pe2 Ng1 ke8', steps: [
        {play: true}, {pick: 'e2'}, {say: 'help.watch.say.1'}, {move: 'e2-e4'},
        {clock: true}, {say: 'help.watch.say.2'}]}),
    borrow: H('tempo', 'help.borrow.why',
      [['warn', 'help.label.waits', 'help.borrow.fine.1.text'], ['check', 'help.label.check', 'help.borrow.fine.2.text']],
      {crop: 'a3:h7', board: 'Kg1 Pe4 Nc3 pd7 pa7 ke8', steps: [
        {play: true}, {say: 'help.borrow.say.1'}, {move: 'e4-e5'},
        {say: 'help.borrow.say.2'}, {reply: 'a7-a6'}, {say: 'help.borrow.say.3'}, {reply: 'c3-a4'},
        {say: 'help.borrow.say.4'}]}),
    swap: H('tempo', 'help.swap.why',
      [['warn', 'help.label.endsaloan', 'help.swap.fine.1.text'], ['warn', 'help.label.waits', 'help.swap.fine.2.text'],
        ['check', 'help.label.checkmate', 'help.swap.fine.3.text']],
      {crop: 'a1:h8', board: 'Kg1 Pe2 Pd2 Qd1 ke8 pd7 pe7 qd8 ra8 rh8', steps: [
        {play: true}, {say: 'help.swap.say.1'}, {move: 'e2-e4'},
        {say: 'help.swap.say.2'}, {pov: 'Black'}, {say: 'help.swap.say.3'}, {reply: 'd7-d5'}]}),
    // Worlds
    duel: H('worlds', 'help.duel.why',
      [['capture', 'help.label.kings', 'help.duel.fine.1.text'], ['check', 'help.label.safe', 'help.duel.fine.2.text'],
        ['warn', 'help.label.howitfights', 'help.duel.fine.3.text']],
      {crop: 'b2:f7', board: 'Kg1 Nd4 be6 ke8', mode: 'duel', steps: [
        {say: 'help.duel.say.1'}, {pick: 'd4'}, {say: 'help.duel.say.2'},
        {reply: 'd4-e6', duel: true, banner: 'help.duel.banner'}, {say: 'help.duel.say.3'}]}),
    race: H('worlds', 'help.race.why',
      [['check', 'help.label.checkmate', 'help.race.fine.1.text'], ['warn', 'help.label.legally', 'help.race.fine.2.text']],
      {crop: 'a4:e8', board: 'Kd7 pa5 kh6', mode: 'race', steps: [
        {say: 'help.race.say.1'}, {pick: 'd7'},
        {reply: 'd7-d8'}, {say: 'help.race.say.2'}, {result: true}]}),
    hill: H('worlds', 'help.hill.why',
      [['warn', 'help.label.thethrone', 'help.hill.fine.1.text'], ['check', 'help.label.checkmate', 'help.hill.fine.2.text']],
      {crop: 'b2:h8', board: 'Kf3 kh8', mode: 'hill', steps: [
        {say: 'help.hill.say.1'}, {say: 'help.hill.say.2'}, {reply: 'f3-e4'},
        {say: 'help.hill.say.3'}, {reply: 'h8-h7'}, {result: true}]}),
    chaos: H('worlds', 'help.chaos.why',
      [['law', 'help.label.laws', 'help.chaos.fine.1.text'], ['warn', 'help.label.neverlaws', 'help.chaos.fine.2.text'],
        ['law', 'help.label.where', 'help.chaos.fine.3.text']],
      {crop: 'a1:h8', board: 'Kg1 Bc1 Pb2 Pc2 Pd2 ke8 bc8 pb7 pc7 pd7', mode: 'chaos', steps: [
        {say: 'help.chaos.say.1'}, {say: 'help.chaos.say.2'}, {move: 'c1-d3', card: 'mask'},
        {say: 'help.chaos.say.3'}, {reply: 'c8-d6'}]}),
    oblivion: H('worlds', 'help.oblivion.why',
      [['warn', 'help.label.danger', 'help.oblivion.fine.1.text'], ['capture', 'help.label.losses', 'help.oblivion.fine.2.text'],
        ['check', 'help.label.safe', 'help.oblivion.fine.3.text'], ['time', 'help.label.refusal', 'help.oblivion.fine.4.text']],
      {crop: 'e1:h8', board: 'Kg1 Nf3 ph6 kh8', mode: 'oblivion', losses: {White: 3}, steps: [
        {pick: 'f3'}, {say: 'help.oblivion.say.1'}, {reply: 'f3-g5', chance: 75, roll: 0}, {say: 'help.oblivion.say.2'},
        {reply: 'h8-g8'}, {reply: 'f3-g5', chance: 75, roll: .25}, {reply: 'g8-h8'},
        {pick: 'g5'}, {say: 'help.oblivion.say.3'}, {reply: 'g5-f3', chance: 100, roll: 0}]}),
    sniper: H('status', 'help.sniper.why',
      [['time', 'help.sniper.duration', 'help.sniper.fine.1.text'],
        ['check', 'help.label.check', 'help.sniper.fine.2.text'],
        ['warn', 'help.label.danger', 'help.sniper.fine.3.text']],
      {crop: 'c1:h8', board: 'Kh1 Bc1 qd6 kh8', steps: [
        {pov: 'Black'}, {say: 'help.sniper.say.1'}, {move: 'c1-f4'}, {say: 'help.sniper.say.2'},
        {reply: 'd6-e5'}, {reply: 'f4-e5'}, {say: 'help.sniper.say.3'},
        {reply: 'h8-h7'}, {say: 'help.sniper.say.4'}, {reply: 'h1-g1'}]}),
    bomb: H('board', 'help.bomb.why',
      [['warn', 'help.label.thethrone', 'help.bomb.fine.1.text'],
        ['check', 'help.label.safe', 'help.bomb.fine.2.text'],
        ['capture', 'help.label.losses', 'help.bomb.fine.3.text'],
        ['random', 'help.bomb.powers', 'help.bomb.fine.4.text'],
        ['time', 'help.bomb.statuses', 'help.bomb.fine.5.text']],
      {crop: 'a1:h8', board: 'Kd4 Nb2 pe5 kh8', mode: 'hill', check: true, steps: [
        {say: 'help.bomb.say.1'}, {pick: 'd4'}, {move: 'd4-c3', roll: 0}, {say: 'help.bomb.say.2'},
        {reply: 'h8-h7'}, {say: 'help.bomb.say.3'}, {reply: 'b2-b3'}]})
  };

  // Rows every card shares, computed from game.js so they can never disagree with the rules.
  function fineRows(id) {
    const d = data[id], slot = typeof SLOT !== 'undefined' ? SLOT[id] : null;
    const row = (ic, label, text) => [ic, CM.t(label), CM.t(text)];
    const rows = d.fine.map(r => row(r[0], r[1], r[2]));
    if (id === 'oblivion' && CM.match?.s?.mode === id) {
      const s = CM.match.s;
      const current = CM.t('help.oblivion.current', {
        turnArmy: s.turn, n: armyLosses(s, s.turn), risk: oblivionRisk(s)
      });
      const losses = rows.find((_, i) => d.fine[i][1] === 'help.label.losses');
      losses[2] = `${current} ${losses[2]}`;
    }
    if (d.kind === KIND.worlds) return WORLD_ROWS.map(r => row(r[0], r[1], r[2])).concat(rows, [row('law', 'help.label.pandemonium', 'help.fine.neverlaw')]);
    if (id !== 'drummer') rows.push(row('check', 'help.label.worksincheck', 'help.fine.worksincheck'));
    if (LAWFUL.has(id)) rows.push([ 'law', CM.t('help.label.pandemonium'), slot === '*' ? CM.t('help.fine.law.any') : CM.t('help.fine.law.piece', {slotPiece: slot})]);
    else rows.push(row('law', 'help.label.pandemonium', 'help.fine.neverlaw.rule'));
    if (slot) rows.push(['slot', CM.t('help.label.unhinged'), slot === '*' ? CM.t('help.fine.slot.any') : CM.t('help.fine.slot.piece', {slotPiece: slot})]);
    return rows;
  }

  // ---------- simulation on the real engine (pure) ----------
  const sqOf = s => { const x = s.charCodeAt(0) - 97, y = 8 - Number(s.slice(1)); return x >= 0 && x < 8 && y >= 0 && y < 8 ? 8 * y + x : -1; };
  const nameOf = i => 'abcdefgh'[i % 8] + (8 - (i >> 3));
  function cropOf(demo) {
    const [a, b] = demo.crop.split(':').map(sqOf);
    return {x0: Math.min(a % 8, b % 8), x1: Math.max(a % 8, b % 8), y0: Math.min(a >> 3, b >> 3), y1: Math.max(a >> 3, b >> 3)};
  }
  const inCrop = (c, i) => i % 8 >= c.x0 && i % 8 <= c.x1 && (i >> 3) >= c.y0 && (i >> 3) <= c.y1;
  // A seeded random for applyEffects, so a demo always shows the same draw.
  const seeded = seed => () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
  // The engine's ending() text (English data) shown in the reader's language: 'White wins \u00b7 Claim the Throne'.
  function resultText(text) {
    const p = CM.i18n.parseResult(text);
    if (!p.winner && !p.draw) return text;
    const head = p.winner ? CM.t('result.wins', {winnerSeat: p.winner}) : CM.t('result.draw');
    const how = !p.how ? '' : typeof cards !== 'undefined' && cards[p.how] ? CM.cardName(p.how)
      : ['checkmate', 'time', 'resignation', 'abandoned', 'stalemate'].includes(p.how) ? CM.t('help.result.how.' + p.how) : p.how; // an unknown ending stays the engine's own English
    return how ? CM.t('help.result', {head, how}) : head;
  }
  function simulate(id) {
    const demo = data[id] && data[id].demo, errors = [], events = [], captions = [];
    if (!demo) return {events, errors: ['no demo'], captions, start: null, final: null};
    const err = m => errors.push(`${id}: ${m}`); // i18n-ok: audit message
    const crop = cropOf(demo);
    const s = {b: Array(64).fill(''), turn: demo.turn || 'White', rights: '', ep: -1, mode: demo.mode || null, woken: []};
    if (demo.mode === 'chaos') s.laws = [];
    if (demo.losses) s.losses = demo.losses;
    for (const tok of demo.board.split(/\s+/)) {
      const i = sqOf(tok.slice(1));
      if (!/^[pnbrqkdPNBRQKD]$/.test(tok[0]) || i < 0) err(`bad board token ${tok}`); else s.b[i] = tok[0]; // i18n-ok: audit message
    }
    if (!s.b.includes('K') || !s.b.includes('k')) err('both kings must be on the board');
    const king = c => s.b.indexOf(c === 'White' ? 'K' : 'k');
    if (threat(s, king(enemy(s.turn)), enemy(s.turn))) err('the side not to move starts in check');
    if (!!demo.check !== threat(s, king(s.turn), s.turn)) err(demo.check ? 'expected the side to move in check' : 'the side to move starts in check');
    const start = s.b.slice();
    const m = demo.hand ? {decks: {White: (demo.hand.deck || []).slice(), Black: []}, hands: {White: (demo.hand.mine || []).slice(), Black: (demo.hand.theirs || []).slice()},
      used: {White: (demo.hand.used || []).slice(), Black: []}} : null;
    const random = seeded(id.length * 7919 + 17);
    let state = s, pov = 'White';
    for (const st of demo.steps) {
      if (st.say != null) { const say = CM.t(st.say); captions.push(say); events.push({t: 'say', text: say}); if (say.length > 90) err(`caption over 90 characters: ${say}`); } // i18n-ok: audit message
      else if (st.play) events.push({t: 'play', card: id,
        targets: id === SPLIT_CROWN ? Array.from(actionBases(state, id), action => nameOf(action.from)) : []});
      else if (st.pick) {
        const i = sqOf(st.pick);
        if (i < 0 || !state.b[i]) { err(`pick ${st.pick} has no piece`); continue; } // i18n-ok: audit message
        const targets = st.mergeTo ? [st.mergeTo] : (id === SPLIT_CROWN ? castSquares(state, i) :
          legal(state, i, st.plain ? undefined : st.card || (data[id].kind === KIND.worlds ? undefined : id))).map(nameOf);
        events.push({t: 'pick', sq: st.pick, targets});
      } else if (st.cast || st.merge) {
        const [a, b] = (st.cast || st.merge).split('-'), from = sqOf(a), to = sqOf(b);
        const action = {t: st.cast ? 'cast' : 'merge', from, to};
        const cast = st.cast && castOutcomes(state, from, to).find(x => x.first === 'r' && x.second === 'n');
        if (!inCrop(crop, from) || !inCrop(crop, to) || (st.cast && !cast) || !actionLegal(state, action, [id])) {
          err(`invalid ${action.t} at ${a}-${b}`); // i18n-ok: audit message
          continue;
        }
        const n = resolveAction(state, action, {cast});
        events.push({t: 'move', action: action.t, from: a, to: b, before: state.b.slice(), after: n.b.slice(),
          stay: !!st.cast, effects: [], status: n.status || []});
        state = n;
      } else if (st.move || st.reply) {
        const [a, b] = (st.move || st.reply).split('-'), i = sqOf(a), j = sqOf(b);
        const card = st.reply ? undefined : st.card || id;
        if (i < 0 || j < 0) { err(`bad move ${st.move || st.reply}`); continue; } // i18n-ok: audit message
        if (!inCrop(crop, i) || !inCrop(crop, j)) err(`move ${a}-${b} leaves the crop`); // i18n-ok: audit message
        if (!legal(state, i, card).includes(j)) { err(`${a}-${b} is not legal${card ? ' with ' + card : ''}`); continue; } // i18n-ok: audit message
        if (st.duel && !duelOpens(state, i, j, card)) err(`${a}-${b} opens no duel`); // i18n-ok: audit message
        // A pick after the move (Drummer Boy square, Snare square, Love Potion conversion): st.place must be one of picks().
        let place = null, placementsList = [];
        const offered = picks(state, i, j, undefined, card).map(nameOf);
        if (offered.length) {
          placementsList = offered;
          place = sqOf(st.place || '');
          if (!offered.includes(st.place)) err(`pick ${st.place} is not offered (${offered.join(',')})`); // i18n-ok: audit message
        } else if (st.place) err(`pick ${st.place} but the move offers none`); // i18n-ok: audit message
        const swap = !!state.b[j] && side(state.b[j]) === side(state.b[i]);
        const action = {t: 'move', from: i, to: j, card, place: place >= 0 ? place : undefined};
        if (st.chance != null && oblivionChance(state, action) !== st.chance) err('unexpected success odds');
        const n = resolveAction(state, action, st.roll == null ? {outcome: null} : {random: () => st.roll});
        let results = [];
        const all = (n.lastMove && n.lastMove.effects || []).filter(e => e.kind !== 'place');
        // Hand effects (draw, return, discard) need demo.hand; board reports (trap, spring, die, convert, defect) pass through;
        // trade and grow change n in place, so mid is the board before them.
        const BOARD = new Set(['trade', 'grow']);
        const fx = all.filter(e => !BOARD.has(e.kind)), tradeFx = all.filter(e => BOARD.has(e.kind));
        if (fx.length) {
          if (fx.some(e => ['draw', 'return', 'discard'].includes(e.kind)) && !m) err('a hand effect needs demo.hand');
          else { if (m && fx.some(e => ['draw', 'return', 'discard'].includes(e.kind))) m.used.White.push(id); results = applyEffects(m || {s: n, hands: {}, decks: {}, used: {}}, 'White', fx, random); }
        }
        const mid = tradeFx.length ? n.b.slice() : null;
        if (tradeFx.length) {
          results = results.concat(applyEffects({s: n, hands: {}, decks: {}, used: {}}, 'White', tradeFx, random));
          for (const r of results) if (r.kind === 'trade' && (r.a == null || !inCrop(crop, r.a) || !inCrop(crop, r.b))) err('the trade leaves the crop or finds no pair');
        }
        if (id === 'sniper') {
          const visible = sniperView(n, pov);
          events.push({t: 'snapshot', board: visible.b.slice(), status: visible.status || []});
          state = n;
          continue;
        }
        events.push({t: 'move', from: a, to: b, card: card || null, swap, banner: st.banner ? CM.t(st.banner) : null, place: place >= 0 ? nameOf(place) : null,
          placements: placementsList, before: state.b.slice(), mid, after: n.b.slice(), effects: results,
          stay: !swap && i !== j && n.b[i] === state.b[i], sealedCenter: n.sealedCenter,
          status: (n.status || []).map(x => ({...x}))});
        state = n;
      } else if (st.banner) events.push({t: 'banner', text: CM.t(st.banner)});
      else if (st.clock) events.push({t: 'clock'});
      else if (st.pov) { pov = st.pov; events.push({t: 'pov', side: st.pov}); }
      else if (st.result) {
        const text = ending(state, []);
        if (!text) err('result step but the game goes on');
        events.push({t: 'result', text: resultText(text)});
      } else err(`unknown step ${JSON.stringify(st)}`); // i18n-ok: audit message
    }
    if (!captions.length) err('no captions');
    return {events, errors, captions, start, final: state.b.slice(), pov, crop};
  }

  // ---------- status badges on the mini board (variant B of docs/review/status-badges-mockup.html) ----------
  // A coloured ring under the piece plus a count chip; a snare is variant A's dashed square. Icons are on a 10 x 10 grid:
  // .st parts are stroked, the rest is filled with the badge text colour.
  const ICO = {
    shield: '<path d="M5 .9 8.6 2.2V5c0 2-1.6 3.3-3.6 4.1C3 8.3 1.4 7 1.4 5V2.2Z"/>',
    cloak: '<path d="M3 1.2h4l1.9 7.6H1.1Z"/>',
    duckling: '<path d="M5 1c2 0 3 2.2 3 4.1C8 7.2 6.8 9 5 9S2 7.2 2 5.1C2 3.2 3 1 5 1Z"/>',
    blunder: '<circle class="st" cx="5" cy="5" r="2.9"/><path class="st" d="M5 .6v2.1M5 7.3v2.1M.6 5h2.1M7.3 5h2.1"/>',
    charm: '<path d="M5 8.6 1.4 5A2.1 2.1 0 0 1 5 2.6 2.1 2.1 0 0 1 8.6 5Z"/>',
    plague: '<circle cx="5" cy="5" r="2"/><circle cx="5" cy="1.6" r="1.1"/><circle cx="2" cy="7" r="1.1"/><circle cx="8" cy="7" r="1.1"/>',
    snare: '<path class="st" d="M1.5 1.5 8.5 8.5M8.5 1.5 1.5 8.5"/><circle class="st" cx="5" cy="5" r="3.2"/>',
    scorch: '<path d="M5 0C6 3 9 4 9 7a4 3 0 0 1-8 0c0-2 2-3 2-5 1 1 1 2 2 2C5 3 5 1 5 0Z"/>'
  };
  const splitIcon = '<svg class="ico" viewBox="0 0 10 10" aria-hidden="true"><path d="M4 3 5.1 1.9a2.1 2.1 0 0 1 3 3L7 6M6 7 4.9 8.1a2.1 2.1 0 0 1-3-3L3 4M3.7 6.3l2.6-2.6"/></svg>';
  const powerIcon = '<svg class="ico" viewBox="0 0 10 10" aria-hidden="true"><path d="M5 0.8 6.2 3.8 9.2 5 6.2 6.2 5 9.2 3.8 6.2 .8 5l3-1.2Z"/></svg>';
  const powerName = power => power === 'sidestep' ? CM.t('table.st.sidestep') : CM.cardName(power);
  const powerLabel = power => CM.t('table.st.power', {power: powerName(power)});
  const ico = k => `<svg class="mbs-ico" viewBox="0 0 10 10" aria-hidden="true">${ICO[k]}</svg>`;
  // engine status kind -> badge name; the number shown is turns left (plies / 2, rounded up), captures for the cygnet, none otherwise.
  const BADGE = {shield: 'shield', taunt: 'cloak', cygnet: 'duckling', gun: 'blunder', charm: 'charm', follower: 'follower', sick: 'plague', trap: 'snare', scorch: 'scorch', 'split-link': 'split'};
  const hot = x => x.kind === 'scorch' && x.n >= 2;
  const countOf = x => x.kind === 'scorch' ? String(x.n || 1) : x.kind === 'cygnet' ? `${x.n || 0}/2` : x.kind === 'follower' || x.plies == null ? '' : String(Math.ceil(x.plies / 2));
  // The two badge layers' HTML for a status list; cell(at) gives the inline position of a square (empty when it is out of view).
  function badgeHtml(list, cell) {
    let rings = '', chips = '';
    const at = new Map();
    for (const x of list) if ((BADGE[x.kind] || x.kind === 'power') && cell(x.at)) (at.get(x.at) || at.set(x.at, []).get(x.at)).push(x);
    for (const [sq, xs] of at) {
      const pos = cell(sq), traps = xs.filter(x => x.kind === 'trap'), own = xs.filter(x => x.kind !== 'trap' && x.kind !== 'split-link' && x.kind !== 'power');
      const split = xs.find(x => x.kind === 'split-link');
      if (xs.some(x => x.kind === 'power')) chips += `<span class="mbs" style="${pos}"><span class="mbs-chip st-power" data-st="power">${powerIcon}</span></span>`;
      if (split) chips += `<span class="mbs" style="${pos}"><span class="mbs-chip st-split" data-st="split">${splitIcon}${split.id}</span></span>`;
      if (traps.length) rings += `<span class="mbs" style="${pos}"><span class="mbs-snare" data-st="snare"><span class="mbs-pill">${ico('snare')}</span></span></span>`;
      rings += own.map((x, k) => `<span class="mbs" style="${pos}"><span class="mbs-ring${k ? ' r2' : ''}${x.kind === 'sick' && x.plies <= 2 ? ' is-dying' : ''}${x.kind === 'follower' ? ' is-follow' : ''}${hot(x) ? ' is-hot' : ''}" data-st="${BADGE[x.kind]}"></span></span>`).join('');
      const chipped = own.filter(x => x.kind !== 'follower');
      chips += chipped.map((x, k) => `<span class="mbs" style="${pos}"><span class="mbs-chip${chipped.length > 1 ? (k ? ' r' : ' l') : ''}${x.kind === 'sick' && x.plies <= 2 ? ' is-dying' : ''}${hot(x) ? ' is-hot' : ''}" data-st="${BADGE[x.kind]}" data-n="${countOf(x)}">${ico(BADGE[x.kind])}${countOf(x)}</span></span>`).join('');
    }
    return {rings, chips};
  }

  // ---------- the mini board (DOM) ----------
  const STOP = {};
  const EASE = 'cubic-bezier(0.65, 0, 0.35, 1)';
  const esc = s => CM.esc(s);
  function mount(host, id, opts = {}) {
    const sim = simulate(id);
    if (sim.errors.length && root.console) console.error('Card help demo', sim.errors); // i18n-ok: developer log
    const {x0, x1, y0, y1} = sim.crop, cols = x1 - x0 + 1, rows = y1 - y0 + 1;
    const demo = data[id].demo;

    // One board element; pov can change mid-demo (Treaty), which redraws the squares and re-places the pieces.
    function board(still) {
      const el = document.createElement('div');
      el.className = 'mb' + (still ? ' mb--still' : '') + (cols >= 7 ? ' mb--wide' : '');
      el.style.setProperty('--cols', cols); el.style.setProperty('--rows', rows);
      el.innerHTML = '<div class="mb__sq"></div><svg class="mb__path" aria-hidden="true"></svg><div class="mb__marks"></div><div class="mb__stb"></div><div class="mb__pcs"></div><div class="mb__stt"></div><div class="mb__fly"></div>';
      el.setAttribute('role', 'img');
      return el;
    }
    // A context drives one board. instant: no animation and no waits (stills).
    function context(el, run, instant, hooks = {}) {
      let pov = 'White';
      const sq = el.querySelector('.mb__sq'), pcs = el.querySelector('.mb__pcs'), marks = el.querySelector('.mb__marks'),
        path = el.querySelector('.mb__path'), fly = el.querySelector('.mb__fly'), stb = el.querySelector('.mb__stb'), stt = el.querySelector('.mb__stt'), pos = new Map();
      let shown = [], sealedCenter = false;
      const col = i => pov === 'White' ? i % 8 - x0 : x1 - i % 8, row = i => pov === 'White' ? (i >> 3) - y0 : y1 - (i >> 3);
      const tr = s => { const i = sqOf(s); return `translate(${col(i) * 100}%, ${row(i) * 100}%)`; };
      const inside = s => inCrop(sim.crop, sqOf(s));
      function squares() {
        let h = '';
        const ys = [], xs = [];
        for (let y = y0; y <= y1; y++) ys.push(y);
        for (let x = x0; x <= x1; x++) xs.push(x);
        if (pov !== 'White') { ys.reverse(); xs.reverse(); }
        ys.forEach((y, r) => xs.forEach((x, c) => {
          const lab = (r === ys.length - 1 ? `<em class="f">${'abcdefgh'[x]}</em>` : '') + (c === 0 ? `<em class="r">${8 - y}</em>` : '');
          const at = 8 * y + x;
          h += `<span class="${(x + y) % 2 ? '' : 'is-light'}${sealedCenter && CENTER.includes(at) ? ' is-sealed' : ''}" data-sq="${nameOf(at)}">${lab}</span>`;
        }));
        sq.innerHTML = h;
        path.setAttribute('viewBox', `0 0 ${cols} ${rows}`);
        path.setAttribute('preserveAspectRatio', 'none');
      }
      const anim = (node, frames, o) => instant ? Promise.resolve() : node.animate(frames, {easing: EASE, ...o}).finished.catch(() => {});
      const alive = () => { if (run.dead || (run.seen && !host.isConnected)) { run.dead = true; throw STOP; } if (host.isConnected) run.seen = true; };
      function put(s, p) {
        let e = pos.get(s);
        if (!e) { const n = document.createElement('div'); n.className = 'mb__pc'; pcs.append(n); e = {el: n}; pos.set(s, e); }
        e.el.style.transform = tr(s);
        if (e.p !== p) { e.p = p; e.el.innerHTML = chessman(p); }
        e.el.hidden = !inside(s);
        return e;
      }
      function load(b) { pcs.innerHTML = ''; pos.clear(); b.forEach((p, i) => { if (p) put(nameOf(i), p); }); }
      // Status badges: rings and snares under the pieces, count chips above them.
      function badges(list) {
        shown = list;
        const h = badgeHtml(list, i => inside(nameOf(i)) ? `left:${col(i) * 100 / cols}%;top:${row(i) * 100 / rows}%` : ''); // i18n-ok: CSS
        stb.innerHTML = h.rings; stt.innerHTML = h.chips;
      }
      squares();
      load(sim.start);
      const ctx = {
        async wait(ms) { if (instant) return; let t = 0; while (t < ms) { await new Promise(r => setTimeout(r, 40)); alive(); if (!run.paused) t += 40; } },
        clear() { marks.innerHTML = ''; path.innerHTML = ''; sq.querySelectorAll('.is-sel, .is-last').forEach(n => n.classList.remove('is-sel', 'is-last')); },
        select(s) { const n = sq.querySelector(`[data-sq="${s}"]`); if (n) n.classList.add('is-sel'); },
        last(...list) { for (const s of list) { const n = sq.querySelector(`[data-sq="${s}"]`); if (n) n.classList.add('is-last'); } },
        marks(list) { for (const s of list) { if (!inside(s)) continue; const mk = document.createElement('span'); mk.className = 'mb__mark' + (pos.get(s) ? ' is-hit' : ''); mk.style.transform = tr(s); marks.append(mk); } },
        path(a, b) { const A = sqOf(a), B = sqOf(b); path.innerHTML = /* i18n-ok: SVG */ `<line x1="${col(A) + .5}" y1="${row(A) + .5}" x2="${col(B) + .5}" y2="${row(B) + .5}"/>`; },
        async play(card) {
          if (instant) return;
          fly.innerHTML = CM.card(card, {variant: 'mini'});
          await anim(fly.firstElementChild, [{transform: 'translateY(70%) scale(.6)', opacity: 0}, {transform: 'none', opacity: 1, offset: .45},
            {transform: 'scale(1.06)', opacity: 1, offset: .75}, {transform: 'scale(.9)', opacity: 0}], {duration: 1100});
          fly.innerHTML = ''; alive();
        },
        async banner(text, tone) {
          fly.innerHTML = `<span class="mb__banner${tone ? ' mb__banner--' + tone : ''}">${esc(text)}</span>`;
          if (instant) return;
          await anim(fly.firstElementChild, [{transform: 'scale(.7)', opacity: 0}, {transform: 'scale(1.05)', opacity: 1, offset: .3}, {transform: 'none', opacity: 1}], {duration: 520});
          await ctx.wait(900);
          if (tone !== 'result') { await anim(fly.firstElementChild, [{opacity: 1}, {opacity: 0}], {duration: 260}); fly.innerHTML = ''; }
        },
        // Moves the piece (both for an Understudy swap), then syncs to the engine's after board:
        // a captured piece fades, a placed or promoted piece pops in.
        async move(ev) {
          const a = ev.from, b = ev.to, mover = pos.get(a), other = pos.get(b);
          if (ev.stay) {
            // A burn or a fireball: the mover stays put and only flares; the sync below fades a burned pawn.
            await anim(mover.el.firstElementChild || mover.el, [{transform: 'none'}, {transform: 'scale(1.2)', offset: .4}, {transform: 'none'}], {duration: 460});
            alive();
          } else {
            await Promise.all([anim(mover.el, [{transform: tr(a)}, {transform: tr(b)}], {duration: 460}),
              ev.swap && other ? anim(other.el, [{transform: tr(b)}, {transform: tr(a)}], {duration: 460}) : null]);
            alive();
            pos.delete(a); pos.delete(b);
            if (ev.swap && other) { pos.set(a, other); other.el.style.transform = tr(a); }
            else if (other) { const v = other.el; anim(v, [{opacity: 1, transform: tr(b)}, {opacity: 0, transform: tr(b) + ' scale(.55)'}], {duration: 260}).then(() => v.remove()); }
            pos.set(b, mover); mover.el.style.transform = tr(b);
          }
          const fresh = [];
          (ev.mid || ev.after).forEach((p, i) => {
            const s = nameOf(i), e = pos.get(s);
            if (s === ev.place && p) return;
            if (!p && e) { const v = e.el; pos.delete(s); anim(v, [{opacity: 1, transform: tr(s)}, {opacity: 0, transform: tr(s) + ' scale(.55)'}], {duration: 300}).then(() => v.remove()); }
            else if (p && (!e || e.p !== p)) fresh.push(put(s, p));
          });
          for (const e of fresh) anim(e.el.firstElementChild || e.el, [{transform: 'scale(.3)', opacity: 0}, {transform: 'scale(1.12)', opacity: 1, offset: .7}, {transform: 'none', opacity: 1}], {duration: 360});
        },
        // Changeling: the two pieces glide to each other's squares.
        async trade(r) {
          if (r.a == null) return;
          const a = nameOf(r.a), b = nameOf(r.b), pa = pos.get(a), pb = pos.get(b);
          if (!pa || !pb) return;
          await Promise.all([anim(pa.el, [{transform: tr(a)}, {transform: tr(b)}], {duration: 620}), anim(pb.el, [{transform: tr(b)}, {transform: tr(a)}], {duration: 620})]);
          alive();
          pos.set(a, pb); pos.set(b, pa); pb.el.style.transform = tr(a); pa.el.style.transform = tr(b);
          ctx.clear(); ctx.last(a, b);
        },
        badges,
        sealCenter() { if (!sealedCenter) { sealedCenter = true; squares(); } },
        async pop(s, p) { const e = put(s, p); await anim(e.el.firstElementChild || e.el, [{transform: 'translateY(-40%) scale(.4)', opacity: 0}, {transform: 'none', opacity: 1}], {duration: 380}); },
        async pov(side) {
          await anim(el, [{opacity: 1}, {opacity: 0}], {duration: 240});
          pov = side; squares(); for (const [s, e] of pos) e.el.style.transform = tr(s); badges(shown);
          await anim(el, [{opacity: 0}, {opacity: 1}], {duration: 240});
        },
        load, hand: hooks.hand || null, clock: hooks.clock || null, say: hooks.say || (() => {})
      };
      return ctx;
    }

    // Runs the simulation's events on a context; the stills use instant contexts.
    async function perform(ctx, upto = Infinity) {
      let n = 0, cur = [];
      for (const ev of sim.events) {
        if (n++ >= upto) break;
        if (ev.t === 'say') { ctx.say(ev.text); await ctx.wait(1250); }
        else if (ev.t === 'play') { await ctx.play(ev.card); ctx.marks(ev.targets); }
        else if (ev.t === 'pick') { ctx.clear(); ctx.select(ev.sq); ctx.marks(ev.targets); await ctx.wait(900); }
        else if (ev.t === 'move') {
          ctx.clear(); ctx.select(ev.from);
          if (ev.action === 'cast') ctx.marks([ev.to]); else ctx.path(ev.from, ev.to);
          await ctx.wait(450); ctx.clear();
          ctx.badges(cur.filter(x => x.kind === 'trap' || (x.kind === 'scorch' && (ev.stay || (x.at !== sqOf(ev.from) && x.at !== sqOf(ev.to))))));
          if (ev.banner) await ctx.banner(ev.banner);
          await ctx.move(ev);
          if (ev.sealedCenter) ctx.sealCenter();
          ctx.last(ev.from, ev.to);
          if (ev.place) { ctx.marks(ev.placements); await ctx.wait(650); ctx.clear(); ctx.last(ev.from, ev.to); if (ev.after[sqOf(ev.place)]) await ctx.pop(ev.place, ev.after[sqOf(ev.place)]); }
          for (const r of ev.effects) {
            if (r.kind === 'trade') await ctx.trade(r);
            else if (r.kind === 'grow') await ctx.pop(nameOf(r.at), r.piece);
            else if (ctx.hand) await ctx.hand.effect(r);
          }
          cur = ev.status; ctx.badges(cur);
          await ctx.wait(350);
        } else if (ev.t === 'snapshot') {
          ctx.clear(); ctx.load(ev.board); cur = ev.status; ctx.badges(cur);
          await ctx.wait(650);
        } else if (ev.t === 'banner') await ctx.banner(ev.text);
        else if (ev.t === 'clock') { if (ctx.clock) await ctx.clock(); }
        else if (ev.t === 'pov') await ctx.pov(ev.side);
        else if (ev.t === 'result') await ctx.banner(ev.text, 'result');
      }
    }

    // A small strip for Hand cards: your deck, hand and used pile, or the opponent's hand.
    function strip(instant) {
      const h = demo.hand;
      if (!h) return null;
      const el = document.createElement('div');
      el.className = 'mb-hand';
      el.setAttribute('aria-hidden', 'true');
      const group = (key, label, inner) => `<span class="mb-hand__group" data-g="${key}"><span class="mb-hand__cards">${inner}</span><span class="mb-hand__label">${label}</span></span>`;
      const face = c => `<span class="mb-hand__card">${CM.card(c, {variant: 'mini'})}</span>`, back = () => `<span class="mb-hand__card">${CM.cardBack()}</span>`;
      el.innerHTML = (h.deck ? group('deck', CM.t('help.hand.deck'), back()) : '') + (h.mine ? group('mine', CM.t('help.hand.hand'), h.mine.map(face).join('')) : '') +
        (h.used ? group('used', CM.t('help.hand.used'), h.used.map(face).join('')) : '') +
        (h.theirs ? group('theirs', CM.t('help.hand.theirs'), h.theirs.map(back).join('')) + group('gone', CM.t('help.hand.theirsused'), '') : '');
      const cardsOf = k => el.querySelector(`[data-g="${k}"] .mb-hand__cards`);
      const anim = (node, frames, o) => instant ? Promise.resolve() : node.animate(frames, {easing: EASE, ...o}).finished.catch(() => {});
      const shift = (node, from) => { const a = from.getBoundingClientRect(), b = node.getBoundingClientRect(); return `translate(${a.left - b.left}px, ${a.top - b.top}px)`; };
      return {
        el,
        async effect(r) {
          if (!r.id) return;
          if (r.kind === 'draw') {
            const slot = document.createElement('span'); slot.className = 'mb-hand__card'; slot.innerHTML = CM.cardBack(); cardsOf('mine').append(slot);
            await anim(slot, [{transform: shift(slot, cardsOf('deck'))}, {transform: 'none'}], {duration: 520});
            await anim(slot, [{transform: 'scaleX(1)'}, {transform: 'scaleX(0)'}], {duration: 160});
            slot.innerHTML = CM.card(r.id, {variant: 'mini'});
            await anim(slot, [{transform: 'scaleX(0)'}, {transform: 'scaleX(1)'}], {duration: 160});
          } else if (r.kind === 'return') {
            const card = cardsOf('used').querySelector(`[data-card="${r.id}"]`);
            const slot = card ? card.parentElement : null;
            if (!slot) return;
            await anim(slot, [{transform: 'none', opacity: 1}, {transform: shift(slot, cardsOf('deck')), opacity: .2}], {duration: 560});
            slot.remove();
          } else if (r.kind === 'discard') {
            const slot = cardsOf('theirs').lastElementChild;
            if (!slot) return;
            const gone = cardsOf('gone');
            await anim(slot, [{transform: 'none'}, {transform: 'translateY(-30%) scaleX(0)'}], {duration: 260});
            slot.innerHTML = CM.card(r.id, {variant: 'mini'});
            gone.append(slot);
            await anim(slot, [{transform: 'scaleX(0)'}, {transform: 'scaleX(1)'}], {duration: 260});
          }
        }
      };
    }
    // Pocket Watch: the mover's clock gains the "+5 s next turn" pill (as on the table in Standard).
    function clock(instant) {
      if (!sim.events.some(e => e.t === 'clock')) return null;
      const el = document.createElement('div');
      el.className = 'mb-clock';
      el.setAttribute('aria-hidden', 'true');
      el.innerHTML = '<span class="mb-clock__time tabular">0:30</span><span class="mb-clock__bank" hidden>+5 s next turn</span>';
      return {el, async show() { const b = el.querySelector('.mb-clock__bank'); b.hidden = false; if (!instant) await b.animate([{transform: 'scale(.4)', opacity: 0}, {transform: 'none', opacity: 1}], {duration: 360, easing: EASE}).finished.catch(() => {}); }};
    }

    const captions = sim.captions, label = captions.join(' ');
    let run = {dead: true, paused: false, seen: false};
    const api = {captions, errors: sim.errors, replay() {}, toggle() { return false; }, destroy() { run.dead = true; host.innerHTML = ''; removeEventListener('visibilitychange', onVis); }};
    host.innerHTML = '';

    if (opts.reduced) {
      // Reduced motion: still Before (the card's targets and the path) and After boards, captions as a list.
      const before = board(true), after = board(true);
      const b = context(before, {dead: false}, true);
      const pick = sim.events.find(e => e.t === 'pick'), mv = sim.events.find(e => e.t === 'move');
      if (pick) { b.select(pick.sq); b.marks(pick.targets); }
      if (mv && mv.action !== 'cast') b.path(mv.from, mv.to);
      const splitStep = sim.events.findIndex(e => e.action === 'cast');
      const concealStep = sim.events.findIndex(e => e.t === 'snapshot');
      if (concealStep >= 0) b.pov(sim.pov).catch(() => {});
      const afterText = concealStep >= 0 ? CM.t('help.sniper.say.2') :
        splitStep < 0 ? captions.at(-1) : CM.t('help.split.say.2');
      const hs = strip(true), ck = clock(true);
      const a = context(after, {dead: false}, true, {hand: hs, clock: ck && ck.show});
      before.setAttribute('aria-label', CM.t('help.before', {text: captions[0]}));
      after.setAttribute('aria-label', CM.t('help.after', {text: afterText}));
      host.innerHTML = `<div class="ch__stills"><figure><div data-b></div><figcaption>${esc(CM.t('help.stillbefore'))}</figcaption></figure><span class="ch__arrow" aria-hidden="true">\u2192</span>` +
        `<figure><div data-a></div><figcaption>${esc(CM.t('help.stillafter'))}</figcaption></figure></div>` + // i18n-ok: markup
        `<ol class="ch__steps">${captions.map(t => `<li>${esc(t)}</li>`).join('')}</ol>`;
      host.querySelector('[data-b]').append(before);
      host.querySelector('[data-a]').append(after);
      if (hs) host.querySelector('.ch__stills').after(hs.el);
      if (ck) host.querySelector('.ch__stills').after(ck.el);
      const until = Math.max(concealStep, splitStep);
      const shown = until < 0 ? sim.events : sim.events.slice(0, until + 1);
      perform(a, shown.length).then(() => { a.clear(); const last = shown.findLast(e => e.t === 'move'); if (last) a.last(last.from, last.to); }).catch(() => {});
      return api;
    }

    const wrap = document.createElement('div');
    wrap.className = 'mb-wrap';
    wrap.setAttribute('role', 'img');
    wrap.setAttribute('aria-label', label);
    host.append(wrap);
    const say = opts.say || (() => {}), dots = opts.dots || (() => {});
    dots(captions.length, -1);
    function start() {
      run.dead = true;
      run = {dead: false, paused: false, seen: run.seen};
      const me = run;
      (async () => {
        try {
          while (!me.dead) {
            wrap.innerHTML = '';
            const el = board(false); el.setAttribute('aria-hidden', 'true'); wrap.append(el);
            const hs = strip(false), ck = clock(false);
            if (hs) wrap.append(hs.el);
            if (ck) wrap.append(ck.el);
            let n = -1;
            say('\u00a0'); dots(captions.length, -1);
            const ctx = context(el, me, false, {say: t => { n++; say(t); dots(captions.length, n); }, hand: hs, clock: ck && ck.show});
            await ctx.wait(500);
            await perform(ctx);
            await ctx.wait(1200);
            await el.animate([{opacity: 1}, {opacity: 0}], {duration: 360, fill: 'forwards'}).finished.catch(() => {});
          }
        } catch (e) { if (e !== STOP) throw e; }
      })();
    }
    api.replay = () => { start(); };
    api.toggle = () => {
      run.paused = !run.paused;
      wrap.getAnimations({subtree: true}).forEach(a => run.paused ? a.pause() : a.play());
      return run.paused;
    };
    // Hidden tab: pause, and resume on return unless the player paused it.
    let auto = false;
    function onVis() {
      if (run.dead) return;
      if (document.hidden && !run.paused) { auto = true; api.toggle(); }
      else if (!document.hidden && auto) { auto = false; if (run.paused) api.toggle(); }
    }
    addEventListener('visibilitychange', onVis);
    api.destroy = () => { run.dead = true; host.innerHTML = ''; removeEventListener('visibilitychange', onVis); };
    start();
    return api;
  }

  // ---------- the panel ----------
  const PLAY = '<path d="M4 2l10 6-10 6z"/>', PAUSE = '<path d="M4 2h3v12H4zM9 2h3v12H9z"/>';
  const TIPS = {changeling: ['cast'], potion: ['cast', 'counter'], plague: ['cast', 'counter'], dragon: ['cast', 'counter']};
  function panel(id, opts = {}) {
    const d = data[id], rank = cards[id][0], name = CM.cardName(id), rule = CM.cardText(id), reduced = opts.reduced != null ? opts.reduced : !!(CM.motion && CM.motion.reduced());
    const el = document.createElement('div');
    el.className = 'inspect ch';
    const meta = `<span class="inspect__rarity rarity-${CM.rarity(rank)}"><span class="inspect__gem" aria-hidden="true"></span>${esc(CM.rankName(rank))}</span>` +
      (d ? `<span class="ch__kind">${KICON[d.kind]}${esc(CM.t('kind.' + d.kind))}</span>` : '');
    el.innerHTML = `<div class="inspect__card ch__card">${CM.card(id, {variant: 'full'})}</div>` +
      `<div class="inspect__info ch__body">` +
      `<div class="ch__titles"><p class="inspect__name">${esc(name)}</p><p class="ch__meta">${meta}</p></div>` +
      `<p class="inspect__rule">${esc(rule)}</p>` +
      (opts.extra ? `<p class="inspect__extra">${esc(opts.extra)}</p>` : '') +
      (['duel', 'potion'].includes(id) ? `<p class="inspect__extra">${esc(CM.rulePreview(id))}</p>` : '') +
      (TIPS[id] ? `<section class="ch__sec"><h3 class="ch__h">${esc(CM.t('help.tips'))}</h3><ul class="ch__tips">` +
        TIPS[id].map(k => `<li>${esc(CM.t('help.' + id + '.tip.' + k))}</li>`).join('') + '</ul></section>' : '') +
      (d ? `<section class="ch__stage" aria-label="${esc(CM.t('help.stage'))}"><div class="ch__board" data-board></div>` +
        (reduced ? '' : `<p class="ch__say" data-say aria-hidden="true">\u00a0</p><div class="ch__ctrl"><button type="button" class="ch__btn" data-replay aria-label="${esc(CM.t('help.replay'))}">` +
          '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M8 3V0L4 4l4 4V5a4 4 0 1 1-4 4H2a6 6 0 1 0 6-6Z"/></svg></button>' +
          `<span class="ch__dots" data-dots aria-hidden="true"></span><button type="button" class="ch__btn" data-pause aria-label="${esc(CM.t('help.pause'))}"><svg viewBox="0 0 16 16" aria-hidden="true">${PAUSE}</svg></button></div>`) +
        `</section><section class="ch__sec"><h3 class="ch__h">${esc(CM.t('help.whyhead'))}</h3><p class="ch__why">${esc(CM.t(d.why))}</p></section>` +
        `<section class="ch__sec"><h3 class="ch__h">${esc(CM.t('help.finehead'))}</h3><ul class="ch__fine">${fineRows(id).map(([ic, lab, t]) =>
          `<li><svg viewBox="0 0 24 24" aria-hidden="true">${FI[ic]}</svg><span><b>${esc(lab)}:</b> ${esc(t)}</span></li>`).join('')}</ul></section>` : '') +
      '</div>';
    let player = null;
    if (d) {
      const say = el.querySelector('[data-say]'), dots = el.querySelector('[data-dots]'), pause = el.querySelector('[data-pause]');
      player = mount(el.querySelector('[data-board]'), id, {
        reduced,
        say: t => { if (say) say.textContent = t; },
        dots: (n, k) => { if (!dots) return; if (dots.children.length !== n) dots.innerHTML = '<i></i>'.repeat(n); [...dots.children].forEach((x, i) => x.classList.toggle('is-on', i === k)); }
      });
      const setIcon = paused => { if (!pause) return; pause.setAttribute('aria-label', CM.t(paused ? 'help.play' : 'help.pause')); pause.querySelector('svg').innerHTML = paused ? PLAY : PAUSE; };
      el.addEventListener('click', e => {
        if (e.target.closest('[data-replay]')) { player.replay(); setIcon(false); }
        else if (e.target.closest('[data-pause], .mb-wrap')) setIcon(player.toggle());
      });
    }
    return {el, destroy() { if (player) player.destroy(); }};
  }

  const kindOf = id => data[id] ? data[id].kind : null;
  CM.cardHelp = {data, KINDS, icon: k => KICON[k] || '', kindOf, fineRows, simulate, panel, splitIcon, powerIcon, powerName, powerLabel};
  CM.miniBoard = {mount};
})();
