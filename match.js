// Match resources belong to the original seats. Only board orientation and
// move legality follow the army; the engine owns all changes of command.
const matchSeats = ['White', 'Black'];
const pieceNames = {p:'pawn', n:'knight', b:'bishop', r:'rook', q:'queen', k:'king'};
const materialValue = {p:1, n:3, b:3, r:5, q:9, k:0};
let captureScore;
const beginDeal = begin;
begin = function () {
  captureScore = {White:0, Black:0};
  fight = null;
  beginDeal();
};

const activeSeat = () => controller(s, s.turn);
const armedCard = () => hands[activeSeat()][held];
const playableCard = k => cards[k][0] !== 5 || (s.awake && !s.mode);
const armyOf = seat => matchSeats.find(army => controller(s, army) === seat);

function tick() {
  if (!s || !last || result) return;
  const seat = activeSeat(), now = performance.now();
  clocks[seat] = Math.max(0, clocks[seat] - (now - last));
  last = now;
  if (!clocks[seat]) {
    result = `${enemy(seat)} seat wins · time`;
    last = 0;
    if (panel.open) panel.close();
    board();
  } else {
    const display = $('clock-' + seat), value = clock(clocks[seat]);
    if (display && display.textContent !== value) display.textContent = value;
  }
}

function scoreStrip() {
  return `<div class="match-clocks" id="clocks">${matchSeats.map(seat => {
    const active = !result && activeSeat() === seat;
    return `<section class="seat-clock ${active?'running':''}" aria-label="${seat} seat">
      <small>${seat} seat${active?' · to move':''}</small><strong id="clock-${seat}">${clock(clocks[seat])}</strong>
      <span>${armyOf(seat)} army · ${captureScore[seat]} capture pts</span></section>`;
  }).join('')}</div>`;
}

function matchSquares() {
  const moves = !result && selected >= 0 ? legal(s, selected, armedCard()) : [];
  return Array.from({length:64}, (_, n) => {
    const i = s.turn === 'White' ? n : 63-n, p = s.b[i], army = side(p);
    const target = moves.includes(i), label = `${square(i)} ${p ? army+' '+pieceNames[p.toLowerCase()] : 'empty'}`;
    return `<button class="sq ${(i%8+(i>>3))%2?'dark':''} ${selected===i?'sel':''} ${target?'target':''}" aria-label="${label}${target?', legal destination':''}" aria-pressed="${selected===i}" ${result?'disabled':''} onclick="pick(${i})"><em>${square(i)}</em>${p?`<span class="man ${army.toLowerCase()}">${glyph[p.toLowerCase()]}︎</span>`:''}</button>`;
  }).join('');
}

function board() {
  const seat = activeSeat(), hand = hands[seat];
  app.innerHTML = `<section class="game match"><small>Pass & play / ${format} · ${formats[format][0]/60}+${formats[format][1]}</small>
    <h1>${result || s.turn+' army to move'}</h1>${scoreStrip()}
    <div class="match-layout"><div><div class="board" aria-label="Chessboard, ${s.turn} perspective">${matchSquares()}</div>
    <p class="match-objective"><b>${s.mode?cards[s.mode][1]:'Classic board'}</b> · ${s.mode?cards[s.mode][2]:'Checkmate the opposing king.'}</p></div>
    <aside><small>${seat} seat / ${s.turn} army</small><h2>${result?'Final position':'Your hand'}</h2>
    <p role="status">${note || 'Move a piece to draw your first card.'}</p>
    ${result?'':`<div class="match-hand">${hand.map((k,i)=>`<button class="match-card" aria-pressed="${i===held}" ${playableCard(k)?'':'disabled'} onclick="arm(${i})">${cardFace(k)}</button>`).join('')}</div>
    <p>${hand.length?'Select a card before moving.':'No cards in hand.'} ${decks[seat].length} left in deck.${hand.some(k=>!playableCard(k))?' Chaos cards are locked.':''}</p>`}
    ${btn(result?'Return to clubhouse':'Resign',result?'home()':'resign()')}</aside></div></section>`;
}

