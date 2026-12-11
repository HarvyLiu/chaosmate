'use strict';
const test=require('node:test'), assert=require('node:assert/strict');
const src=require('node:fs').readFileSync(require.resolve('../game.js'),'utf8');
const {cards,start,legal,resolveMove,controller,ending,threat,duelOpens,duelRound,STAMINA,applyEffects,locked}=new Function(src+';return {cards,start,legal,resolveMove,controller,ending,threat,duelOpens,duelRound,STAMINA,applyEffects,locked}')();
function board(extra){const s=start();s.rights='';s.b.fill('');Object.assign(s.b,{0:'k',63:'K'},extra);return s;}
function move(s,i,j,card,p,outcome){assert.ok(legal(s,i,card).includes(j),`${card||'chess'}: ${i} → ${j}`);return resolveMove(s,i,j,p,card,outcome);}
test('27 distinct cards',()=>assert.equal(Object.keys(cards).length,27));
for(const [card,p,i,j,extra] of [
 ['relay','N',35,27],['slip','B',35,36],['vault','R',35,19,{27:'P'}],['ram','P',35,27,{27:'p'}],
 ['echo','N',35,17],['anchor','B',35,51],['escort','P',54,45],['ferryman','N',33,38],
 ['mirror','B',35,36],['orbit','Q',35,18]
])test(card+' offers a distinct move',()=>{const s=board({[i]:p,...extra});assert.ok(!legal(s,i).includes(j));assert.equal(move(s,i,j,card).b[j],p);});
test('phoenix leaves a pawn; preview includes its shield',()=>{const s=board({63:'',55:'K',48:'r',52:'N',35:'p'});assert.ok(!legal(s,52).includes(35));const n=move(s,52,35,'phoenix');assert.equal(n.b[52],'P');assert.equal(s.b[52],'N');s.mode='duel';assert.ok(legal(s,52,'phoenix').includes(35),'D6: the won outcome is safe, so the capture is legal');assert.equal(duelOpens(s,52,35,'phoenix'),false,'losing would expose the king, so no duel');});
test('borrow flips both controllers for exactly the next two plies',()=>{let s=move(start(),52,36,'borrow');for(const [i,j] of [[12,28],[62,45]]){assert.equal(controller(s,'White'),'Black');assert.equal(controller(s,'Black'),'White');s=move(s,i,j);}assert.equal(s.turn,'Black');assert.equal(controller(s,'Black'),'Black');});
test('swap persists, ordinary army order and mate message survive',()=>{let s=start();for(const [i,j,c] of [[53,45,'swap'],[12,28],[54,38],[3,39]])s=move(s,i,j,c);assert.equal(controller(s,'Black'),'White');assert.equal(ending(s),'Black wins · checkmate');});
test('swap on the mating ply records the seat that delivered mate',()=>{let s=start();for(const [i,j,c] of [[53,45],[12,28],[54,38],[3,39,'swap']])s=move(s,i,j,c);assert.equal(ending(s),'Black wins · checkmate');assert.equal(s.lastMove.mover,'Black');assert.equal(controller(s,'Black'),'White');});
test('treaty ends a running loan; watch credits the acting seat',()=>{let s=move(start(),52,36,'borrow');s=move(s,12,28);s=move(s,62,45,'swap');assert.equal(s.loanMask,0);assert.equal(controller(s,'White'),'Black');s=move(s,1,18,'watch');assert.equal(controller(s,'White'),'Black');assert.deepEqual(s.lastMove,{mover:'White',captured:'',credit:null,clockBonusMs:5000,effects:[]});});
test('duel: defended capture spends a borrowed ply and keeps defender',()=>{let s=board({35:'P',26:'p'});s.mode='duel';s.loanMask=1;const n=move(s,35,26,null,undefined,'defended');assert.equal(n.b[26],'p');assert.equal(n.b[35],'');assert.equal(controller(n,'White'),'White');assert.deepEqual(n.lastMove,{captured:'P',credit:'White',mover:'Black',clockBonusMs:0,effects:[]});});
test('opening perft depth 3',()=>{function count(s,d){if(!d)return 1;return s.b.reduce((n,_,i)=>n+legal(s,i).reduce((m,j)=>m+count(resolveMove(s,i,j),d-1),0),0);}assert.equal(count(start(),3),8902);});
test('castling, underpromotion, en passant and stalemate',()=>{let s=board({63:'R',60:'K'});s.rights='K';assert.equal(move(s,60,62).b[61],'R');assert.equal(move(board({9:'P'}),9,1,null,'n').b[1],'N');s=board({28:'P',27:'p'});s.ep=19;assert.equal(move(s,28,19).b[27],'');s=board({63:'',18:'K',17:'Q'});s.turn='Black';assert.equal(ending(s),'Draw · stalemate');});
// Intended (user, 2026-12-11): a pawn that Cold Feet or Broken Compass steps back onto its own home rank promotes. Chaos, not a bug.
test('a pawn stepping back onto its own home rank promotes (Cold Feet, Broken Compass)',()=>{let s=board({49:'P',57:''});assert.equal(move(s,49,57,'retreat').b[57],'Q');assert.equal(move(s,49,57,'compass','n').b[57],'N');s=board({14:'p',63:'',55:'K'});s.turn='Black';assert.equal(move(s,14,6,'retreat').b[6],'q');assert.equal(move(s,14,6,'compass','r').b[6],'r');});
// ---- M3 stage 1 (docs/design/chaos-engine.md section 3) ----
const rng=seed=>()=>(seed=(seed*1664525+1013904223)>>>0)/2**32;
const play=(s,line)=>line.reduce((n,[i,j,c])=>move(n,i,j,c),s);
test('3.1 Cold Feet is Rare and Broken Compass is Mythic',()=>{assert.equal(cards.retreat[0],1);assert.equal(cards.compass[0],3);});
test('3.2 treaty clears the loan mask',()=>{let s=move(start(),52,36,'borrow');assert.equal(s.loanMask,3);s=move(s,12,28);assert.equal(s.loanMask,1);s=move(s,62,45,'swap');assert.equal(s.loanMask,0);assert.equal(s.swapped,true);});
test('3.2 Banners and Treaty wait when the mover also made the previous ply',()=>{let s=move(start(),52,36,'borrow');assert.equal(locked(s,'swap'),'twice');assert.equal(locked(s,'borrow'),'loan');assert.ok(s.b.every((_,i)=>!legal(s,i,'swap').length));
 s=move(s,12,28);assert.equal(locked(s,'swap'),'');s=move(s,62,45);assert.equal(controller(s,s.turn),'Black');assert.equal(s.lastMove.mover,'Black');assert.equal(locked(s,'borrow'),'twice');assert.equal(locked(s,'swap'),'twice');assert.ok(s.b.every((_,i)=>!legal(s,i,'borrow').length));
 s=move(s,1,18);assert.equal(locked(s,'borrow'),'');assert.equal(locked(s,'watch'),'');s=move(start(),52,36,'swap');assert.equal(locked(s,'swap'),'twice');});
