// The button is the stationary hit target. Only the printed face lifts.
let handPage=0;
const handWidth=5;
function handDock(hand,remaining,newest){
  if(newest)handPage=Math.floor((hand.length-1)/handWidth);
  handPage=Math.max(0,Math.min(handPage,Math.ceil(hand.length/handWidth)-1));
  const start=handPage*handWidth, visible=hand.slice(start,start+handWidth);
  const slots=visible.map((id,n)=>{
    const i=start+n, offset=n-(visible.length-1)/2, locked=!playableCard(id);
    return `<button class="hand-slot ${newest&&i===hand.length-1?'unveil':''}" style="--tilt:${offset*4}deg;--dip:${Math.abs(offset)*3}px" aria-label="${cards[id][1]} · ${locked?'locked':'inspect or select'}" aria-pressed="${held===i}" data-slot="${i}" onclick="chooseHandCard(event,${i})">${cardFace(id)}${locked?'<span class="lock-tag">Dormant</span>':''}</button>`;
  }).join('');
  return `<section class="hand-dock" aria-label="Your hand"><div class="dock-caption"><b>Your hand</b><span>${hand.length} held · ${remaining} in deck</span></div><div class="hand-spread">${slots||'<div class="empty-deck"><i class="cardback">✦</i> Make a move to draw.</div>'}</div>${hand.length>handWidth?`<nav class="fan-pages" aria-label="Browse hand"><button ${!start?'disabled':''} onclick="pageHand(-1)">‹ Prev</button> ${start+1}–${start+visible.length} of ${hand.length} <button ${start+visible.length>=hand.length?'disabled':''} onclick="pageHand(1)">Next ›</button></nav>`:''}</section>`;
}
function pageHand(step){handPage+=step;board();app.querySelector('.hand-slot')?.focus({preventScroll:true});}
function chooseHandCard(e,i){
  const id=hands[activeSeat()][i];if(!id||result||!last)return;
  if(e.pointerType==='touch'||matchMedia('(hover:none)').matches||!playableCard(id)){
    modal(cards[id][1],`<div class="card-inspection">${cardFace(id)}</div><p>${playableCard(id)?'Select this card, then make your move.':s.mode?'Another Chaos world is already active.':'Dormant until a Chaos draw rolls six.'}</p>${playableCard(id)?btn(i===held?'Deselect card':'Select card',`panel.close();arm(${i})`,'primary'):''} ${btn('Back to table','panel.close()')}`);
  }else arm(i);
}
