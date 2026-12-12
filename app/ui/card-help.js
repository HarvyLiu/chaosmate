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

  const KINDS = ['Movement', 'Status', 'Board', 'Hand', 'Tempo', 'Worlds'];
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
  const PIECE = {p: 'pawn', n: 'knight', b: 'bishop', r: 'rook', q: 'queen', k: 'king', d: 'dragon', '*': 'piece'};
  const H = (kind, why, fine, demo) => ({kind, why, fine, demo});
  const NO_CAPTURE = t => ['capture', 'No capture', t];
  const WORLD_ROWS = [
    ['world', 'Dormant', 'it starts asleep. While you hold it you roll the Chaos die after each move; its number wakes it for both players.'],
    ['world', 'In force', 'playing it puts its world in force, replacing any world already there.']];

  // ---------- help for the 35 cards in game.js (doc section 4.5) ----------
  const data = {
    // Movement
    boots: H('Movement', 'A pawn blocked head-on is stuck. Stepping sideways frees it, and can open a file for your rook.',
      [NO_CAPTURE('one empty square left or right.'), ['warn', 'En passant', 'none against it: it never passes a square.']],
      {crop: 'c1:g5', board: 'Kg1 Re1 Pe4 pe5 ke8', steps: [
        {say: 'Your e4 pawn is blocked head-on.'}, {play: true}, {pick: 'e4'},
        {say: 'Rain Boots: it may step sideways.'}, {move: 'e4-d4'}, {say: 'Now the rook on e1 sees up the e-file.'}]}),
    tiptoe: H('Movement', 'Rooks never move diagonally. One quiet diagonal step gets a rook out of a corner or off a blocked line.',
      [NO_CAPTURE('one empty diagonal square.')],
      {crop: 'd1:h5', board: 'Kg1 Rh1 Ph2 Pf3 Pg3 ke8', steps: [
        {say: 'Your h1 rook is boxed in by its own king and pawn.'}, {play: true}, {pick: 'h1'},
        {say: 'Tiptoe: it may step one square diagonally.'}, {move: 'h1-g2'}, {say: 'From g2 it can swing along the second rank.'}]}),
    relay: H('Movement', 'A knight can never step to the square in front of it. This nudge reaches it, often to block a check.',
      [NO_CAPTURE('one empty square forward.')],
      {crop: 'a1:h5', board: 'Ka4 Nc3 rh4 ke8', check: true, steps: [
        {say: 'Check from the rook along the fourth rank.'}, {play: true}, {pick: 'c3'},
        {say: 'Moon Courier: the knight may step one square forward.'}, {move: 'c3-c4'}, {say: 'On c4 it blocks the check.'}]}),
    slip: H('Movement', 'A bishop that moves one square sideways changes colour, which no bishop can normally do.',
      [NO_CAPTURE('one empty square left or right.')],
      {crop: 'c1:h6', board: 'Kg1 Bd3 rh6 ke8', steps: [
        {say: 'Your bishop lives on the light squares.'}, {play: true}, {pick: 'd3'},
        {say: 'Silk Slippers: it may sidestep one square.'}, {move: 'd3-e3'}, {say: 'On dark e3 it now eyes the rook on h6.'}]}),
    retreat: H('Movement', 'Pawns can never go back. This one can, to escape an attack, and on your home rank it promotes.',
      [NO_CAPTURE('one empty square straight back.'), ['warn', 'Home rank', 'a pawn stepping back onto your own home rank promotes. Intended chaos.']],
      {crop: 'a1:e4', board: 'Kg1 Pb2 ba3 ke8', steps: [
        {say: 'The bishop on a3 attacks your b2 pawn.'}, {play: true}, {pick: 'b2'},
        {say: 'Cold Feet: a pawn may step back one empty square.'}, {move: 'b2-b1'}, {say: 'Back on your home rank, it promotes to a queen!'}]}),
    leap: H('Movement', 'A pawn jumps two squares from anywhere, even over a piece, to race ahead or to block.',
      [['capture', 'Never captures', 'it lands on an empty square, jumping over anything.'],
        ['warn', 'En passant', 'if the square it passed is empty, it can be taken en passant.'], ['warn', 'Promotion', 'landing on the last rank promotes.']],
      {crop: 'd3:h8', board: 'Kg1 Pf5 pf6 ka8', steps: [
        {say: 'Your f5 pawn is blocked by the pawn on f6.'}, {play: true}, {pick: 'f5'},
        {say: 'Leap Year: it jumps two squares, over anything.'}, {move: 'f5-f7'}, {say: 'It lands on f7, one step from a queen.'}]}),
    feint: H('Movement', 'A knight that jumped in too deep can step straight back to safety.',
      [NO_CAPTURE('one empty square straight back.')],
      {crop: 'c2:g6', board: 'Kg1 Ne5 pd6 ke8', steps: [
        {say: 'The d6 pawn attacks your knight on e5.'}, {play: true}, {pick: 'e5'},
        {say: 'Stage Fright: it may step straight back.'}, {move: 'e5-e4'}, {say: 'Safe on e4.'}]}),
    lance: H('Movement', 'A pawn captures two squares diagonally, surprising pieces that thought they were safe.',
      [['capture', 'Captures only', 'two squares diagonally forward; the square passed must be empty.'], ['check', 'As a law', 'that reach counts as attack: it gives check and kings cannot step into it.']],
      {crop: 'c3:g7', board: 'Kg1 Pd4 nf6 ke8', steps: [
        {say: 'The knight on f6 thinks it is safe from your pawn.'}, {play: true}, {pick: 'd4'},
        {say: 'Long Lunch: a pawn captures two squares diagonally.'}, {move: 'd4-f6'}, {say: 'd4 takes f6 over the empty e5.'}]}),
    vault: H('Movement', 'A rook vaults an adjacent piece of either colour to the empty square behind it.',
      [NO_CAPTURE('only the adjacent piece is jumped, and only to the very next square.')],
      {crop: 'a1:e5', board: 'Kg1 Ra1 Pa2 Pb2 ke8', steps: [
        {say: 'Your own pawn on a2 blocks the a1 rook\u2019s file.'}, {play: true}, {pick: 'a1'},
        {say: 'Castle Stile: a rook may jump an adjacent piece.'}, {move: 'a1-a3'}, {say: 'It vaults the a2 pawn, ready to swing across.'}]}),
    ram: H('Movement', 'Pawns never capture straight ahead. This one does, and breaks a locked pawn chain.',
      [['capture', 'Captures only', 'the enemy piece one square straight ahead.']],
      {crop: 'c2:g6', board: 'Kg1 Pe4 Pd3 pe5 pf6 ke8', steps: [
        {say: 'Two pawns locked head to head.'}, {play: true}, {pick: 'e4'},
        {say: 'Iron Forehead: this pawn may capture straight ahead.'}, {move: 'e4-e5'}, {say: 'e4 takes e5 and the chain breaks.'}]}),
    understudy: H('Movement', 'Swap two neighbours to put a defender in place, or to pull a piece out of a pin, in one move.',
      [NO_CAPTURE('two adjacent pieces of yours trade squares, never your king.'), ['warn', 'Pawns', 'a pawn never lands on the first or last rank this way.']],
      {crop: 'd1:h4', board: 'Kg1 Nf1 Be2 Pf2 Pg2 Ph2 ke8', steps: [
        {say: 'Knight and bishop are neighbours, corner to corner.'}, {play: true}, {pick: 'f1'},
        {say: 'Understudy: two neighbours of yours may trade places.'}, {move: 'f1-e2'}, {say: 'They swap in a single move.'}]}),
    bridge: H('Movement', 'A rook slides through one of your own pieces as if it were not there.',
      [['capture', 'Captures', 'yes: past your piece it stops at the first piece, taking an enemy there.'], ['warn', 'One piece', 'it passes one friendly piece only, never an enemy.']],
      {crop: 'a1:e6', board: 'Kg1 Ra1 Pa2 na6 ke8', steps: [
        {say: 'Your own pawn blocks the a1 rook.'}, {play: true}, {pick: 'a1'},
        {say: 'Rope Bridge: the rook may pass through one friendly piece.'}, {move: 'a1-a6'}, {say: 'It crosses the a2 pawn and takes the knight on a6.'}]}),
    mask: H('Movement', 'A bishop is stuck on one colour for the whole game. This knight jump lands it on the other colour, even over a wall of pawns.',
      [['capture', 'Captures', 'yes, on any square a knight could reach.']],
      {crop: 'a1:e4', board: 'Kg1 Bc1 Pb2 Pc2 Pd2 nd3 ke8', steps: [
        {say: 'Your bishop on c1 is walled in by its own pawns.'}, {play: true}, {pick: 'c1'},
        {say: 'Masquerade: it may jump like a knight.'}, {move: 'c1-d3'}, {say: 'It jumps the wall and takes the knight, on a light square.'}]}),
    echo: H('Movement', 'A knight jumps two squares diagonally and stays on its colour, which no knight move can do.',
      [['capture', 'Captures', 'yes, and it jumps over anything.']],
      {crop: 'b2:g7', board: 'Kg1 Nd4 Pe5 rf6 ke8', steps: [
        {say: 'The rook on f6 is out of your knight\u2019s reach.'}, {play: true}, {pick: 'd4'},
        {say: 'Echoing Hooves: the knight may jump two squares diagonally.'}, {move: 'd4-f6'}, {say: 'Over the e5 pawn, d4 takes the rook.'}]}),
    anchor: H('Movement', 'A bishop drops straight back two squares to defend, which no bishop can normally do.',
      [NO_CAPTURE('two squares straight back to an empty square, over anything between.')],
      {crop: 'c1:g6', board: 'Kg1 Be5 Pe4 Pf2 Pg2 ke8', steps: [
        {say: 'Your bishop on e5 is far from home.'}, {play: true}, {pick: 'e5'},
        {say: 'Silver Anchor: it may drop two squares straight back.'}, {move: 'e5-e3'}, {say: 'Over its own pawn, it lands on e3 to guard f2.'}]}),
    escort: H('Movement', 'A pawn beside its king steps diagonally without capturing, to plug a hole in the king\u2019s cover.',
      [NO_CAPTURE('one empty square diagonally forward.'), ['warn', 'Beside the king', 'the pawn must touch its king, diagonals included.']],
      {crop: 'd1:h5', board: 'Kg2 Pf2 Ph2 ke8', steps: [
        {say: 'Your king on g2 has a hole on g3.'}, {play: true}, {pick: 'f2'},
        {say: 'Royal Escort: a pawn beside its king may step diagonally.'}, {move: 'f2-g3'}, {say: 'f2 steps to g3 and closes the hole.'}]}),
    compass: H('Movement', 'For one move a pawn is a little king: one square any way, moving or capturing.',
      [['capture', 'Captures', 'yes, one square in any direction.'], ['warn', 'Home rank', 'stepping back onto your own home rank promotes, as with Cold Feet.'], ['check', 'As a law', 'every square around the pawn counts as attacked: kings cannot step beside it.']],
      {crop: 'a1:f5', board: 'Kg1 Rb2 Rf2 Pe4 nd3 ke8', steps: [
        {say: 'The knight on d3 forks your two rooks.'}, {play: true}, {pick: 'e4'},
        {say: 'Broken Compass: the pawn moves or captures one square any way.'}, {move: 'e4-d3'}, {say: 'It captures backward on d3.'}]}),
    tunnel: H('Movement', 'A piece on the a- or h-file drops through to the other edge of its rank.',
      [NO_CAPTURE('the far square on its rank must be empty.'), ['warn', 'Any piece', 'except the king; it ignores everything between.']],
      {crop: 'a2:h7', board: 'Kg1 Ra4 Pc4 pe4 ph7 kg8', steps: [
        {say: 'Your rook on a4 is cut off by the pawns.'}, {play: true}, {pick: 'a4'},
        {say: 'Trapdoor: a piece on the edge drops through to the far edge.'}, {move: 'a4-h4'}, {say: 'It appears on h4 and attacks h7.'}]}),
    ferryman: H('Movement', 'A knight crosses to the mirror file of its rank in a single move.',
      [NO_CAPTURE('the mirror square must be empty: b becomes g, c becomes f.')],
      {crop: 'a1:h3', board: 'Ke1 Nb1 Pa2 Pc2 Pd2 Pf2 Pg2 Ph2 ke8', steps: [
        {say: 'Your knight waits on b1.'}, {play: true}, {pick: 'b1'},
        {say: 'Moon Ferry: it may cross to the mirror file.'}, {move: 'b1-g1'}, {say: 'b1 becomes g1: the knight ferries across.'}]}),
    mirror: H('Movement', 'A bishop crosses to the mirror file of its rank, and may capture there.',
      [['capture', 'Captures', 'yes; it ignores every piece between.']],
      {crop: 'a2:h6', board: 'Kg1 Bc4 Pd4 pe5 nf4 ke8', steps: [
        {say: 'A knight sits on f4, across the board.'}, {play: true}, {pick: 'c4'},
        {say: 'Looking Glass: the bishop may cross to the mirror file.'}, {move: 'c4-f4'}, {say: 'c4 mirrors to f4 and takes the knight.'}]}),
    orbit: H('Movement', 'The queen gains the knight\u2019s jump, the one move she lacks, so she can fork from anywhere.',
      [['capture', 'Captures', 'yes, on any square a knight could reach.']],
      {crop: 'a1:e5', board: 'Kg1 Qd1 ka5 re5', steps: [
        {say: 'King and rook seem safe from your queen.'}, {play: true}, {pick: 'd1'},
        {say: 'Orbital Crown: the queen may jump like a knight.'}, {move: 'd1-c3'}, {say: 'From c3 she checks the king and attacks the rook.'}]}),
    holiday: H('Movement', 'Your king escapes by a knight\u2019s jump, out of a net no king could otherwise leave.',
      [['capture', 'Captures', 'yes, but never into check.']],
      {crop: 'a1:h4', board: 'Kg1 Pf2 Pg2 Ph2 ra1 ke8', check: true, steps: [
        {say: 'Back-rank check, and no square to run to.'}, {play: true}, {pick: 'g1'},
        {say: 'Royal Holiday: the king may jump like a knight.'}, {move: 'g1-f3'}, {say: 'Out of the net to f3.'}]}),
    tower: H('Movement', 'A rook gains the knight\u2019s jump for one move, reaching squares no rook ever reaches.',
      [['capture', 'Captures', 'yes, on any square a knight could reach.']],
      {crop: 'a1:f6', board: 'Kg1 Ra1 Pa2 nb6 bf3 ke8', steps: [
        {say: 'Your rook on a1 has nowhere useful to go.'}, {play: true}, {pick: 'a1'},
        {say: 'The Bell Tower: the rook gains a knight\u2019s jump.'}, {move: 'a1-b3'}, {say: 'From b3 it attacks the knight and the bishop.'}]}),
    // Status (cards v2 stage 3): the badges on the mini board come from the engine's s.status
    tin: H('Status', 'Protect the piece your plan needs for two of their turns.',
      [['warn', 'Not on kings', 'any other piece can carry the shield.'],
        ['capture', 'Uncapturable', 'nothing can take it, duels and the Blunderbuss included. It still blocks and gives check.']],
      {crop: 'c1:h8', board: 'Kg1 Nc3 ke8 qd8', steps: [
        {say: 'A black queen eyes the d-file.'}, {play: true}, {pick: 'c3'}, {say: 'Tin Soldier: the knight steps in front of her, shielded.'},
        {move: 'c3-d5'}, {pick: 'd8', plain: true}, {say: 'Her capture squares skip the shielded knight.'}, {reply: 'd8-d6'}]}),
    cloak: H('Status', 'Force your opponent to take the bait, pulling a piece off its post.',
      [['capture', 'Forced', 'on their next turn, if an ordinary move can capture the cloaked piece, they must capture it.'],
        ['check', 'Check first', 'escaping check still comes before the bait.']],
      {crop: 'c1:h8', board: 'Kg1 Re1 Bf5 kg8 re8 pf7 pg7 ph7', steps: [
        {say: 'Your bishop is safe on f5, but the rook on e8 guards the back rank.'}, {play: true}, {pick: 'f5'},
        {say: 'Red Cloak: the bishop dares the rook to take it.'}, {move: 'f5-c8'}, {pick: 'e8', plain: true},
        {say: 'Black must take it: that is the only legal move.'}, {reply: 'e8-c8'}, {say: 'The rook has left the e-file.'}]}),
    duckling: H('Status', 'A lowly pawn grows into a stronger piece after two captures.',
      [['random', 'Grows', 'after its second capture, into a random knight, bishop, rook or queen.'],
        ['capture', 'Counting', 'the capture made with the card counts as the first.'], ['warn', 'Promotion', 'an ordinary promotion first ends the status.']],
      {crop: 'c3:g8', board: 'Kg3 Pe4 kg8 nd5 be6', steps: [
        {say: 'A pawn that captures twice will grow.'}, {play: true}, {pick: 'e4'}, {move: 'e4-d5'},
        {say: 'The first capture: the card\u2019s own move counts.'}, {reply: 'g8-f8'}, {say: 'The second capture needs no card.'},
        {reply: 'd5-e6'}, {say: 'The duckling grows into a random piece.'}]}),
    blunder: H('Status', 'For 5 turns your king shoots two squares along a line, so attackers must keep their distance.',
      [['capture', 'The shot', 'the king shoots a piece two squares away in a straight line, over an empty square, and stays where it is.'],
        ['warn', 'Limits', 'never into check, and never castling with the card.'], ['check', 'Reach', 'the shot counts as attack: it guards squares and can give check.']],
      {crop: 'c1:g6', board: 'Ke1 ne4 kg5', steps: [
        {say: 'Play it with a king step: it now holds a Blunderbuss.'}, {play: true}, {pick: 'e1'}, {move: 'e1-e2'},
        {reply: 'g5-g6'}, {pick: 'e2', plain: true}, {say: 'For 5 turns it shoots two squares in a line and stays put.'}, {reply: 'e2-e4'}]}),
    snare: H('Status', 'A hidden trap your opponent cannot see.',
      [['place', 'After your move', 'make a normal move, then hide the snare on an empty square in your half.'],
        ['capture', 'Springs', 'an enemy piece that is not a king dies on it. A king clears it. Your own pieces are safe.'],
        ['warn', 'Held', 'it does not spring if that would expose their own king.'],
        ['hidden', 'Hidden', 'online only you see it; in Pass & Play it shows only while your hand is up.']],
      {crop: 'a1:g5', board: 'Kg1 Nc3 ke8 nb4', steps: [
        {say: 'Make any normal move, then hide a snare.'}, {play: true}, {pick: 'c3'}, {move: 'c3-e2', place: 'd3'},
        {say: 'Only you see the snare on d3.'}, {reply: 'b4-d3'}, {say: 'Their knight steps on it and is gone.'}]}),
    potion: H('Status', 'Your queen wins pieces by standing beside them. If she gives check, she falls for the king and takes them all to the other side.',
      [['capture', 'One a move', 'one enemy that is not a king or queen, your pick, when she ends beside it. A checking move has no pick.'],
        ['time', 'Five turns', 'the charm lasts five of your turns. The pieces she won stay yours.'],
        ['check', 'Check', 'she and her followers change sides. A move that would expose your king after the switch is illegal.']],
      {crop: 'c1:g8', board: 'Kg1 Qc3 ke8 nd5', steps: [
        {say: 'The black knight on d5 attacks your queen.'}, {play: true}, {pick: 'c3'}, {move: 'c3-c4', place: 'd5'},
        {say: 'Love Potion: the knight falls for her and joins you.'}, {reply: 'e8-f8'}, {say: 'But if she checks the king\u2026'},
        {reply: 'c4-c8'}, {say: '\u2026she and her follower change sides.'}]}),
    plague: H('Status', 'Infect one of your own pieces and march it into their army. A careless step infects yours instead.',
      [['warn', 'Carriers', 'only your own pawn, knight or rook, and it is the piece that moves. Kings, bishops and queens are immune.'],
        ['random', 'Spreads', 'to neighbours of either side, every ply. A neighbour carries it on.'], ['time', 'Fatal', 'the sick die 3 turns after catching it, in the middle of the move.'],
        ['warn', 'Legality', 'a move whose plague deaths would expose your king is illegal.']],
      {crop: 'e3:h8', board: 'Kh3 Ne3 kh7 pe6 pg6', steps: [
        {say: 'Your knight can carry the plague into their pawns.'}, {play: true}, {pick: 'e3'}, {move: 'e3-f5'},
        {say: 'It lands beside two pawns, and they catch it.'}, {reply: 'h7-h8'}, {reply: 'h3-h4'}, {reply: 'h8-h7'}, {reply: 'h4-h3'},
        {say: 'The badges count down\u2026'}, {reply: 'h7-h8'}, {reply: 'h3-h4'}, {say: '\u2026and all three carriers fall.'}]}),
    // Board
    drummer: H('Board', 'A free pawn on your second rank, to plug a hole or to block a check.',
      [['place', 'You pick', 'an empty square on your second rank, after the move.'], ['check', 'In check', 'only squares that block the check are offered.'],
        ['warn', 'The pawn', 'belongs to the army that moved, and may give check.']],
      {crop: 'a1:h5', board: 'Kg1 Pa2 Pg2 Ph2 bc5 ke8', check: true, steps: [
        {say: 'Check from the bishop on c5.'}, {play: true},
        {say: 'Drummer Boy: make a move, then place a pawn on your second rank.'}, {move: 'a2-a3', place: 'f2'},
        {say: 'The new pawn on f2 blocks the check.'}]}),
    phoenix: H('Board', 'A knight that captures leaves a pawn of its army behind on the square it started from.',
      [['capture', 'Only on a win', 'the knight must win its capture; a won duel counts.'], ['warn', 'Not the back ranks', 'no pawn when the knight started on rank 1 or 8.']],
      {crop: 'b2:f6', board: 'Kg1 Nd3 pe5 ke8', steps: [
        {say: 'Your knight on d3 eyes the pawn on e5.'}, {play: true}, {pick: 'd3'},
        {say: 'Ashen Foal: a knight that captures leaves a pawn behind.'}, {move: 'd3-e5'}, {say: 'It takes e5, and a pawn rises on d3.'}]}),
    changeling: H('Board', 'One of your pieces and one of theirs trade places at random: a good piece can turn up in their camp, or a bad one in yours.',
      [['capture', 'Kings', 'never swap; a pawn never lands on an end rank.'], ['check', 'Safe', 'only swaps that keep your king safe; a swap can give check or mate.'],
        ['random', 'Random', 'the pair is picked at random from the swaps that are left.']],
      {crop: 'c1:g6', board: 'Kg1 Nc3 rf6 ke8', steps: [
        {say: 'Your knight on c3 and their rook on f6.'}, {play: true}, {pick: 'c3'},
        {say: 'Changeling: make a normal move\u2026'}, {move: 'c3-e4'}, {say: '\u2026then one piece of yours and one of theirs swap.'}]}),
    dragon: H('Board', 'Fuse your knights into a Dragon that burns pawns from afar, but their pawns learn to run backwards.',
      [['warn', 'The cost', 'needs exactly two knights and a bishop. The other knight and a bishop (your pick, if you have two) leave.'],
        ['capture', 'Burns', 'a Dragon aimed at an enemy pawn a knight\u2019s jump away always burns it and stays put. It never moves onto a pawn.'],
        ['capture', 'Hard to kill', 'only a knight or another Dragon can capture it, until two fireballs have hit it.'],
        ['warn', 'Fireballs', 'their rooks can throw one at it along a rank or file, through any pieces. The rook stays; two marks and anything can capture it.'],
        ['warn', 'The curse', 'while it lives, their pawns have Cold Feet, home-rank promotion included.']],
      {crop: 'c1:h6', board: 'Kg1 Nf3 Ne2 Bc1 pe6 pf4 rh4 bf6 ke8', steps: [
        {say: 'Two knights and a bishop can become a Dragon.'}, {play: true}, {pick: 'f3'},
        {say: 'Here Be Dragons: a knight move, and the knight becomes a Dragon.'}, {move: 'f3-d4'},
        {say: 'The other knight and the bishop are gone.'},
        {say: 'Their rook throws a fireball through the pawn: one scorch mark.'}, {reply: 'h4-d4'},
        {say: 'Now the Dragon burns a pawn a knight\u2019s jump away, and stays.'}, {pick: 'd4', plain: true}, {reply: 'd4-e6'},
        {say: 'A second fireball: with two marks, any piece can take it.'}, {reply: 'h4-d4'},
        {reply: 'g1-g2'}, {say: 'The bishop takes the scorched Dragon.'}, {reply: 'f6-d4'}]}),
    // Hand
    post: H('Hand', 'A normal move plus a card. Nothing to set up and nothing to lose: pure value, best when your hand runs low.',
      [['capture', 'The move', 'any normal move, captures included.'], ['warn', 'Empty deck', 'you draw nothing.'],
        ['hidden', 'Online', 'your opponent sees that you drew, not which card.']],
      {crop: 'c1:g4', board: 'Ke1 Pd2 Pe2 Pf2 Ng1 ke8', hand: {mine: ['tiptoe', 'leap'], deck: ['mask']}, steps: [
        {play: true}, {pick: 'e2'}, {say: 'Second Post: make any normal move\u2026'}, {move: 'e2-e4'}, {say: '\u2026then draw a card.'}]}),
    found: H('Hand', 'Get back a card you already used: it goes into your deck to be drawn again.',
      [['random', 'Random', 'one of your used cards (not this one) is shuffled into your deck.'], ['warn', 'Needs', 'at least one other used card, or it can\u2019t be played.']],
      {crop: 'c1:g4', board: 'Ke1 Pd2 Pe2 Pf2 ke8', hand: {deck: ['leap', 'echo'], used: ['tower']}, steps: [
        {play: true}, {pick: 'd2'}, {say: 'Lost and Found: make any normal move\u2026'}, {move: 'd2-d4'},
        {say: '\u2026then a used card goes back into your deck.'}]}),
    pickpocket: H('Hand', 'Your opponent loses a random card from their hand, whatever they were saving.',
      [['random', 'Random', 'your opponent discards a random card.'], ['hidden', 'Face up', 'it goes to their used pile, for both players to see.'],
        ['warn', 'Empty hand', 'nothing happens.']],
      {crop: 'c1:g4', board: 'Ke1 Ng1 Pe2 ke8', hand: {theirs: ['tower', 'echo', 'leap']}, steps: [
        {play: true}, {pick: 'g1'}, {say: 'Pickpocket: make any normal move\u2026'}, {move: 'g1-f3'},
        {say: '\u2026and your opponent discards a random card, face up.'}]}),
    // Tempo
    watch: H('Tempo', 'Buy time while still making a move: useful when the clock is short.',
      [['time', 'Standard', '+5 s on your next turn only.'], ['time', 'Classic', '+5 s on your clock at once.']],
      {crop: 'c1:g4', board: 'Ke1 Pd2 Pe2 Ng1 ke8', steps: [
        {play: true}, {pick: 'e2'}, {say: 'Pocket Watch: make any normal move\u2026'}, {move: 'e2-e4'},
        {clock: true}, {say: '\u2026and bank five seconds for your next turn.'}]}),
    borrow: H('Tempo', 'For two plies each player moves the other\u2019s army, so your opponent must spend a move on yours.',
      [['warn', 'Waits', 'while a loan runs, and if you also made the previous move.'], ['check', 'Check', 'each army must still keep its own king safe.']],
      {crop: 'a3:h7', board: 'Kg1 Pe4 Nc3 pd7 pa7 ke8', steps: [
        {play: true}, {say: 'Borrowed Banners: move, then each side moves the other\u2019s army.'}, {move: 'e4-e5'},
        {say: 'White now moves a black pawn\u2026'}, {reply: 'a7-a6'}, {say: '\u2026and Black moves a white knight.'}, {reply: 'c3-a4'},
        {say: 'Then each player has their own army back.'}]}),
    swap: H('Tempo', 'From now on you play the other army: swap sides when theirs is doing better.',
      [['warn', 'Ends a loan', 'any running Borrowed Banners loan stops.'], ['warn', 'Waits', 'if you also made the previous move.'],
        ['check', 'Checkmate', 'still wins, for whoever delivers it.']],
      {crop: 'a1:h8', board: 'Kg1 Pe2 Pd2 Qd1 ke8 pd7 pe7 qd8 ra8 rh8', steps: [
        {play: true}, {say: 'Treaty of Two Crowns: make a move\u2026'}, {move: 'e2-e4'},
        {say: '\u2026then the armies change hands until another Treaty.'}, {pov: 'Black'}, {say: 'You play Black\u2019s army now.'}, {reply: 'd7-d5'}]}),
    // Worlds
    duel: H('Worlds', 'Captures are no longer certain: the two pieces fight it out.',
      [['capture', 'Kings', 'never fight.'], ['check', 'Safe', 'no fight if losing it would expose your king.'],
        ['warn', 'How it fights', 'in Pass & Play a live fight; online, up to five rounds of secret picks, health decides.']],
      {crop: 'b2:f7', board: 'Kg1 Nd4 be6 ke8', mode: 'duel', steps: [
        {say: 'Trial by Combat is in force.'}, {pick: 'd4'}, {say: 'Your knight goes to take the bishop\u2026'},
        {reply: 'd4-e6', duel: true, banner: 'Trial by Combat'}, {say: '\u2026and wins the fight. Had it lost, the knight would be gone.'}]}),
    race: H('Worlds', 'A new way to win: walk your king to the far back rank.',
      [['check', 'Checkmate', 'still wins.'], ['warn', 'Legally', 'the king must arrive by a legal move, not into check.']],
      {crop: 'a4:e8', board: 'Kd7 pa5 kh6', mode: 'race', steps: [
        {say: 'Crown Run is in force: reach the far rank with your king.'}, {pick: 'd7'},
        {reply: 'd7-d8'}, {say: 'The king arrives on rank 8\u2026'}, {result: true}]}),
    hill: H('Worlds', 'A new way to win: hold the centre with your king.',
      [['warn', 'The throne', 'd4, e4, d5 or e5, at the start of your turn, not in check.'], ['check', 'Checkmate', 'still wins.']],
      {crop: 'b2:h8', board: 'Kf3 kh8', mode: 'hill', steps: [
        {say: 'Claim the Throne is in force.'}, {say: 'Your king steps onto e4, a centre square.'}, {reply: 'f3-e4'},
        {say: 'Black can\u2019t drive it off in one move\u2026'}, {reply: 'h8-h7'}, {result: true}]}),
    chaos: H('Worlds', 'Every move card played becomes a law for both sides, for as long as Pandemonium is in force.',
      [['law', 'Laws', 'each move card played by either side becomes a law for both.'], ['warn', 'Never laws', 'effect cards, control cards and worlds.'],
        ['law', 'Where', 'laws in force are listed beside the board.']],
      {crop: 'a1:h8', board: 'Kg1 Bc1 Pb2 Pc2 Pd2 ke8 bc8 pb7 pc7 pd7', mode: 'chaos', steps: [
        {say: 'Pandemonium is in force.'}, {say: 'White plays Masquerade: the bishop jumps like a knight.'}, {move: 'c1-d3', card: 'mask'},
        {say: 'Masquerade is now a law: Black\u2019s bishop jumps too.'}, {reply: 'c8-d6'}]})
  };

  // Rows every card shares, computed from game.js so they can never disagree with the rules.
  function fineRows(id) {
    const d = data[id], rows = d.fine.slice(), slot = typeof SLOT !== 'undefined' ? SLOT[id] : null;
    if (d.kind === 'Worlds') return WORLD_ROWS.concat(rows, [['law', 'Pandemonium', 'never a law.']]);
    if (id !== 'drummer') rows.push(['check', 'Works in check', 'only with a move that gets you out of it.']);
    if (LAWFUL.has(id)) rows.push(['law', 'Pandemonium', `becomes a law: every ${slot === '*' ? 'piece but the king' : PIECE[slot]}, on both sides, gains it.`]);
    else rows.push(['law', 'Pandemonium', 'never a law (it is not a move rule).']);
    if (slot) rows.push(['slot', 'Unhinged', slot === '*' ? 'holds the any-piece slot.' : `holds the ${PIECE[slot]} slot.`]);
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
  function simulate(id) {
    const demo = data[id] && data[id].demo, errors = [], events = [], captions = [];
    if (!demo) return {events, errors: ['no demo'], captions, start: null, final: null};
    const err = m => errors.push(`${id}: ${m}`);
    const crop = cropOf(demo);
    const s = {b: Array(64).fill(''), turn: demo.turn || 'White', rights: '', ep: -1, mode: demo.mode || null, woken: []};
    if (demo.mode === 'chaos') s.laws = [];
    for (const tok of demo.board.split(/\s+/)) {
      const i = sqOf(tok.slice(1));
      if (!/^[pnbrqkdPNBRQKD]$/.test(tok[0]) || i < 0) err(`bad board token ${tok}`); else s.b[i] = tok[0];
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
      if (st.say != null) { captions.push(st.say); events.push({t: 'say', text: st.say}); if (st.say.length > 90) err(`caption over 90 characters: ${st.say}`); }
      else if (st.play) events.push({t: 'play', card: id});
      else if (st.pick) {
        const i = sqOf(st.pick);
        if (i < 0 || !state.b[i]) { err(`pick ${st.pick} has no piece`); continue; }
        events.push({t: 'pick', sq: st.pick, targets: legal(state, i, st.plain ? undefined : st.card || (data[id].kind === 'Worlds' ? undefined : id)).map(nameOf)});
      } else if (st.move || st.reply) {
        const [a, b] = (st.move || st.reply).split('-'), i = sqOf(a), j = sqOf(b);
        const card = st.reply ? undefined : st.card || id;
        if (i < 0 || j < 0) { err(`bad move ${st.move || st.reply}`); continue; }
        if (!inCrop(crop, i) || !inCrop(crop, j)) err(`move ${a}-${b} leaves the crop`);
        if (!legal(state, i, card).includes(j)) { err(`${a}-${b} is not legal${card ? ' with ' + card : ''}`); continue; }
        if (st.duel && !duelOpens(state, i, j, card)) err(`${a}-${b} opens no duel`);
        // A pick after the move (Drummer Boy square, Snare square, Love Potion conversion): st.place must be one of picks().
        let place = null, placementsList = [];
        const offered = picks(state, i, j, undefined, card).map(nameOf);
        if (offered.length) {
          placementsList = offered;
          place = sqOf(st.place || '');
          if (!offered.includes(st.place)) err(`pick ${st.place} is not offered (${offered.join(',')})`);
        } else if (st.place) err(`pick ${st.place} but the move offers none`);
        const swap = !!state.b[j] && side(state.b[j]) === side(state.b[i]);
        const n = resolveMove(state, i, j, undefined, card, undefined, place >= 0 ? place : undefined);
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
        events.push({t: 'move', from: a, to: b, card: card || null, swap, banner: st.banner || null, place: place >= 0 ? nameOf(place) : null,
          placements: placementsList, before: state.b.slice(), mid, after: n.b.slice(), effects: results,
          stay: !swap && i !== j && n.b[i] === state.b[i], status: (n.status || []).map(x => ({...x}))});
        state = n;
      } else if (st.banner) events.push({t: 'banner', text: st.banner});
      else if (st.clock) events.push({t: 'clock'});
      else if (st.pov) { pov = st.pov; events.push({t: 'pov', side: st.pov}); }
      else if (st.result) {
        const text = ending(state, []);
        if (!text) err('result step but the game goes on');
        events.push({t: 'result', text});
      } else err(`unknown step ${JSON.stringify(st)}`);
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
  const ico = k => `<svg class="mbs-ico" viewBox="0 0 10 10" aria-hidden="true">${ICO[k]}</svg>`;
  // engine status kind -> badge name; the number shown is turns left (plies / 2, rounded up), captures for the cygnet, none otherwise.
  const BADGE = {shield: 'shield', taunt: 'cloak', cygnet: 'duckling', gun: 'blunder', charm: 'charm', follower: 'follower', sick: 'plague', trap: 'snare', scorch: 'scorch'};
  const hot = x => x.kind === 'scorch' && x.n >= 2;
  const countOf = x => x.kind === 'scorch' ? String(x.n || 1) : x.kind === 'cygnet' ? `${x.n || 0}/2` : x.kind === 'follower' || x.plies == null ? '' : String(Math.ceil(x.plies / 2));
  // The two badge layers' HTML for a status list; cell(at) gives the inline position of a square (empty when it is out of view).
  function badgeHtml(list, cell) {
    let rings = '', chips = '';
    const at = new Map();
    for (const x of list) if (BADGE[x.kind] && cell(x.at)) (at.get(x.at) || at.set(x.at, []).get(x.at)).push(x);
    for (const [sq, xs] of at) {
      const pos = cell(sq), traps = xs.filter(x => x.kind === 'trap'), own = xs.filter(x => x.kind !== 'trap');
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
    if (sim.errors.length && root.console) console.error('Card help demo', sim.errors);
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
      let shown = [];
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
          h += `<span class="${(x + y) % 2 ? '' : 'is-light'}" data-sq="${nameOf(8 * y + x)}">${lab}</span>`;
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
        const h = badgeHtml(list, i => inside(nameOf(i)) ? `left:${col(i) * 100 / cols}%;top:${row(i) * 100 / rows}%` : '');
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
        path(a, b) { const A = sqOf(a), B = sqOf(b); path.innerHTML = `<line x1="${col(A) + .5}" y1="${row(A) + .5}" x2="${col(B) + .5}" y2="${row(B) + .5}"/>`; },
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
        else if (ev.t === 'play') await ctx.play(ev.card);
        else if (ev.t === 'pick') { ctx.clear(); ctx.select(ev.sq); ctx.marks(ev.targets); await ctx.wait(900); }
        else if (ev.t === 'move') {
          ctx.clear(); ctx.select(ev.from); ctx.path(ev.from, ev.to); await ctx.wait(450); ctx.clear();
          ctx.badges(cur.filter(x => x.kind === 'trap' || (x.kind === 'scorch' && (ev.stay || (x.at !== sqOf(ev.from) && x.at !== sqOf(ev.to))))));
          if (ev.banner) await ctx.banner(ev.banner);
          await ctx.move(ev); ctx.last(ev.from, ev.to);
          if (ev.place) { ctx.marks(ev.placements); await ctx.wait(650); ctx.clear(); ctx.last(ev.from, ev.to); if (ev.after[sqOf(ev.place)]) await ctx.pop(ev.place, ev.after[sqOf(ev.place)]); }
          for (const r of ev.effects) {
            if (r.kind === 'trade') await ctx.trade(r);
            else if (r.kind === 'grow') await ctx.pop(nameOf(r.at), r.piece);
            else if (ctx.hand) await ctx.hand.effect(r);
          }
          cur = ev.status; ctx.badges(cur);
          await ctx.wait(350);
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
      el.innerHTML = (h.deck ? group('deck', 'Deck', back()) : '') + (h.mine ? group('mine', 'Hand', h.mine.map(face).join('')) : '') +
        (h.used ? group('used', 'Used', h.used.map(face).join('')) : '') +
        (h.theirs ? group('theirs', 'Their hand', h.theirs.map(back).join('')) + group('gone', 'Their used', '') : '');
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
      if (mv) b.path(mv.from, mv.to);
      const hs = strip(true), ck = clock(true);
      const a = context(after, {dead: false}, true, {hand: hs, clock: ck && ck.show});
      before.setAttribute('aria-label', 'Before: ' + captions[0]);
      after.setAttribute('aria-label', 'After: ' + captions[captions.length - 1]);
      host.innerHTML = '<div class="ch__stills"><figure><div data-b></div><figcaption>Before</figcaption></figure><span class="ch__arrow" aria-hidden="true">\u2192</span>' +
        '<figure><div data-a></div><figcaption>After</figcaption></figure></div>' +
        `<ol class="ch__steps">${captions.map(t => `<li>${esc(t)}</li>`).join('')}</ol>`;
      host.querySelector('[data-b]').append(before);
      host.querySelector('[data-a]').append(after);
      if (hs) host.querySelector('.ch__stills').after(hs.el);
      if (ck) host.querySelector('.ch__stills').after(ck.el);
      perform(a).then(() => { a.clear(); const last = [...sim.events].reverse().find(e => e.t === 'move'); if (last) a.last(last.from, last.to); }).catch(() => {});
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
  function panel(id, opts = {}) {
    const d = data[id], rank = cards[id][0], name = CM.cardName(id), rule = CM.cardText(id), reduced = opts.reduced != null ? opts.reduced : !!(CM.motion && CM.motion.reduced());
    const el = document.createElement('div');
    el.className = 'inspect ch';
    const meta = `<span class="inspect__rarity rarity-${CM.rarity(rank)}"><span class="inspect__gem" aria-hidden="true"></span>${esc(CM.rankName(rank))}</span>` +
      (d ? `<span class="ch__kind">${KICON[d.kind]}${esc(d.kind)}</span>` : '');
    el.innerHTML = `<div class="inspect__card ch__card">${CM.card(id, {variant: 'full'})}</div>` +
      `<div class="inspect__info ch__body">` +
      `<div class="ch__head"><span class="ch__thumb">${CM.card(id, {variant: 'mini'})}</span><div class="ch__titles"><p class="inspect__name">${esc(name)}</p><p class="ch__meta">${meta}</p></div></div>` +
      `<p class="inspect__rule">${esc(rule)}</p>` +
      (opts.extra ? `<p class="inspect__extra">${esc(opts.extra)}</p>` : '') +
      (d ? `<section class="ch__stage" aria-label="How it plays"><div class="ch__board" data-board></div>` +
        (reduced ? '' : `<p class="ch__say" data-say aria-hidden="true">\u00a0</p><div class="ch__ctrl"><button type="button" class="ch__btn" data-replay aria-label="Replay">` +
          '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M8 3V0L4 4l4 4V5a4 4 0 1 1-4 4H2a6 6 0 1 0 6-6Z"/></svg></button>' +
          `<span class="ch__dots" data-dots aria-hidden="true"></span><button type="button" class="ch__btn" data-pause aria-label="Pause"><svg viewBox="0 0 16 16" aria-hidden="true">${PAUSE}</svg></button></div>`) +
        `</section><section class="ch__sec"><h3 class="ch__h">Why it matters</h3><p class="ch__why">${esc(d.why)}</p></section>` +
        `<section class="ch__sec"><h3 class="ch__h">Fine print</h3><ul class="ch__fine">${fineRows(id).map(([ic, lab, t]) =>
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
      const setIcon = paused => { if (!pause) return; pause.setAttribute('aria-label', paused ? 'Play' : 'Pause'); pause.querySelector('svg').innerHTML = paused ? PLAY : PAUSE; };
      el.addEventListener('click', e => {
        if (e.target.closest('[data-replay]')) { player.replay(); setIcon(false); }
        else if (e.target.closest('[data-pause], .mb-wrap')) setIcon(player.toggle());
      });
    }
    return {el, destroy() { if (player) player.destroy(); }};
  }

  const kindOf = id => data[id] ? data[id].kind : null;
  CM.cardHelp = {data, KINDS, icon: k => KICON[k] || '', kindOf, fineRows, simulate, panel};
  CM.miniBoard = {mount};
})();