test('3.2 Borrowed Banners has no moves while a loan runs',()=>{let s=move(start(),52,36,'borrow');const none=n=>n.b.every((_,i)=>!legal(n,i,'borrow').length);assert.ok(none(s));assert.ok(legal(s,12).length);s=move(s,12,28);assert.ok(none(s));assert.equal(locked(s,'borrow'),'loan');s=move(s,62,45);assert.equal(s.loanMask,0);s=move(s,1,18);assert.ok(legal(s,51,'borrow').length);});
test('3.2 invariant: no seat moves more than two plies in a row (random games)',()=>{const ids=Object.keys(cards).filter(k=>cards[k][0]<5);
 for(let g=0;g<150;g++){const r=rng(g+1);let s=start(),last=null,run=0;
  for(let ply=0;ply<80;ply++){const seat=controller(s,s.turn);run=seat===last?run+1:1;last=seat;assert.ok(run<=2,`game ${g} ply ${ply}: ${run} plies in a row for ${seat}`);
   const x=r(),card=x<0.3?'borrow':x<0.45?'swap':x<0.6?null:ids[Math.floor(r()*ids.length)],moves=[];
   for(const c of [card,null])if(!moves.length)for(let i=0;i<64;i++)for(const j of legal(s,i,c||undefined))moves.push([i,j,c]);
   if(!moves.length)break;const [i,j,c]=moves[Math.floor(r()*moves.length)];s=resolveMove(s,i,j,undefined,c||undefined);}}});
test('3.2 invariant: forced sequences (banners alone is W W B B; treaty mid-loan)',()=>{const seats=(s,line)=>{const out=[];for(const [i,j,c] of line){out.push(controller(s,s.turn));s=move(s,i,j,c);}out.push(controller(s,s.turn));return out;};
 assert.deepEqual(seats(start(),[[52,36,'borrow'],[12,28],[62,45],[1,18]]),['White','White','Black','Black','White']);
 assert.deepEqual(seats(start(),[[52,36,'borrow'],[12,28],[62,45,'swap'],[1,18]]),['White','White','Black','White','Black']);});
