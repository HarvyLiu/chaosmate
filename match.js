// Match resources belong to the original seats. Only board orientation and
// move legality follow the army; the engine owns all changes of command.
const matchSeats = ['White', 'Black'];
const pieceNames = {p:'pawn', n:'knight', b:'bishop', r:'rook', q:'queen', k:'king'};
const materialValue = {p:1, n:3, b:3, r:5, q:9, k:0};
let captureScore, fresh, recent;
const beginDeal = begin;
begin = function () {
  captureScore = {White:0, Black:0};
  fresh = {White:false, Black:false}; recent=null;handPage=0;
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

function seatRail(seat) {
    const active = !result && activeSeat() === seat;
  return `<section class="seat-clock ${active?'running':''}" aria-label="${seat} seat">
      <i aria-hidden="true">${chessman(armyOf(seat)==='White'?'K':'k')}</i><div><b>${seat}</b><small>${armyOf(seat)!==seat?'Commands '+armyOf(seat):active?'Your move':'Waiting'}</small></div><span title="Captured material">${captureScore[seat]} pts</span><strong id="clock-${seat}">${clock(clocks[seat])}</strong></section>`;
}

function matchSquares() {
  const moves = !result && selected >= 0 ? legal(s, selected, armedCard()) : [];
  const ordinary=held>=0&&selected>=0?legal(s,selected):moves;
  return Array.from({length:64}, (_, n) => {
    const i = s.turn === 'White' ? n : 63-n, p = s.b[i], army = side(p);
    const target = moves.includes(i), label = `${square(i)} ${p ? army+' '+pieceNames[p.toLowerCase()] : 'empty'}`;
    const movable=!result && army===s.turn && legal(s,i,armedCard()).length>0;
    return `<button class="sq ${(i%8+(i>>3))%2?'dark':''} ${movable?'movable':''} ${selected===i?'sel':''} ${target?'target':''} ${target&&!ordinary.includes(i)?'enchanted':''} ${recent?.j===i?'landed':''}" aria-label="${label}${target?', legal destination':''}" aria-pressed="${selected===i}" ${result?'disabled':''} onclick="pick(${i})"><em>${n%8===0?square(i)[1]:''}</em>${n>=56?`<sub>${square(i)[0]}</sub>`:''}${p?chessman(p):''}${recent?.j===i&&recent.gain?`<mark>+${recent.gain}</mark>`:''}</button>`;
  }).join('');
}

function board(revealing=false) {
  const seat = activeSeat(), hand = hands[seat];
  const inspection=hand[held]||(revealing&&fresh[seat]?hand.at(-1):null);
  app.innerHTML = `<section class="game match table-room"><div class="arena"><div class="board-stack">${seatRail(enemy(seat))}<div class="board" aria-label="Chessboard, ${s.turn} perspective">${matchSquares()}</div>${seatRail(seat)}</div><aside class="rack"><small>${format} · ${formats[format][0]/60}+${formats[format][1]}</small><h1>${result||(s.mode?cards[s.mode][1]:'Checkmate')}</h1><p class="objective">${s.mode?cards[s.mode][2]:'Protect your king. Trap theirs.'}</p>
    <p class="rule-read" role="status">${inspection?`<b>${held>=0?'Selected':'Just drawn'} · ${cards[inspection][1]}</b> ${cards[inspection][2]}${!playableCard(inspection)?' (Locked)':''}`:note||'White opens the game.'}</p>${btn(result?'Return to clubhouse':'Resign game',result?'home()':'resign()')}</aside>${result?'':handDock(hand,decks[seat].length,revealing&&fresh[seat])}</div></section>`;
}

function reveal(){const curtain=app.querySelector('.handoff-slip');last=performance.now();board(true);fresh[activeSeat()]=false;if(curtain&&!matchMedia('(prefers-reduced-motion: reduce)').matches){curtain.inert=true;curtain.setAttribute('aria-hidden','true');curtain.classList.add('leaving');app.append(curtain);curtain.addEventListener('animationend',e=>{if(e.target===curtain)curtain.remove()});}}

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
  const origin=selected, oldBoard=app.querySelector('.board-stack');
  s = resolveMove(s,selected,j,p,card,outcome);
  const gain=Math.max(0,before-armyMaterial(s,lostArmy)); recent={j,gain};captureScore[scorer]+=gain;
  if (card) hands[seat].splice(held,1);
  clocks[seat] += (formats[format][1]+(card==='watch'?5:0))*1000;
  const awake = s.awake;
  const dealt=decks[seat].length>0, roll=draw(s,decks[seat],hands[seat]);fresh[seat]=dealt;
  const verdict = ending(s,hands[activeSeat()].filter(playableCard));
   result = verdict.replace(/^(White|Black) wins/,(_,winner)=>`${winner===army?seat:enemy(seat)} seat wins (${winner} army)`);
  selected = held = -1;
  last = 0;
  note = [move,card && cards[card][1],outcome,!awake && s.awake && 'Both hands awaken!'].filter(Boolean).join(' · ');
  if (result) board();
  else {
    const changed=card&&cards[card][0]===5;
    matchCurtain(changed?'World rule changed':!awake&&s.awake?'Chaos awakened':'Private handoff',`Pass to ${activeSeat()} seat.`,`${changed?cards[card][1]+'. '+cards[card][2]+' ':''}${dealt?`${seat} drew one card. `:'Deck empty. '}${roll||''} You command the ${s.turn} army.`,btn('Reveal my board →','reveal()','primary'),dealt);
    if(changed||!awake&&s.awake)app.firstElementChild.classList.add('chaos-turn');
    if(oldBoard){
      // Retain only public squares and clock rails. Never snapshot a private hand.
      const slip=app.firstElementChild;slip.classList.add('handoff-slip');
      const stage=document.createElement('section');stage.className='game match table-room passing';const arena=document.createElement('div');arena.className='arena';stage.append(arena);arena.append(oldBoard);oldBoard.inert=true;oldBoard.setAttribute('aria-hidden','true');app.prepend(stage);
      for(const el of oldBoard.querySelectorAll('.sq')){const i=Number(el.getAttribute('onclick').match(/\d+/)[0]);el.removeAttribute('onclick');el.querySelector('.chessman')?.remove();el.classList.remove('sel','target','enchanted','landed');if(s.b[i])el.insertAdjacentHTML('beforeend',chessman(s.b[i]));if(i===j){el.classList.add('landed');const man=el.querySelector('.chessman');if(man&&outcome!=='defended'&&!matchMedia('(prefers-reduced-motion: reduce)').matches){const sign=army==='White'?1:-1;man.animate([{transform:`translate(${sign*(origin%8-j%8)*125}%,${sign*((origin>>3)-(j>>3))*125}%)`},{transform:'none'}],{duration:240,easing:'ease-out'});}}}
    }
  }
}

function matchCurtain(kicker,title,text,actions,dealt=false) {
  app.innerHTML = `<section class="curtain match-curtain"><small>${kicker} / clocks paused</small>${dealt?'<div class="deal-scene" aria-hidden="true"><i class="deck-shadow cardback">✦</i><i class="flying-card cardback">✦</i></div>':''}<h1>${title}</h1><p>${text}</p>${actions}</section>`;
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