function pick(i) {
  tick();
  if (result || !last) return;
  if (selected >= 0 && legal(s,selected,armedCard()).includes(i)) {
    if (s.b[selected].toLowerCase()==='p' && (i<8 || i>55)) {
      modal('Promote pawn',['q','r','b','n'].map(p=>btn(pieceNames[p],`finish(${i},'${p}')`)).join(' '));
    } else finish(i);
  } else {
    selected = side(s.b[i])===s.turn ? i : -1;
    board();
    app.querySelector(`[onclick="pick(${i})"]`)?.focus({preventScroll:true});
  }
}

function armyMaterial(position, army) {
  return position.b.reduce((sum,p)=>sum+(side(p)===army?materialValue[p.toLowerCase()]:0),0);
}

function finish(j,p,outcome) {
  tick();
  if (result) return;
  if (panel.open) panel.close();
  const army = s.turn, seat = activeSeat(), card = armedCard();
  if (!outcome && contested({...s,mode:s.mode||(card==='duel'?'duel':null)},selected,j)) {
    last = 0;
    fight = {j,p,h:[hp(s.b[selected]),hp(s.b[j]||'p')],choices:[]};
    duelScreen();
    return;
  }
  // Compare only the opponent of the successful combatant, before any
  // ownership change. Relocations, friendly sacrifices and gains score zero.
  const lostArmy = outcome==='defended'?army:enemy(army);
  const scorer = controller(s,enemy(lostArmy)), before = armyMaterial(s,lostArmy);
  const move = `${army} army: ${square(selected)} → ${square(j)}`;
  s = resolveMove(s,selected,j,p,card,outcome);
  captureScore[scorer] += Math.max(0,before-armyMaterial(s,lostArmy));
  if (card) hands[seat].splice(held,1);
  clocks[seat] += (formats[format][1]+(card==='watch'?5:0))*1000;
  const awake = s.awake;
  draw(s,decks[seat],hands[seat]);
  const verdict = ending(s,hands[activeSeat()].filter(playableCard));
   result = verdict.replace(/^(White|Black) wins/,(_,winner)=>`${winner===army?seat:enemy(seat)} seat wins (${winner} army)`);
  selected = held = -1;
  last = 0;
  note = [move,card && cards[card][1],outcome,!awake && s.awake && 'Both hands awaken!'].filter(Boolean).join(' · ');
  if (result) board();
  else matchCurtain('Private handoff',`Pass to ${activeSeat()} seat.`,`You command the ${s.turn} army. Reveal your board to start your clock.`,btn('Reveal my board →','reveal()','primary'));
}

function matchCurtain(kicker,title,text,actions) {
  app.innerHTML = `<section class="curtain match-curtain"><small>${kicker} / clocks paused</small><h1>${title}</h1><p>${text}</p>${actions}</section>`;
  app.querySelector('button').focus({preventScroll:true});
}

function duelScreen() {
  const army = fight.choices.length ? enemy(s.turn) : s.turn;
  matchCurtain('Trial by Combat',`${controller(s,army)} seat, choose.`,
    `You ${army===s.turn?'attack':'defend'} for the ${army} army. Stamina: attacker ${fight.h[0]} / defender ${fight.h[1]}. Guard beats Strike; Feint beats Guard; Strike beats Feint. Ties drain both. The defender holds a double knockout.`,
    ['Strike','Guard','Feint'].map((v,i)=>btn(v,`duelPick(${i})`)).join(' '));
}

function duelPick(n) {
  fight.choices.push(n);
  if (fight.choices.length===1) {
    matchCurtain('Choice sealed',`Pass to ${controller(s,enemy(s.turn))} seat.`, 'Choose your response in private.',btn('Choose a response','duelScreen()'));
    return;
  }
  const [a,b] = fight.choices;
  if (a===b || b===(a+1)%3) fight.h[0]--;
  if (a===b || a===(b+1)%3) fight.h[1]--;
  fight.choices = [];
  if (Math.min(...fight.h)<=0) {
    finish(fight.j,fight.p,fight.h[0]<=0?'defended':'capture won');
    fight = null;
  } else matchCurtain('Next duel round',`Pass to ${activeSeat()} seat.`, 'Both choices are sealed. Choose again in private.',btn('Continue duel','duelScreen()'));
}

function resign() {
  modal('Resign this game?',`<p>${enemy(activeSeat())} seat will win.</p>${btn('Keep playing','panel.close()')} ${btn('Resign','giveUp()')}`);
}
function giveUp() {
  tick();
  if (result) return;
  result = enemy(activeSeat())+' seat wins · resignation';
  last = 0;
  panel.close();
  board();
}