test('3.3 a non-king captures the checking piece with no duel',()=>{const s=board({63:'',60:'K',36:'r',46:'N'});s.mode='duel';assert.ok(legal(s,46).includes(36));assert.equal(duelOpens(s,46,36),false);assert.equal(move(s,46,36).b[36],'N');});
test('3.3 a pinned piece captures along the pin with no duel',()=>{const s=board({63:'',60:'K',52:'R',36:'r'});s.mode='duel';assert.ok(legal(s,52).includes(36));assert.ok(!legal(s,52).includes(51));assert.equal(duelOpens(s,52,36),false);});
test('3.3 a normal capture still opens a duel; the duel card opens one too',()=>{const s=board({46:'N',36:'p'});assert.equal(duelOpens(s,46,36),false);assert.equal(duelOpens(s,46,36,'duel'),true);s.mode='duel';assert.equal(duelOpens(s,46,36),true);assert.equal(duelOpens(s,46,45),false,'no capture, no duel');});
test('3.3 ending() sees a capture escape that the old duel gate hid',()=>{const pos=extra=>{const s=board({63:'K',54:'P',62:'R',31:'r',...extra});s.mode='duel';return s;};assert.equal(ending(pos({})),'Black wins · checkmate');const s=pos({14:'N'});assert.ok(legal(s,14).includes(31));assert.equal(ending(s),'');});
const throneLine=swap=>[[52,36],[8,16,swap?'swap':undefined],[60,52,'hill'],[15,23],[52,44],[16,24],[44,35]];
test('3.4 Claim the Throne no longer wins on landing (Playtest 2 game B line)',()=>{const s=play(start(),throneLine());assert.equal(s.mode,'hill');assert.equal(s.b[35],'K');assert.equal(ending(s),'');});
test('3.4 holding the throne for one ply wins',()=>{const s=play(start(),[...throneLine(),[23,31]]);assert.equal(ending(s),'White wins · Claim the Throne');});
test('3.4 being checked on the throne does not win',()=>{const s=board({63:'',35:'K',7:'r'});s.mode='hill';s.turn='Black';assert.equal(ending(move(s,7,6)),'White wins · Claim the Throne');const n=move(s,7,3);assert.equal(ending(n),'');});
test('3.4 a throne win under Treaty names the army',()=>{const s=play(start(),[...throneLine(true),[23,31]]);assert.equal(controller(s,'White'),'Black');assert.equal(ending(s),'White wins · Claim the Throne');});
test('3.4 Crown Run is unchanged',()=>{const s=board({63:'',14:'K'});s.mode='race';assert.equal(ending(move(s,14,6)),'White wins · Crown Run');});
test('3.5 laws are move sources for both sides, in legal and threat',()=>{let s=board({36:'P'});s.laws=['boots'];assert.ok(legal(s,36).includes(35)&&legal(s,36).includes(37));s=board({20:'p'});s.turn='Black';s.laws=['boots'];assert.ok(legal(s,20).includes(19));
 s=board({0:'',28:'k',36:'P'});assert.equal(threat(s,28,'Black'),false);s.laws=['ram'];assert.equal(threat(s,28,'Black'),true);});
test('3.5 duelRound keeps today\'s rules',()=>{assert.deepEqual(STAMINA,{p:2,n:3,b:3,r:4,q:5});const f={h:[2,3]};
 assert.deepEqual(duelRound(f,1,0),{h:[2,2],outcome:null},'Guard beats Strike');assert.deepEqual(f.h,[2,3],'pure');
 assert.deepEqual(duelRound(f,0,1),{h:[1,3],outcome:null});assert.deepEqual(duelRound({h:[2,2]},2,1),{h:[2,1],outcome:null},'Feint beats Guard');
 assert.deepEqual(duelRound({h:[1,1]},2,2),{h:[0,0],outcome:'defended'},'double knockout: defender holds');
 assert.deepEqual(duelRound({h:[2,1]},0,2),{h:[2,0],outcome:'capture won'},'Strike beats Feint');});
test('3.5 applyEffects: an empty list changes nothing; unknown kinds throw',()=>{const m={hands:{White:['boots'],Black:[]},decks:{White:[],Black:[]},used:{White:[],Black:[]}};applyEffects(m,'White',[],Math.random);assert.deepEqual(m.hands.White,['boots']);assert.throws(()=>applyEffects(m,'White',[{kind:'nope'}],Math.random));});
