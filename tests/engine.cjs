'use strict';
const test=require('node:test'), assert=require('node:assert/strict');
const src=require('node:fs').readFileSync(require.resolve('../game.js'),'utf8');
const {actionLegal,legalActions,resolveAction,castOutcomes,splitPartner,mergeLegal,actionScore}=
 new Function(src+';return {actionLegal,legalActions,resolveAction,castOutcomes,splitPartner,mergeLegal,actionScore}')();
const {repetitionKey}=new Function(src+';return {repetitionKey}')();
const {cards,start,legal,resolveMove,controller,ending,threat,duelOpens,duelRound,HEALTH,DUEL_ROUNDS,duelStart,applyEffects,locked,placements,cardReady,LAWFUL,randomAction,formats,CLOCKS,MOVE_SECS,DECK_SIZES,SLOT,lawFate,contested,WORLDS,worldNo,DIE_SIDES,dormant,rollWorlds,draw,ranks,swapPairs,picks}=new Function(src+';return {cards,start,legal,resolveMove,controller,ending,threat,duelOpens,duelRound,HEALTH,DUEL_ROUNDS,duelStart,applyEffects,locked,placements,cardReady,LAWFUL,randomAction,formats,CLOCKS,MOVE_SECS,DECK_SIZES,SLOT,lawFate,contested,WORLDS,worldNo,DIE_SIDES,dormant,rollWorlds,draw,ranks,swapPairs,picks}')();
function board(extra){const s=start();s.rights='';s.b.fill('');Object.assign(s.b,{0:'k',63:'K'},extra);return s;}
function move(s,i,j,card,p,outcome){assert.ok(legal(s,i,card).includes(j),`${card||'chess'}: ${i} → ${j}`);return resolveMove(s,i,j,p,card,outcome);}
test('48 cards in the visible catalogue',()=>assert.equal(Object.keys(cards).length,48));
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

test('a promotion or a Dragon fusion can be the only escape from check on the last plague tick',()=>{
 const s=board({0:'',63:'',1:'r',7:'K',13:'k',21:'n',12:'P'});
 const sick=at=>({kind:'sick',at,owner:'Black',plies:1});
 s.status=[sick(12)];
 const promote={t:'move',from:12,to:4,card:null,place:null};
 assert.equal(ending(s),'');
 assert.deepEqual([...legalActions(s)].map(a=>a.promo),['q','b']);
 for(const promo of ['q','r','b','n']){
  const a={...promote,promo}, n=resolveAction(s,a);
  const immune=promo==='q'||promo==='b';
  assert.equal(actionLegal(s,a),immune);
  assert.equal(n.b[4],immune?promo.toUpperCase():'');
  assert.equal(n.lastMove.effects.some(e=>e.kind==='die'),!immune);
 }
 assert.equal(randomAction(s,()=>0).promo,'q');
 Object.assign(s.b,{12:'',10:'N',48:'N',49:'B'});
 s.status=[sick(10)];
 assert.equal(ending(s),'Black wins · checkmate');
 assert.equal(ending(s,['dragon']),'');
 const fusion={t:'move',from:10,to:4,card:'dragon',promo:null,place:null};
 assert.deepEqual([...legalActions(s,['dragon'])],[fusion]);
 assert.equal(actionLegal(s,fusion,['dragon']),true);
 assert.equal(resolveAction(s,fusion).b[4],'D');
});

test('repetition compares move rights, controllers, worlds, laws, cards and live marks',()=>{
 const s=board({0:'',63:'',4:'k',60:'K',28:'P',27:'p'});
 const m={s,hands:{White:['swap','boots'],Black:[]},decks:{White:['tiptoe','watch'],Black:[]},used:{White:['relay'],Black:[]}};
 const key=repetitionKey(m);
 const state=flags=>repetitionKey({...m,s:{...s,...flags}});
 assert.equal(state({ep:20}),key,'empty en passant target with no passed pawn');
 assert.notEqual(state({ep:19}),key,'a usable en passant capture matters');
 const pinned={...s,b:s.b.slice()}; pinned.b[4]='r'; pinned.b[0]='k';
 assert.equal(repetitionKey({...m,s:{...pinned,ep:19}}),repetitionKey({...m,s:pinned}),'a pinned pawn cannot use en passant');
 assert.equal(state({lastMove:{mover:'Black',effects:[{kind:'draw'}]},splitId:27}),key);
 assert.equal(repetitionKey({...m,clocks:{White:14,Black:100},scores:{White:10},history:[{}],
  hands:{...m.hands,White:['boots','swap']}}),key);
 for(const flags of [{turn:'Black'},{rights:'K'},{swapped:true},{loanMask:2},{mode:'duel'},{woken:['duel']},
  {table:'unhinged'},{laws:['relay']},{lastMove:{mover:'White'}},
  {status:[{kind:'trap',at:18,owner:'Black',seat:'Black'}]},
  {status:[{kind:'sick',at:28,owner:'Black',plies:2}]}]) assert.notEqual(state(flags),key,JSON.stringify(flags));
 for(const [pile,White] of [['hands',['swap']],['decks',['watch','tiptoe']],['used',['relay','relay']]]){
  assert.notEqual(repetitionKey({...m,[pile]:{...m[pile],White}}),key,pile);
 }
 const links=(id,other)=>[{kind:'split-link',at:28,id},{kind:'split-link',at:other,id}];
 const linked={...s,b:s.b.slice()}; linked.b[29]='N';
 const linkKey=status=>repetitionKey({...m,s:{...linked,status}});
 assert.equal(linkKey(links(1,27)),linkKey(links(23,27).reverse()));
 assert.notEqual(linkKey(links(1,27)),linkKey(links(1,29)));
});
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
// ---- M3 stage 4 (docs/design/chaos-engine.md section 6): fighter picks ----
test('6.2 health by piece; duelStart reads attacker and defender (en passant defender is a pawn)',()=>{assert.deepEqual(HEALTH,{p:7,n:9,b:9,r:12,q:15,d:15});assert.equal(DUEL_ROUNDS,5);
 assert.deepEqual(duelStart(board({35:'N',26:'r'}),35,26),{h:[9,12],max:[9,12]});
 const s=board({28:'P',27:'p'});s.ep=19;assert.deepEqual(duelStart(s,28,19),{h:[7,7],max:[7,7]});});
test('6.3 every cell of the damage table; pure',()=>{const T=[[[2,2],[0,1],[4,2]],[[1,0],[0,0],[0,2]],[[2,4],[2,0],[4,4]]];
 for(let a=0;a<3;a++)for(let b=0;b<3;b++){const f={h:[15,15],max:[15,15],round:1};const r=duelRound(f,a,b);assert.deepEqual(r.hit,T[a][b],a+' vs '+b);assert.deepEqual(r.h,[15-T[a][b][0],15-T[a][b][1]]);assert.equal(r.outcome,null);assert.equal(r.end,null);assert.deepEqual(f.h,[15,15],'pure');}});
test('6.3 knockouts: attacker down is defended, double knockout is defended, defender down is won',()=>{
 assert.deepEqual(duelRound({h:[2,9],max:[7,9],round:1},0,0),{h:[0,7],hit:[2,2],outcome:'defended',end:'ko'});
 assert.deepEqual(duelRound({h:[4,4],max:[7,9],round:2},2,2),{h:[0,0],hit:[4,4],outcome:'defended',end:'ko'});
 assert.deepEqual(duelRound({h:[3,4],max:[7,9],round:1},2,0),{h:[1,0],hit:[2,4],outcome:'capture won',end:'ko'});
 assert.equal(duelRound({h:[3,4],max:[7,9],round:5},2,0).end,'ko','a knockout in round 5 is a knockout');});
test('6.3 time after round 5: strictly higher share wins, an equal share is defended',()=>{
 assert.deepEqual(duelRound({h:[7,9],max:[7,9],round:5},0,1),{h:[7,8],hit:[0,1],outcome:'capture won',end:'time'});
 assert.deepEqual(duelRound({h:[7,9],max:[7,9],round:5},1,1),{h:[7,9],hit:[0,0],outcome:'defended',end:'time'},'7/7 = 9/9');
 assert.deepEqual(duelRound({h:[9,12],max:[9,12],round:5},0,0),{h:[7,10],hit:[2,2],outcome:'defended',end:'time'},'7/9 < 10/12');assert.equal(duelRound({h:[12,9],max:[12,9],round:5},0,0).outcome,'capture won','10/12 > 7/9');
 assert.equal(duelRound({h:[6,12],max:[9,12],round:5},1,1).outcome,'defended','6/9 < 12/12');
 assert.equal(duelRound({h:[7,9],max:[7,9],round:4},1,1).end,null,'round 4 is not the cap');});
test('6.5 a stored fight with no max reads max as h',()=>{assert.deepEqual(duelRound({h:[3,4],round:5},1,1),{h:[3,4],hit:[0,0],outcome:'defended',end:'time'});
 assert.equal(duelRound({h:[4,3],round:5},0,1).outcome,'capture won','4/4 > 2/3');});
test('3.5 applyEffects: an empty list changes nothing; unknown kinds throw',()=>{const m={hands:{White:['boots'],Black:[]},decks:{White:[],Black:[]},used:{White:[],Black:[]}};applyEffects(m,'White',[],Math.random);assert.deepEqual(m.hands.White,['boots']);assert.throws(()=>applyEffects(m,'White',[{kind:'nope'}],Math.random));});
// ---- M3 stage 2: Cards A (docs/design/chaos-engine.md section 4) ----
const seatState=()=>({hands:{White:[],Black:[]},decks:{White:[],Black:[]},used:{White:[],Black:[]},fresh:{White:false,Black:false},s:start()});
const fixed=(...xs)=>{let k=0;return ()=>xs[k++%xs.length];};
test('4 new cards: ranks, labels and text within the 92-character hand budget',()=>{
 assert.deepEqual(Object.fromEntries(['post','found','drummer','pickpocket','understudy','bridge','holiday','chaos'].map(k=>[k,cards[k][0]])),
  {post:0,found:1,drummer:2,pickpocket:2,understudy:1,bridge:1,holiday:3,chaos:5});
 for(const id of ['post','found','drummer','pickpocket','understudy','bridge','holiday','chaos']){const [,name,text]=cards[id];assert.ok(text.length<=92,`${name}: ${text.length} characters`);}});
test('4 understudy swaps two adjacent friendly non-kings, never a king, never a capture',()=>{let s=board({52:'N',53:'B',44:'p'});
 assert.ok(!legal(s,52).includes(53));assert.ok(legal(s,52,'understudy').includes(53));assert.ok(!legal(s,52,'understudy').includes(44),'no enemy capture by the swap rule');
 const n=move(s,52,53,'understudy');assert.equal(n.b[52],'B');assert.equal(n.b[53],'N');assert.equal(n.lastMove.captured,'');assert.equal(n.turn,'Black');
 s=board({62:'R'});assert.ok(!legal(s,62,'understudy').includes(63),'not with the king');s=board({55:'R'});assert.ok(!legal(s,63,'understudy').includes(55),'the king never swaps');});
test('4 understudy never puts a pawn on an end rank; it cannot answer a check',()=>{let s=board({49:'P',57:'N'});assert.ok(!legal(s,49,'understudy').includes(57));assert.ok(!legal(s,57,'understudy').includes(49));
 s=board({50:'P',51:'N'});assert.ok(legal(s,50,'understudy').includes(51));
 s=board({7:'r',52:'N',53:'B'});assert.ok(!legal(s,52,'understudy').includes(53),'in check: a swap changes no occupancy');});
test('4 understudy: a swap opens no duel and scores nothing',()=>{const s=board({52:'N',53:'B'});s.mode='duel';assert.equal(duelOpens(s,52,53,'understudy'),false);assert.equal(move(s,52,53,'understudy').lastMove.credit,null);});
test('4 understudy moves castling rights with a rook that leaves its corner',()=>{const s=board({63:'',60:'K',63:'R',62:'N'});s.rights='K';assert.equal(move(s,62,63,'understudy').rights,'');});
test('4 rope bridge: a rook passes one friendly piece, then slides or captures',()=>{let s=board({56:'R',48:'P'});assert.ok(!legal(s,56).includes(40));
 assert.deepEqual(legal(s,56,'bridge').filter(j=>j<48&&j%8===0).sort((a,b)=>a-b),[8,16,24,32,40]);
 s=board({56:'R',48:'P',32:'P'});assert.ok(legal(s,56,'bridge').includes(40));assert.ok(!legal(s,56,'bridge').includes(24),'a second friendly piece blocks');
 s=board({56:'R',48:'P',32:'p'});assert.ok(legal(s,56,'bridge').includes(32));assert.ok(!legal(s,56,'bridge').includes(24));
 s=board({56:'R',48:'p',40:'P'});assert.ok(!legal(s,56,'bridge').includes(32),'an enemy piece is not bridged');});
test('4 rope bridge as a law gives check',()=>{const s=board({0:'',4:'k',63:'K',60:'R',52:'P'});assert.equal(threat(s,4,'Black'),false);s.laws=['bridge'];assert.equal(threat(s,4,'Black'),true);});
test('4 royal holiday: the king jumps as a knight, not into check, and not when it is not armed',()=>{let s=board({63:'',36:'K'});assert.ok(!legal(s,36).includes(19));assert.ok(legal(s,36,'holiday').includes(19));
 s=board({63:'',36:'K',3:'r'});assert.ok(!legal(s,36,'holiday').includes(19));assert.equal(move(board({63:'',36:'K'}),36,19,'holiday').b[19],'K');});
test('4 royal holiday as a law escapes a back-rank mate',()=>{const s=board({54:'P',55:'P',56:'r'});s.turn='White';assert.equal(ending(s),'Black wins · checkmate');s.mode='chaos';s.laws=['holiday'];assert.ok(legal(s,63).includes(46));assert.equal(ending(s),'');});
test('4 effects: post draws, found returns, pickpocket discards, drummer places (no hidden data in s)',()=>{const s=board({52:'P'});
 for(const [card,kind] of [['post','draw'],['found','return'],['pickpocket','discard']])assert.deepEqual(resolveMove(s,52,44,undefined,card).lastMove.effects,[{kind}]);
 assert.deepEqual(resolveMove(s,52,44,undefined,'drummer',undefined,50).lastMove.effects,[{kind:'place',at:50}]);assert.deepEqual(resolveMove(s,52,44).lastMove.effects,[]);});
test('4 applyEffects draw: one extra card and never a die (the turn rolls once, after its draw)',()=>{const m=seatState();m.decks.White=['hill','boots'];
 let r=applyEffects(m,'White',[{kind:'draw'}],fixed(0.99));assert.deepEqual(m.hands.White,['boots']);assert.deepEqual(r,[{kind:'draw',seat:'White',id:'boots'}]);
 r=applyEffects(m,'White',[{kind:'draw'}],fixed(0.3));assert.deepEqual(m.hands.White,['boots','hill']);assert.deepEqual(r,[{kind:'draw',seat:'White',id:'hill'}]);assert.deepEqual(m.s.woken,[]);
 r=applyEffects(m,'White',[{kind:'draw'}]);assert.deepEqual(r,[{kind:'draw',seat:'White',id:null}],'an empty deck draws nothing');});
test('4 applyEffects return: a random used card (not the one just played) goes to a random deck position',()=>{const m=seatState();m.used.White=['boots','tiptoe','found'];m.decks.White=['a','b'];
 const r=applyEffects(m,'White',[{kind:'return'}],fixed(0.6,0));assert.deepEqual(m.used.White,['boots','found']);assert.deepEqual(m.decks.White,['tiptoe','a','b']);assert.deepEqual(r,[{kind:'return',seat:'White',id:'tiptoe'}]);
 m.used.White=['found'];assert.deepEqual(applyEffects(m,'White',[{kind:'return'}]),[{kind:'return',seat:'White',id:null}]);});
test('4 found is unplayable with an empty used pile; other cards ignore the pile',()=>{const s=start();assert.equal(cardReady(s,'found',[]),false);assert.equal(cardReady(s,'found',['boots']),true);assert.equal(cardReady(s,'boots',[]),true);
 assert.equal(cardReady(s,'chaos',[]),false,'a world card needs its number rolled');s.woken=['chaos'];assert.equal(cardReady(s,'chaos',[]),true);s.mode='duel';assert.equal(cardReady(s,'chaos',[]),true,'a world replaces another');s.mode='chaos';assert.equal(cardReady(s,'chaos',[]),false,'not while its own world rules');});
test('4 applyEffects discard: a discarded card cannot be recovered by Lost and Found',()=>{const m=seatState();m.hands.Black=['boots','tiptoe','relay'];m.fresh.Black=true;
 const r=applyEffects(m,'White',[{kind:'discard'}],fixed(0.9));assert.deepEqual(m.hands.Black,['boots','tiptoe']);assert.deepEqual(m.used.Black,[]);assert.deepEqual(r,[{kind:'discard',seat:'Black',id:'relay'}]);assert.equal(m.fresh.Black,false,'the newest card left');
 assert.equal(cardReady(m.s,'found',m.used.Black),false);
 m.hands.Black=[];assert.deepEqual(applyEffects(m,'White',[{kind:'discard'}]),[{kind:'discard',seat:'Black',id:null}]);
 assert.deepEqual(applyEffects(m,'White',[{kind:'place',at:50}]),[{kind:'place',seat:'White',at:50}]);});
test('4 drummer: placements are the empty second-rank squares after the move',()=>{let s=board({52:'P',49:'P'});assert.deepEqual(placements(s,52,44),[48,50,51,52,53,54,55]);
 const n=move(s,52,44,'drummer');assert.equal(n.b[50],'');const p=resolveMove(s,52,44,undefined,'drummer',undefined,50);assert.equal(p.b[50],'P');assert.equal(p.b[44],'P');
 s=board({63:'',55:'K',4:'p',3:''});s.turn='Black';s.b[0]='';s.b[1]='k';assert.deepEqual(placements(s,4,12),[8,9,10,11,13,14,15],'Black uses its own second rank');assert.equal(resolveMove(s,4,12,undefined,'drummer',undefined,9).b[9],'p');});
test('4 drummer is unplayable when no second-rank square would be empty',()=>{const full={48:'P',49:'P',50:'P',51:'P',52:'P',53:'P',54:'P',55:'P'};let s=board({...full,36:'N'});assert.deepEqual(legal(s,36,'drummer'),[]);
 assert.ok(legal(s,52,'drummer').includes(44),'a pawn leaving the rank frees its square');assert.deepEqual(placements(s,52,44),[52]);});
test('4 drummer: the placed pawn may block a check, and ending() sees that escape',()=>{let s=board({63:'',55:'K',48:'r',27:'N'});assert.deepEqual(legal(s,27),[]);assert.ok(legal(s,27,'drummer').includes(10));assert.deepEqual(placements(s,27,10),[49,50,51,52,53,54]);
 s=board({63:'',55:'K',48:'r',6:'r',45:'b',37:'n',40:'P'});assert.equal(ending(s),'Black wins · checkmate');assert.equal(ending(s,['boots']),'Black wins · checkmate');assert.equal(ending(s,['drummer']),'');});
test('4 drummer: the placed pawn may give check',()=>{const s=board({0:'',11:'k',44:'N'});const n=resolveMove(s,44,29,undefined,'drummer',undefined,52);assert.equal(threat(n,11,'Black'),false);
 const t=board({0:'',43:'k',44:'N'});assert.equal(threat(resolveMove(t,44,29,undefined,'drummer',undefined,52),43,'Black'),true);});
test('4 pandemonium: a world with laws that only move cards become, once each',()=>{assert.deepEqual([...LAWFUL].sort(),Object.keys(cards).filter(k=>cards[k][0]<5&&!['watch','phoenix','borrow','swap','post','found','drummer','pickpocket','tin','cloak','duckling','blunder','snare','sniper'].includes(k)).sort());
 assert.equal(LAWFUL.size,23);
 let s=board({52:'P',51:'P'});s.woken=['chaos'];s=move(s,52,44,'chaos');assert.equal(s.mode,'chaos');assert.deepEqual(s.laws,[]);
 s=move(s,0,1);s=move(s,51,50,'boots');assert.deepEqual(s.laws,['boots']);s=move(s,1,0);s=move(s,50,49,'boots');assert.deepEqual(s.laws,['boots'],'no duplicates');
 for(const c of ['watch','drummer','post','found','pickpocket','phoenix','borrow','swap'])assert.deepEqual(resolveMove(s,0,1,undefined,c).laws,['boots'],c+' is not a law');
 s=move(s,0,1,'mask');assert.deepEqual(s.laws,['boots','mask'],'either side adds laws');
 assert.ok(legal(s,49).includes(48),'a law works with no card armed');});
test('4 laws do nothing outside Pandemonium; another world stays playable only without one',()=>{let s=move(board({52:'P'}),52,44,'boots');assert.equal(s.laws,undefined);});
test('4 laws apply to both sides, in legal and in ending()',()=>{const s=board({});s.mode='chaos';s.laws=['ram'];s.turn='Black';s.b[26]='P';s.b[18]='p';s.b[36]='P';s.b[28]='p';
 assert.ok(legal(s,18).includes(26),'Black uses Iron Forehead as a law');s.turn='White';assert.ok(legal(s,36).includes(28),'and so does White');s.laws=[];assert.ok(!legal(s,36).includes(28));});
test('4 invariant holds with every new card and under Pandemonium (random games)',()=>{const ids=Object.keys(cards).filter(k=>cards[k][0]<5);
 for(let g=0;g<60;g++){const r=rng(g+500);let s=start(),last=null,run=0;if(g%2){s.mode='chaos';s.laws=[];}
  for(let ply=0;ply<80;ply++){const seat=controller(s,s.turn);run=seat===last?run+1:1;last=seat;assert.ok(run<=2);
   const card=r()<0.3?null:ids[Math.floor(r()*ids.length)],moves=[];
   for(const c of [card,null])if(!moves.length)for(let i=0;i<64;i++)for(const j of legal(s,i,c||undefined))moves.push([i,j,c]);
   if(!moves.length)break;const [i,j,c]=moves[Math.floor(r()*moves.length)];const pl=c==='drummer'?placements(s,i,j):[];
   s=resolveMove(s,i,j,undefined,c||undefined,undefined,pl.length?pl[Math.floor(r()*pl.length)]:undefined);
   const own=s.b.indexOf(controller(s,s.turn)===s.turn?(s.turn==='White'?'K':'k'):(s.turn==='White'?'K':'k'));assert.ok(own>=0);
   const prev=s.turn==='White'?'k':'K';assert.ok(!threat(s,s.b.indexOf(prev),s.turn==='White'?'Black':'White'),`game ${g} ply ${ply}: the mover left its king in check`);}}});
test('4 ending() skips cards that cannot add a move beyond the no-card scan, with the same result (CPU, R1)',()=>{
 // Naive reference: every distinct card is scanned.
 const naive=(s,hand)=>{const prev=s.turn==='White'?'Black':'White',own=s.b.indexOf(s.turn==='White'?'K':'k'),king=s.b.indexOf(prev==='White'?'K':'k');
  if(s.mode==='hill'&&[27,28,35,36].includes(own)&&!threat(s,own,s.turn))return s.turn+' wins · '+cards.hill[1];
  if(s.mode==='race'&&(prev==='White'?king<8:king>=56))return prev+' wins · '+cards.race[1];
  if([null,...new Set(hand)].some(card=>s.b.some((_,i)=>legal(s,i,card).length)))return '';return threat(s,s.b.indexOf(s.turn==='White'?'K':'k'),s.turn)?prev+' wins · checkmate':'Draw · stalemate';};
 const ids=Object.keys(cards);let checked=0,ends=0;
 for(let g=0;g<40;g++){const r=rng(g+900);let s=start();if(g%2){s.mode='chaos';s.laws=[...LAWFUL].filter(()=>r()<0.5);}
  for(let ply=0;ply<60;ply++){const hand=ids.filter(()=>r()<0.4);const a=ending(s,hand),b=naive(s,hand);assert.equal(a,b,`game ${g} ply ${ply}`);checked++;if(a)ends++;
   const moves=[];for(let i=0;i<64;i++)for(const j of legal(s,i))moves.push([i,j]);if(!moves.length)break;const [i,j]=moves[Math.floor(r()*moves.length)];s=resolveMove(s,i,j);}}
 assert.ok(checked>1000);});
// ---- Standard time control (docs/design/time-control.md) ----
test('tc options: two clock kinds, budgets and deck sizes; Classic formats unchanged',()=>{assert.deepEqual(CLOCKS,['move','game']);assert.deepEqual(MOVE_SECS,[15,30,45,60,90]);assert.deepEqual(DECK_SIZES,[6,10,15,20,25]);
 assert.deepEqual(formats,{Bullet:[60,0,6],Blitz:[180,2,10],Rapid:[600,5,18]});});
test('tc randomAction: always a legal no-card move, seeded-deterministic, roughly uniform',()=>{const s=start(),seen=new Map(),stream=rng(11);
 for(let k=0;k<2000;k++){const m=randomAction(s,stream);assert.equal(m.card,null);assert.equal(m.promo,null);assert.equal(m.place,null);assert.ok(legal(s,m.from).includes(m.to));const key=m.from+'-'+m.to;seen.set(key,(seen.get(key)||0)+1);}
 assert.equal(seen.size,20,'all 20 opening moves occur');for(const n of seen.values())assert.ok(n>40&&n<170,'each about 100 of 2000');
 assert.deepEqual(randomAction(s,rng(7)),randomAction(s,rng(7)));
 let r=start();const game=rng(50);for(let ply=0;ply<60;ply++){const m=randomAction(r,game);if(!m)break;assert.ok(legal(r,m.from).includes(m.to));r=resolveMove(r,m.from,m.to,m.promo||undefined);}});
test('tc randomAction: a promotion becomes a queen',()=>{const s=board({63:'',55:'K',9:'P'});let found=false;const stream=rng(3);
 for(let k=0;k<50;k++){const m=randomAction(s,stream);if(m.from===9){assert.equal(m.promo,'q');found=true;}}assert.ok(found);});
test('tc randomAction: hand cards only when no plain move exists; drummer gets a placement; null when nothing moves',()=>{
 const s=board({63:'',55:'K',48:'r',40:'r',56:'r',27:'N'});assert.equal(ending(s),'Black wins · checkmate');assert.equal(randomAction(s,rng(1)),null,'no card, no move');
 const m=randomAction(s,rng(2),['drummer']);assert.equal(m.card,'drummer');assert.ok(legal(s,m.from,'drummer').includes(m.to));assert.ok(placements(s,m.from,m.to).includes(m.place));
 const t=start();assert.equal(randomAction(t,rng(3),['boots']).card,null,'a plain move wins over cards');});
// ---- Table rules: Chaos and Unhinged presets (docs/design/table-rules.md) ----
const playAll=(s,line)=>line.reduce((n,[i,j,c])=>move(n,i,j,c),s);
test('tr start() with no options is the ordinary opening; an unknown or non-world mode is ignored',()=>{
 const plain={b:start().b,turn:'White',rights:'KQkq',ep:-1,mode:null,woken:[]};assert.deepEqual(start(),plain);assert.deepEqual(start({}),plain);
 assert.deepEqual(start({mode:'boots'}),plain);assert.deepEqual(start({mode:'nope',table:'quiet'}),plain);});
test('tr Chaos: each world is in force from move 1',()=>{for(const w of WORLDS){const s=start({mode:w});assert.equal(s.mode,w);assert.equal(s.table,undefined);
  assert.deepEqual(s.laws,w==='chaos'?[]:undefined);assert.equal(cardReady({...s,woken:[w]},w),false,'the world in force cannot be played again');}});
test('tr Chaos: Trial by Combat duels from move 1',()=>{const s=playAll(start({mode:'duel'}),[[52,36],[11,27]]);assert.ok(contested(s,36,27));assert.ok(!contested(playAll(start(),[[52,36],[11,27]]),36,27));});
test('tr Chaos: Crown Run and Claim the Throne win from move 1',()=>{
 const r=board({63:'',14:'K'});Object.assign(r,start({mode:'race'}),{b:r.b,rights:''});const n=move(r,14,6);assert.equal(ending(n),'White wins · Crown Run');
 const h=board({63:'',36:'K'});Object.assign(h,start({mode:'hill'}),{b:h.b,rights:''});h.turn='White';assert.equal(ending(h),'White wins · Claim the Throne');
 const f=board({63:'',36:'K'});f.turn='White';assert.equal(ending(f),'','no throne win at the Full Table');});
test('tr Chaos: Pandemonium makes the first move card a law',()=>{const s=move(start({mode:'chaos'}),52,44,'boots');assert.deepEqual(s.laws,['boots']);assert.equal(s.mode,'chaos');});
test('tr Unhinged slots: 24 law cards, the 23 Pandemonium laws plus Ashen Foal',()=>{
 assert.deepEqual(Object.keys(SLOT).sort(),[...LAWFUL,'phoenix'].sort());
 assert.deepEqual(Object.fromEntries(['p','n','b','r','q','k','*'].map(k=>[k,Object.keys(SLOT).filter(c=>SLOT[c]===k).length])),{p:7,n:5,b:4,r:4,q:1,k:1,'*':2});
 const s=start({table:'unhinged'});assert.equal(s.table,'unhinged');assert.deepEqual(s.laws,[]);assert.equal(s.mode,null);});
test('tr Unhinged: a law card becomes a law; higher rarity replaces, a tie replaces, lower plays once',()=>{
 let s=move(start({table:'unhinged'}),52,44,'boots');assert.deepEqual(s.laws,['boots']);
 assert.deepEqual(lawFate(s,'compass'),{law:true,replaces:'boots',held:'boots'});
 s=move(s,12,20);s=move(s,51,43,'leap');assert.deepEqual(s.laws,['leap'],'Rare replaces Normal');
 assert.deepEqual(lawFate(s,'retreat'),{law:true,replaces:'leap',held:'leap'});
 s=move(s,11,19,'retreat');assert.deepEqual(s.laws,['retreat'],'a tie: the newest wins');
 assert.deepEqual(lawFate(s,'boots'),{law:false,replaces:null,held:'retreat'});
 s=move(s,53,45,'boots');assert.deepEqual(s.laws,['retreat'],'Normal under a Rare law plays once');
 s=move(s,6,23);s=move(s,62,47);s=move(s,1,18);s=move(s,61,52,'slip');assert.deepEqual(s.laws,['retreat','slip'],'another slot stacks, newest last');
 assert.deepEqual(lawFate(s,'retreat'),{law:true,replaces:null,held:'retreat'},'the law itself: already in force');
 assert.deepEqual(move(s,18,28,'retreat').laws,s.laws);});
test('tr Unhinged: non-law cards never become laws; Pocket Watch, hand cards, control cards and worlds play once',()=>{
 for(const c of ['watch','post','found','pickpocket','borrow','swap']){const s=move(start({table:'unhinged'}),52,36,c);assert.deepEqual(s.laws,[],c);assert.equal(lawFate(start({table:'unhinged'}),c),null);}
 const d=resolveMove(start({table:'unhinged'}),52,36,undefined,'drummer',undefined,48);assert.deepEqual(d.laws,[]);
 const w=resolveMove(start({table:'unhinged'}),52,36,undefined,'race');assert.equal(w.mode,'race');assert.deepEqual(w.laws,[]);
 assert.equal(lawFate(start(),'boots'),null,'Full Table has no slots');
 const p=move(Object.assign(start({mode:'chaos'})),52,44,'boots');assert.deepEqual(p.laws,['boots']);const p2=move(move(p,12,20),53,45,'compass');assert.deepEqual(p2.laws,['boots','compass'],'Pandemonium still stacks');});
test('tr Unhinged: Ashen Foal as a law leaves a pawn for both sides, and holds the knight slot',()=>{
 let s=board({63:'',55:'K',52:'N',35:'p',12:'n',29:'P'});s.table='unhinged';s.laws=[];s.turn='White';
 s=move(s,52,35,'phoenix');assert.equal(s.b[52],'P');assert.deepEqual(s.laws,['phoenix']);
 const b=move(s,12,29);assert.equal(b.b[12],'p','Black knight leaves a pawn with no card');
 assert.equal(cards.phoenix[0],1,'Ashen Foal is Rare');
 assert.deepEqual(lawFate(b,'ferryman'),{law:true,replaces:'phoenix',held:'phoenix'},'a higher rarity knight law replaces Ashen Foal');
 assert.deepEqual(lawFate(b,'feint'),{law:true,replaces:'phoenix',held:'phoenix'},'a Rare knight law can replace Ashen Foal');
 let r=board({63:'',55:'K',52:'N',12:'n'});r.table='unhinged';r.laws=['relay'];assert.deepEqual(lawFate(r,'phoenix'),{law:true,replaces:'relay',held:'relay'});
 const plain=board({63:'',55:'K',52:'N',35:'p'});assert.equal(move(plain,52,35).b[52],'','no law, no pawn');});
test('tr Unhinged: Understudy and Trapdoor share the any-piece slot',()=>{const s=start({table:'unhinged'});s.laws=['understudy'];
 assert.deepEqual(lawFate(s,'tunnel'),{law:true,replaces:'understudy',held:'understudy'});s.laws=['tunnel'];assert.deepEqual(lawFate(s,'understudy'),{law:false,replaces:null,held:'tunnel'});});
test('tr Unhinged laws give check and mate for both sides',()=>{
 const s=board({0:'',4:'k',63:'',60:'K',35:'Q'});s.table='unhinged';s.laws=[];s.turn='Black';assert.ok(!threat(s,4,'Black'));s.b[35]='';s.b[19]='Q';assert.ok(!threat(s,4,'Black'));
 s.laws=['orbit'];assert.ok(threat(s,4,'Black'),'a queen gives check as a knight by law');
 const m=board({0:'',7:'k',63:'',60:'K',6:'r',14:'p',15:'p',13:'Q'});m.turn='Black';assert.equal(ending(m),'');
 m.laws=['orbit'];m.table='unhinged';assert.ok(threat(m,7,'Black'));assert.equal(ending(m),'White wins · checkmate');});
test('tr ordinary chess is unchanged under each preset (perft 3, fool\'s mate)',()=>{function count(s,d){if(!d)return 1;return s.b.reduce((n,_,i)=>n+legal(s,i).reduce((m,j)=>m+count(resolveMove(s,i,j),d-1),0),0);}
 for(const o of [{},{table:'unhinged'},{mode:'race'},{mode:'hill'},{mode:'chaos'}]){assert.equal(count(start(o),3),8902,JSON.stringify(o));
  const f=[[53,45],[12,28],[54,38],[3,39]].reduce((n,[i,j])=>resolveMove(n,i,j),start(o));assert.equal(ending(f),'Black wins · checkmate',JSON.stringify(o));}});
test('tr invariant and law bound under Unhinged and Chaos worlds (random games)',()=>{const ids=Object.keys(cards).filter(k=>cards[k][0]<5);
 for(let g=0;g<60;g++){const r=rng(g+1300),opts=[{table:'unhinged'},{mode:'duel'},{mode:'race'},{mode:'hill'},{mode:'chaos'}][g%5];let s=start(opts),last=null,run=0;
  for(let ply=0;ply<80;ply++){const seat=controller(s,s.turn);run=seat===last?run+1:1;last=seat;assert.ok(run<=2);
   const card=r()<0.3?null:ids[Math.floor(r()*ids.length)],moves=[];
   for(const c of [card,null])if(!moves.length)for(let i=0;i<64;i++)for(const j of legal(s,i,c||undefined))moves.push([i,j,c]);
   if(!moves.length)break;const [i,j,c]=moves[Math.floor(r()*moves.length)];const pl=c==='drummer'?placements(s,i,j):[];
   s=resolveMove(s,i,j,undefined,c||undefined,undefined,pl.length?pl[Math.floor(r()*pl.length)]:undefined);
   if(opts.table){assert.ok(s.laws.length<=7);assert.equal(new Set(s.laws.map(k=>SLOT[k])).size,s.laws.length,'one law per slot');}
   const prev=s.turn==='White'?'k':'K';assert.ok(!threat(s,s.b.indexOf(prev),s.turn==='White'?'Black':'White'),`${JSON.stringify(opts)} game ${g} ply ${ply}`);
   if(ending(s))break;}}});
test('tr Unhinged lastMove.law names a replaced law; other tables leave it out',()=>{let s=move(start({table:'unhinged'}),52,44,'boots');assert.deepEqual(s.lastMove.law,{replaces:null});
 s=move(s,12,20);s=move(s,51,43,'leap');assert.deepEqual(s.lastMove.law,{replaces:'boots'});s=move(s,11,19,'boots');assert.equal(s.lastMove.law,null);s=move(s,53,45);assert.equal('law' in s.lastMove,false);
 assert.equal('law' in move(start(),52,44,'boots').lastMove,false);});
// ---- Chaos activation: numbered worlds, per-turn rolls, replacement (docs/design/chaos-activation.md) ----
test('ca world numbers follow the catalogue; a d6 while there are six worlds or fewer',()=>{assert.deepEqual(WORLDS,['duel','race','hill','chaos','oblivion']);
 assert.deepEqual(WORLDS.map(worldNo),[1,2,3,4,5]);assert.equal(worldNo('boots'),0);assert.equal(DIE_SIDES,6);});
test('ca draw only draws',()=>{const deck=['boots','race'],hand=[];assert.equal(draw(deck,hand),'race');assert.deepEqual(hand,['race']);assert.equal(draw([],hand),null);});
test('ca rollWorlds: one die, the roller\'s matching dormant card wakes for good',()=>{const s=start();
 assert.equal(rollWorlds(s,['boots','post'],fixed(0)),null,'no dormant world card, no roll');assert.deepEqual(dormant(s,['hill','race','hill','boots']),['race','hill']);
 assert.deepEqual(rollWorlds(s,['race','hill'],fixed(0.7)),{die:5,sides:6,woke:null});assert.deepEqual(s.woken,[]);
 assert.deepEqual(rollWorlds(s,['race','hill'],fixed(0)),{die:1,sides:6,woke:null},'1 is Trial by Combat, which the roller does not hold');assert.deepEqual(s.woken,[]);
 const before=s.woken;assert.deepEqual(rollWorlds(s,['race','hill'],fixed(0.2)),{die:2,sides:6,woke:'race'});assert.deepEqual(s.woken,['race']);assert.notEqual(s.woken,before,'a new array');
 assert.equal(rollWorlds(s,['race','boots'],fixed(0.2)),null,'an awake id never rolls');assert.deepEqual(dormant(s,['race','hill']),['hill']);
 rollWorlds(s,['hill','duel'],fixed(0.4));assert.deepEqual(s.woken,['race','hill']);rollWorlds(s,['duel'],fixed(0));assert.deepEqual(s.woken,['duel','race','hill'],'catalogue order');
 const old={...start()};delete old.woken;assert.deepEqual(dormant(old,['race']),['race'],'a state from before woken reads as all dormant');});
test('ca cardReady: woken per id; a world replaces another but not itself',()=>{const s=start();for(const w of WORLDS)assert.equal(cardReady(s,w),false);
 s.woken=['race'];assert.equal(cardReady(s,'race'),true);assert.equal(cardReady(s,'hill'),false);s.mode='hill';assert.equal(cardReady(s,'race'),true);s.mode='race';assert.equal(cardReady(s,'race'),false);
 const old={...start()};delete old.woken;assert.equal(cardReady(old,'race'),false);});
test('ca worlds replace each other; replacing Pandemonium ends its laws',()=>{let s=board({52:'P',51:'P',50:'P'});s.woken=[...WORLDS];
 s=move(s,52,44,'hill');assert.equal(s.mode,'hill');s=move(s,0,1);s=move(s,51,43,'race');assert.equal(s.mode,'race');assert.equal(s.laws,undefined);
 s=move(s,1,0);s=move(s,50,42,'chaos');assert.equal(s.mode,'chaos');assert.deepEqual(s.laws,[]);s=move(s,0,1);s=move(s,44,45,'boots');assert.deepEqual(s.laws,['boots']);
 s=move(s,1,0);s=move(s,43,35,'duel');assert.equal(s.mode,'duel');assert.deepEqual(s.laws,[],'Pandemonium replaced: no laws');s=move(s,0,1);assert.equal(legal(s,45).includes(46),false,'Rain Boots is no longer a law');});
test('ca Unhinged slot laws survive a world change',()=>{let s=start({table:'unhinged'});s.woken=[...WORLDS];s=move(s,52,44,'boots');assert.deepEqual(s.laws,['boots']);
 s=move(s,12,20);s=move(s,51,43,'hill');assert.equal(s.mode,'hill');assert.deepEqual(s.laws,['boots']);s=move(s,11,19);s=move(s,43,35,'race');assert.equal(s.mode,'race');assert.deepEqual(s.laws,['boots']);});
test('ca a world card\'s own move follows that world (duels)',()=>{const s=board({35:'P',26:'p'});s.mode='race';assert.equal(duelOpens(s,35,26,'duel'),true);assert.equal(duelOpens(s,35,26),false);
 s.mode='duel';assert.equal(duelOpens(s,35,26),true);assert.equal(duelOpens(s,35,26,'race'),false,'Crown Run ends the duels on its own move');assert.equal(duelOpens(s,35,26,'hill'),false);});
test('ca each world wins; a replaced world no longer does',()=>{
 let s=board({63:'',14:'K'});s.mode='race';s.woken=[...WORLDS];assert.equal(ending(move(s,14,6)),'White wins · Crown Run');
 let n=move(s,14,6,'hill');assert.equal(n.mode,'hill');assert.equal(ending(n),'','Claim the Throne replaced Crown Run');
 s=board({63:'',35:'K',7:'r'});s.mode='hill';s.turn='Black';s.woken=[...WORLDS];assert.equal(ending(move(s,7,6)),'White wins · Claim the Throne');
 n=move(s,7,6,'race');assert.equal(n.mode,'race');assert.equal(ending(n),'','Crown Run replaced Claim the Throne');
 s=board({63:'',17:'K',55:'R'});s.mode='duel';s.woken=[...WORLDS];for(const w of [undefined,'race','hill','chaos','oblivion']){n=move(s,55,7,w);assert.equal(ending(n),'White wins · checkmate',String(w));}
 assert.equal(ending(move(board({63:'',17:'K',55:'R'}),55,7)),'White wins · checkmate','ordinary chess');});
test('ca ending() scans a world card under Pandemonium laws: replacing it clears them',()=>{const s=board({17:'P',11:'N',27:'N'});s.turn='Black';s.mode='chaos';s.laws=['echo'];
 assert.equal(ending(s,[]),'Draw · stalemate');assert.ok(legal(s,0,'hill').includes(9),'without the law b7 is safe');assert.equal(ending(s,['hill']),'');assert.equal(ending(s,['boots']),'Draw · stalemate');
 assert.equal(ending({...s,mode:null,table:'unhinged'},['hill']),'Draw · stalemate','Unhinged laws stay when a world is played');});

const {oblivionChance,actionRecord}=new Function(src+';return {oblivionChance,actionRecord}')();
const fearMove=(from,to,card=null)=>({t:'move',from,to,card});

test('Oblivion uses army losses, caps refusal, and keeps a resolved replay deterministic',()=>{
 const s={...board({45:'N',23:'p'}),mode:'oblivion',losses:{White:3,Black:8},loanMask:3,ep:20};
 const action=fearMove(45,30,'watch');
 assert.equal(controller(s,s.turn),'Black');
 assert.equal(oblivionChance(s,action),75);
 const n=resolveAction(s,action,{random:fixed(.2499)});
 assert.equal(n.b[45],'N');assert.equal(n.b[30],'');assert.equal(n.turn,'Black');assert.equal(n.ep,-1);assert.equal(n.loanMask,1);
 assert.equal(n.lastMove.clockBonusMs,0);assert.deepEqual(n.losses,s.losses);
 assert.deepEqual(actionRecord(s,n,action),{from:45,to:30,piece:'N',captured:'',card:null,outcome:'refused',promo:null,army:'White',seat:'Black'});
 const replay=()=>assert.fail('resolved outcomes must never reroll');
 assert.deepEqual(resolveAction(s,action,{outcome:'refused',random:replay}),n);
 assert.equal(resolveAction(s,action,{random:fixed(.25)}).b[30],'N');
 assert.equal(resolveAction(s,action,{outcome:null,random:replay}).b[30],'N');
 assert.equal(oblivionChance({...s,losses:{White:100}},action),50);
 assert.equal(oblivionChance({...s,losses:undefined},action),90);
 const threatened={...s,b:s.b.slice()};threatened.b[38]='p';
 assert.equal(oblivionChance(threatened,action),75,'a move from danger into danger still rolls');
 assert.equal(oblivionChance(s,fearMove(45,35)),100);
});

test('Oblivion uses visible legal reply captures, including public ranged effects and en passant',()=>{
 const action=fearMove(45,30);
 const pinned={...board({0:'',7:'k',23:'p',45:'N',62:'K',63:'R'}),mode:'oblivion'};
 assert.equal(oblivionChance(pinned,action),100,'a pinned pawn cannot take the knight');
 const gun={...board({0:'',14:'k',45:'N'}),mode:'oblivion',status:[{kind:'gun',at:14,owner:'Black',plies:2}]};
 assert.equal(oblivionChance(gun,action),90);
 assert.equal(oblivionChance({...gun,status:[{...gun.status[0],plies:1}]},action),100);
 const pawn=fearMove(52,36);
 const ep={...board({35:'p',52:'P'}),mode:'oblivion'};
 assert.equal(oblivionChance(ep,pawn),90,'en passant could take the pawn');
 assert.equal(oblivionChance({...ep,status:[{kind:'trap',at:36,owner:'Black',seat:'Black'}]},pawn),90);
 assert.equal(oblivionChance({...ep,status:[{kind:'sick',at:35,owner:'Black',plies:1}]},pawn),90,'future deaths are excluded');
 assert.equal(oblivionChance(ep,fearMove(52,36,'tin')),100,'a shielded pawn cannot be taken');
 assert.equal(oblivionChance({...ep,b:board({21:'d',52:'P'}).b},pawn),90,'a Dragon can burn the pawn at range');
});

test('Oblivion guarantees check escapes and moves needed after statuses tick',()=>{
 const check={...board({4:'r',53:'N',60:'K',63:''}),mode:'oblivion'};
 const action=fearMove(53,36);
 assert.ok(legal(check,53).includes(36));
 assert.equal(oblivionChance(check,action),100);
 const tick={...check,b:check.b.slice(),status:[{kind:'sick',at:52,owner:'White',plies:1}]};
 tick.b[52]='R';
 assert.equal(threat(tick,60,'White'),false);
 assert.ok(legal(tick,53).includes(36));
 assert.equal(oblivionChance(tick,action),100);
 assert.equal(resolveAction(tick,action,{random:()=>assert.fail('guaranteed moves never roll')}).b[36],'N');
});

test('Oblivion refusal ticks statuses, counts losses, and contributes the new board to repetition',()=>{
 const s={...board({0:'r',4:'k',23:'p',45:'N',56:'R',60:'K',63:''}),mode:'oblivion',rights:'Qq',
  status:[{kind:'sick',at:0,owner:'Black',plies:1},{kind:'sick',at:56,owner:'White',plies:2}]};
 const n=resolveAction(s,fearMove(45,30),{random:fixed(0)});
 assert.equal(n.b[45],'N');assert.equal(n.b[0],'');assert.equal(n.b[56],'R');assert.equal(n.rights,'Q');
 assert.equal(n.status[0].plies,1);assert.deepEqual(n.losses,{Black:1});
 const empty={White:[],Black:[]};
 const key=s=>repetitionKey({s,hands:empty,decks:empty});
 assert.notEqual(key(n),key({...n,losses:{Black:2}}));
 assert.equal(key({...n,mode:null}),key({...n,mode:null,losses:{Black:2}}));
});

test('Oblivion wakes on five, replaces Pandemonium without rolling, and counts earlier captures and sacrifices',()=>{
 const s={...board({23:'p',38:'N',52:'P',57:'N',58:'B'}),mode:'chaos',laws:['boots']};
 const n=move(s,38,23,'dragon',undefined);
 assert.deepEqual(n.losses,{Black:1,White:2});assert.equal(n.b[23],'D');
 assert.deepEqual(rollWorlds(n,['oblivion'],fixed(.7)),{die:5,sides:6,woke:'oblivion'});
 const before={...n,turn:'White',b:n.b.slice()};before.b[45]='N';before.b[23]='p';
 const woke=resolveAction(before,fearMove(45,30,'oblivion'),{random:()=>assert.fail('casting Oblivion never rolls')});
 assert.equal(woke.mode,'oblivion');assert.deepEqual(woke.laws,[]);assert.equal(woke.b[30],'N');
 assert.deepEqual(woke.losses,{Black:1,White:2});
});
// Cards v2 stage 2 (docs/design/cards-v2.md sections 1 and 2.8): the Jester rank and Changeling.
const pick=v=>()=>v;
test('cv2 Jester is rank 6, outside the ladder, and never a law',()=>{assert.equal(ranks.length,7);assert.equal(ranks[6],'Jester');
 const jesters=Object.keys(cards).filter(k=>cards[k][0]===6);assert.ok(jesters.includes('changeling'));
 for(const k of jesters){assert.ok(!LAWFUL.has(k),k+' is not lawful');assert.ok(!SLOT[k],k+' has no Unhinged slot');assert.ok(!WORLDS.includes(k));}
 assert.deepEqual(cards.changeling,[6,'Changeling','Make a normal move, then a random piece of yours and one of theirs swap places. No kings.']);
 assert.equal(cards.changeling[2].length,89);
 let s=board({52:'P',15:'n'});s.mode='chaos';s.laws=[];assert.deepEqual(resolveMove(s,52,44,undefined,'changeling').laws,[],'Pandemonium never adds it');
 s=board({52:'P',15:'n'});s.table='unhinged';s.laws=[];assert.equal(lawFate(s,'changeling'),null);assert.deepEqual(resolveMove(s,52,44,undefined,'changeling').laws,[],'Unhinged never slots it');
 assert.ok(cardReady(start(),'changeling'));});
test('cv2 changeling: a swap effect for the moving army; the board itself waits for applyEffects',()=>{const s=board({52:'P',15:'n'});
 const n=move(s,52,44,'changeling');assert.deepEqual(n.lastMove.effects,[{kind:'trade',army:'White'}]);assert.equal(n.b[44],'P');assert.equal(n.b[15],'n');
 assert.deepEqual(resolveMove(s,52,44).lastMove.effects,[]);});
test('cv2 changeling: pairs skip kings, pawns onto end ranks and swaps that expose the mover\'s king',()=>{
 // K h1, B g1 shields it from the g8 rook; a black pawn on h2. After e2-e3: (e3,g8) pawn to rank 8, (b1,h2) and (g1,h2) pawn to rank 1,
 // (g1,g8) puts the rook beside the king: none allowed. Left: e3<->h2 and b1<->g8 (the g1 bishop still blocks rank 1).
 const s=board({52:'P',57:'N',62:'B',6:'r',55:'p'});const n=move(s,52,44,'changeling');assert.deepEqual(swapPairs(n,'White'),[[44,55],[57,6]]);
 const m={s:n,hands:{White:[],Black:[]},decks:{White:[],Black:[]},used:{White:['changeling'],Black:[]}};
 assert.deepEqual(applyEffects(m,'White',n.lastMove.effects,pick(0.99)),[{kind:'trade',seat:'White',army:'White',a:57,b:6}]);
 assert.equal(m.s.b[57],'r');assert.equal(m.s.b[6],'N');assert.ok(!threat(m.s,63,'White'));
 const k=move(s,52,44,'changeling');applyEffects({...m,s:k},'White',k.lastMove.effects,pick(0));assert.equal(k.b[55],'P');assert.equal(k.b[44],'p');});
test('cv2 changeling: playable only with a move that has a safe pair',()=>{
 let s=board({52:'P',6:'r'});assert.ok(legal(s,52).includes(44));assert.deepEqual(legal(s,52,'changeling'),[],'the only pair puts a pawn on rank 8');
 s=board({52:'P',57:'N',6:'r'});assert.deepEqual(legal(s,52,'changeling'),[],'b1<->g8 opens rank 1 to the rook');
 s=board({52:'P',57:'N',62:'B',6:'r'});assert.ok(legal(s,52,'changeling').includes(44));});
test('cv2 changeling: the move must be legal on its own; a swap never rescues the king',()=>{
 const s=board({63:'',55:'K',39:'R',7:'r'});assert.ok(!legal(s,39).includes(32),'the h4 rook is pinned');
 const n=resolveMove(s,39,32,undefined,'changeling');assert.ok(threat(n,55,'White'));assert.ok(swapPairs(n,'White').length>0,'a rescuing pair would exist');
 assert.ok(!legal(s,39,'changeling').includes(32));});
test('cv2 changeling: the swap may mate, and ending() runs after the effects',()=>{
 const s=board({63:'K',47:'R',8:'p',9:'p',4:'n'});const n=move(s,63,55,'changeling');assert.deepEqual(swapPairs(n,'White'),[[47,4],[47,8],[47,9]]);
 assert.equal(ending(n),'');applyEffects({s:n,hands:{White:[],Black:[]},decks:{White:[],Black:[]},used:{White:[],Black:[]}},'White',n.lastMove.effects,pick(0));
 assert.equal(n.b[4],'R');assert.equal(n.b[47],'n');assert.equal(ending(n),'White wins · checkmate');});
test('cv2 changeling: a swapped corner rook loses its castling right; a swapped double-step pawn ends en passant',()=>{
 const seat=n=>({s:n,hands:{White:[],Black:[]},decks:{White:[],Black:[]},used:{White:[],Black:[]}});
 let s=board({63:'',60:'K',56:'R',55:'P',15:'n'});s.rights='Q';let n=move(s,55,47,'changeling');assert.deepEqual(swapPairs(n,'White'),[[47,15],[56,15]]);
 applyEffects(seat(n),'White',n.lastMove.effects,pick(0.99));assert.equal(n.b[56],'n');assert.equal(n.rights,'');
 n=move(s,55,47,'changeling');applyEffects(seat(n),'White',n.lastMove.effects,pick(0));assert.equal(n.rights,'Q');
 s=board({52:'P',15:'n'});n=move(s,52,36,'changeling');assert.equal(n.ep,44);applyEffects(seat(n),'White',n.lastMove.effects,pick(0));assert.equal(n.b[15],'P');assert.equal(n.ep,-1);});
test('cv2 changeling: a defended duel swaps from the board after the repel, or nothing when no pair is left',()=>{
 const s=board({35:'P',26:'p',23:'n'});s.mode='duel';assert.ok(legal(s,35,'changeling').includes(26));assert.equal(duelOpens(s,35,26,'changeling'),true);
 const n=resolveMove(s,35,26,undefined,'changeling','defended');assert.equal(n.b[35],'');
 assert.deepEqual(applyEffects({s:n,hands:{White:[],Black:[]},decks:{White:[],Black:[]},used:{White:[],Black:[]}},'White',n.lastMove.effects,pick(0)),[{kind:'trade',seat:'White',army:'White',a:null,b:null}]);});
test('cv2 changeling: never adds a move, so the mate scan skips it (ordinary chess unchanged)',()=>{const s=start();
 for(let i=0;i<64;i++)for(const j of legal(s,i,'changeling'))assert.ok(legal(s,i).includes(j));
 const mate=board({54:'P',55:'P',56:'r'});assert.equal(ending(mate,['changeling']),'Black wins · checkmate');
 const m=randomAction(board({52:'P',15:'n'}),pick(0),['changeling']);assert.equal(m.card,null,'a timeout plays no card while a plain move exists');});
test('cv2 changeling under a Treaty: the moving army trades, the seat that played it is the other one',()=>{const s=board({52:'P',15:'n'});s.swapped=true;
 assert.equal(controller(s,'White'),'Black');const n=move(s,52,44,'changeling');assert.deepEqual(n.lastMove.effects,[{kind:'trade',army:'White'}]);
 const r=applyEffects({s:n,hands:{White:[],Black:[]},decks:{White:[],Black:[]},used:{White:[],Black:['changeling']}},'Black',n.lastMove.effects,pick(0));
 assert.deepEqual(r,[{kind:'trade',seat:'Black',army:'White',a:44,b:15}]);assert.equal(n.b[15],'P');assert.equal(n.b[44],'n');assert.ok(!threat(n,63,'White'));});
test('a two-square jump that promotes sets no en passant square (Leap Year onto the end rank)',()=>{
 for(const law of [false,true]){const s=board({45:'p',62:'P'});s.turn='Black';if(law)s.laws=['leap'];const n=move(s,45,61,law?null:'leap');
  assert.equal(n.b[61],'q');assert.equal(n.ep,-1);assert.ok(!legal(n,62).includes(53),'no en passant onto f2 that would take the new queen');}
 const o=board({12:'p'});o.turn='Black';assert.equal(move(o,12,28).ep,20,'an ordinary double step still sets en passant');});
// ---- Cards v2 stage 3 (docs/design/cards-v2.md sections 2.1-2.7 and 7): the status layer ----
const sq=n=>'abcdefgh'.indexOf(n[0])+8*(8-Number(n[1]));
const seats=n=>({s:n,hands:{White:[],Black:[]},decks:{White:[],Black:[]},used:{White:[],Black:[]}});
const kinds=(n,at)=>(n.status||[]).filter(x=>x.at===at).map(x=>x.kind).sort();
const stat=(n,kind)=>(n.status||[]).find(x=>x.kind===kind);
const STATUS_CARDS={tin:[4,90],cloak:[2,77],duckling:[2,84],blunder:[3,84],snare:[3,92],potion:[6,90],plague:[6,91]};
test('st the seven status cards: ranks, texts within 92, never laws',()=>{
 for(const [k,[rank,len]] of Object.entries(STATUS_CARDS)){assert.ok(cards[k],k);assert.equal(cards[k][0],rank,k);assert.equal(cards[k][2].length,len,k);
  assert.ok(!LAWFUL.has(k),k);assert.ok(!SLOT[k],k);assert.ok(cardReady(start(),k),k);}
 assert.equal(cards.tin[2],'Move a pawn. It can\'t be captured for five opposing turns, or until it changes piece type.');
 assert.equal(cards.plague[2],'Infect your pawn, knight or rook and move it. Neighbours catch it; the sick die in 3 turns.');
 let s=board({52:'P'});s.mode='chaos';s.laws=[];for(const k of Object.keys(STATUS_CARDS))if(k!=='potion'&&k!=='blunder')assert.deepEqual(resolveMove(s,52,44,undefined,k,undefined,k==='snare'?40:undefined).laws,[],k);});
test('st ordinary chess never grows a status field',()=>{const r=rng(7);let s=start();
 for(let ply=0;ply<60;ply++){const moves=[];for(let i=0;i<64;i++)for(const j of legal(s,i))moves.push([i,j]);if(!moves.length)break;
  const [i,j]=moves[Math.floor(r()*moves.length)];s=resolveMove(s,i,j);assert.ok(!('status' in s),'ply '+ply);}});
test('st each card moves only its own pieces (and Blunderbuss never castles)',()=>{
 const s=board({63:'R',60:'K',56:'R',52:'P',57:'N',58:'B',59:'Q'});s.rights='K';
 for(const i of [56,57,58,59,60])assert.deepEqual(legal(s,i,'tin'),[]);
 assert.ok(legal(s,52,'tin').length&&legal(s,58,'cloak').length);assert.deepEqual(legal(s,60,'cloak'),[]);
 assert.deepEqual(legal(s,57,'duckling'),[]);assert.ok(legal(s,52,'duckling').length);
 assert.deepEqual(legal(s,52,'blunder'),[]);assert.ok(legal(s,60).includes(62),'castling exists');assert.ok(!legal(s,60,'blunder').includes(62));assert.ok(legal(s,60,'blunder').includes(61));
 assert.deepEqual(legal(s,52,'potion'),[]);assert.ok(legal(s,59,'potion').length);
 for(const i of [58,59,60])assert.deepEqual(legal(s,i,'plague'),[]);for(const i of [52,56,57])assert.ok(legal(s,i,'plague').length);
 for(const i of [52,57,58,59,60])assert.deepEqual(legal(s,i,'snare'),legal(s,i));});
// 2.1 Tin Soldier
test('st tin soldier: the pawn is protected for exactly five opposing turns',()=>{
 let s=move(board({[sq('e2')]:'P',[sq('e8')]:'r'}),sq('e2'),sq('e4'),'tin');
 for(let turn=0;turn<5;turn++){
  assert.deepEqual(stat(s,'shield'),{kind:'shield',at:sq('e4'),owner:'White',plies:9-2*turn});
  assert.ok(!legal(s,sq('e8')).includes(sq('e4')));
  s=turn%2?move(move(s,1,0),62,63):move(move(s,0,1),63,62);
 }
 assert.equal(stat(s,'shield'),undefined);assert.ok(legal(s,sq('e8')).includes(sq('e4')));});
test('st tin soldier: the shield travels with its piece, still blocks and gives check, and stops en passant and laws',()=>{
 let s=board({[sq('e2')]:'P',[sq('d4')]:'p'});s=move(s,sq('e2'),sq('e4'),'tin');assert.equal(s.ep,sq('e3'));assert.ok(!legal(s,sq('d4')).includes(sq('e3')),'no en passant on a shielded pawn');
 const n=board({[sq('c3')]:'P',[sq('e5')]:'n'});n.turn='Black';n.status=[{kind:'shield',at:sq('c3'),owner:'White',plies:3}];n.laws=['echo'];
 assert.ok(!legal(n,sq('e5')).includes(sq('c3')),'not even by a law');
 const m=move(move(s,0,1),sq('e4'),sq('e5'));assert.equal(stat(m,'shield').at,sq('e5'));
 const k=move(board({[sq('b6')]:'P'}),sq('b6'),sq('b7'),'tin');assert.ok(threat(k,0,'Black'),'a shielded pawn still gives check');});
test('st tin soldier: an unsupported checking queen has no shield',()=>{
 const s=board({0:'',4:'k',19:'Q'});assert.deepEqual(legal(s,19,'tin'),[]);
 const n=move(s,19,12);assert.ok(legal(n,4).includes(12));assert.equal(ending(n),'');});
test('st tin soldier: promotion and Ugly Duckling transformation end the shield',()=>{
 const s=board({0:'',4:'k',8:'P'});
 for(const card of [null,'tin']){
  s.status=card?[]:[{kind:'shield',at:8,owner:'White',plies:5}];
  const n=move(s,8,0,card,'q');assert.equal(n.b[0],'Q');assert.equal(stat(n,'shield'),undefined);
 }
 const g=board({[sq('d4')]:'P',[sq('e5')]:'p'});
 g.status=[{kind:'shield',at:sq('d4'),owner:'White',plies:5},{kind:'cygnet',at:sq('d4'),owner:'White',n:1}];
 const n=move(g,sq('d4'),sq('e5'));
 assert.ok(n.lastMove.effects.some(e=>e.kind==='grow'&&e.at===sq('e5')));assert.equal(stat(n,'shield'),undefined);});
test('st tin soldier: no duel against a shielded piece (it has no capture to open one)',()=>{const s=board({[sq('e4')]:'P',[sq('d5')]:'p'});s.mode='duel';s.turn='White';
 s.status=[{kind:'shield',at:sq('d5'),owner:'Black',plies:3}];assert.ok(!legal(s,sq('e4')).includes(sq('d5')));});
// 2.2 Red Cloak
test('st red cloak: next turn the opponent must capture it if a plain move can, with any piece or card',()=>{
 let s=board({[sq('d3')]:'B',[sq('c7')]:'n',[sq('h7')]:'p'});s=move(s,sq('d3'),sq('b5'),'cloak');assert.deepEqual(stat(s,'taunt'),{kind:'taunt',at:sq('b5'),owner:'White',plies:1});
 assert.deepEqual(legal(s,sq('c7')),[sq('b5')]);assert.deepEqual(legal(s,0),[]);assert.deepEqual(legal(s,sq('h7')),[]);assert.deepEqual(legal(s,sq('h7'),'leap'),[]);
 assert.equal(ending(s),'');const n=move(s,sq('c7'),sq('b5'));assert.equal(n.status.length,0);assert.ok(legal(move(n,63,62),sq('h7')).length);});
test('st red cloak: escaping check comes first; with no legal capture every legal move stands',()=>{
 const s=board({[sq('b5')]:'B',[sq('c7')]:'n',[sq('h8')]:'R'});s.turn='Black';s.status=[{kind:'taunt',at:sq('b5'),owner:'White',plies:1}];
 assert.ok(threat(s,0,'Black'));assert.ok(!legal(s,sq('c7')).includes(sq('b5')));assert.ok(legal(s,sq('c7')).includes(sq('e8')),'the block');assert.ok(legal(s,0).length);});
test('st red cloak: a capture only a card can make does not force',()=>{
 const s=board({[sq('d4')]:'B',[sq('f6')]:'p',[sq('a7')]:'p'});s.turn='Black';s.status=[{kind:'taunt',at:sq('d4'),owner:'White',plies:1}];
 assert.ok(legal(s,sq('a7')).length,'no plain capture, nothing forced');assert.ok(legal(s,sq('f6'),'lance').includes(sq('d4')));});
// 2.3 Ugly Duckling
test('st ugly duckling: two captures grow the pawn into a random piece; the card\'s own capture counts',()=>{
 let s=board({[sq('e4')]:'P',[sq('d5')]:'p',[sq('c6')]:'p'});s=move(s,sq('e4'),sq('d5'),'duckling');
 assert.deepEqual(stat(s,'cygnet'),{kind:'cygnet',at:sq('d5'),owner:'White',n:1});assert.deepEqual(s.lastMove.effects,[]);
 s=move(s,0,1);s=move(s,sq('d5'),sq('c6'));assert.equal(stat(s,'cygnet'),undefined);assert.deepEqual(s.lastMove.effects,[{kind:'grow',at:sq('c6')}]);
 assert.equal(s.b[sq('c6')],'P','the board waits for applyEffects');
 const r=applyEffects(seats(s),'White',s.lastMove.effects,pick(0.99));assert.deepEqual(r,[{kind:'grow',seat:'White',at:sq('c6'),piece:'Q'}]);assert.equal(s.b[sq('c6')],'Q');
 const q=move(board({[sq('e4')]:'P',[sq('d5')]:'p',[sq('c6')]:'p'}),sq('e4'),sq('e5'),'duckling');assert.equal(stat(q,'cygnet').n,0);
 for(const [v,p] of [[0,'N'],[0.3,'B'],[0.6,'R']]){const t=board({[sq('c6')]:'P'});t.lastMove={effects:[]};applyEffects(seats(t),'White',[{kind:'grow',at:sq('c6')}],pick(v));assert.equal(t.b[sq('c6')],p);}});
test('st ugly duckling: a normal promotion ends it first',()=>{const s=board({[sq('b7')]:'P',[sq('c8')]:'r'});s.status=[{kind:'cygnet',at:sq('b7'),owner:'White',n:1}];
 const n=move(s,sq('b7'),sq('c8'),null,'q');assert.equal(n.b[sq('c8')],'Q');assert.equal(stat(n,'cygnet'),undefined);assert.deepEqual(n.lastMove.effects,[]);});
test('st ugly duckling: a repelled duckling dies with its mark',()=>{const s=board({[sq('e4')]:'P',[sq('d5')]:'p'});s.mode='duel';s.status=[{kind:'cygnet',at:sq('e4'),owner:'White',n:1}];
 const n=resolveMove(s,sq('e4'),sq('d5'),undefined,undefined,'defended');assert.equal(n.b[sq('e4')],'');assert.equal(n.status.length,0);});
// 2.4 Blunderbuss
test('st blunderbuss: the king captures two squares away in a line over an empty square, for 5 turns',()=>{
 let s=board({63:'',60:'K'});s=move(s,60,59,'blunder');assert.deepEqual(stat(s,'gun'),{kind:'gun',at:59,owner:'White',plies:8});
 s.b[sq('d3')]='n';s.b[sq('b3')]='p';s=move(s,0,1);assert.ok(legal(s,59).includes(sq('d3')));assert.ok(legal(s,59).includes(sq('b3')));
 s.b[sq('d2')]='P';assert.ok(!legal(s,59).includes(sq('d3')),'the square between must be empty');s.b[sq('d2')]='';
});
test('st blunderbuss: the reach is an attack (it guards squares and gives check) and ends after the owner\'s fifth move',()=>{
 const s=board({63:'',[sq('d1')]:'K',0:'',[sq('d3')]:'k'});s.turn='Black';s.status=[{kind:'gun',at:sq('d1'),owner:'White',plies:7}];
 assert.ok(threat(s,sq('d3'),'Black'),'two away with an empty middle is check');assert.ok(threat(s,sq('b3'),'Black'));
 s.b[sq('d2')]='p';assert.ok(!threat(s,sq('d3'),'Black'));
 let n=board({63:'',[sq('e1')]:'K'});const line=[['e1','e2','blunder'],['a8','b8'],['e2','e1'],['b8','a8'],['e1','e2'],['a8','b8'],['e2','e1'],['b8','a8'],['e1','e2']];
 line.forEach(([a,b,c],k)=>{n=move(n,sq(a),sq(b),c);if(k<8)assert.ok(stat(n,'gun'),'after ply '+(k+1));});assert.equal(stat(n,'gun'),undefined,'gone after the fifth own move');});
test('st blunderbuss: never shoots a king, never into check; the king stays and the target is removed',()=>{const s=board({63:'',[sq('d1')]:'K',[sq('d3')]:'n',[sq('h3')]:'r'});s.status=[{kind:'gun',at:sq('d1'),owner:'White',plies:5}];
 assert.ok(legal(s,sq('d1')).includes(sq('d3')),'the king does not move onto the rook\'s rank');const n=move(s,sq('d1'),sq('d3'));assert.equal(n.b[sq('d3')],'');assert.equal(n.b[sq('d1')],'K');assert.equal(stat(n,'gun').at,sq('d1'));
 const p=board({63:'',[sq('d1')]:'K',[sq('d3')]:'n',[sq('d8')]:'r'});p.status=[{kind:'gun',at:sq('d1'),owner:'White',plies:5}];assert.ok(!legal(p,sq('d1')).includes(sq('d3')),'the knight shields the king from the d8 rook');
 const k=board({63:'',[sq('d1')]:'K',0:'',[sq('d3')]:'k'});k.status=[{kind:'gun',at:sq('d1'),owner:'White',plies:5}];assert.ok(!legal(k,sq('d1')).includes(sq('d3')),'never a king');});
test('Blunderbuss equips and shoots the checking rook on the same ply', () => {
 const from=sq('a1'),to=sq('a3'),action={t:'move',from,to,card:'blunder',promo:null,place:null};
 const s=board({0:'',63:'',[from]:'K',[to]:'r',[sq('c2')]:'b',[sq('c3')]:'k'});
 s.mode='duel';
 assert.equal(ending(s),'Black wins · checkmate');
 assert.equal(ending(s,['blunder']),'');
 assert.deepEqual(randomAction(s,()=>0,['blunder']),action);
 assert.ok(actionLegal(s,action,['blunder']));
 assert.equal(duelOpens(s,from,to,'blunder'),false);
 const n=resolveAction(s,action);
 assert.equal(n.b[from],'K');
 assert.equal(n.b[to],'');
 assert.deepEqual(stat(n,'gun'),{kind:'gun',at:from,owner:'White',plies:8});
 assert.deepEqual(n.lastMove.effects,[{kind:'shot',at:to,piece:'r'}]);
 assert.deepEqual(actionScore(s,n,action),{gain:5,scorer:'White'});
 s.b[sq('h1')]='r';
 assert.equal(actionLegal(s,action,['blunder']),false,'the shot must clear every check');
 s.b[sq('h1')]='';
 s.b[to]='n';
 assert.equal(actionLegal(s,action,['blunder']),false,'the cast shoots only a checker');
});
// 2.5 Snare
test('st snare: a normal move, then a hidden snare on an empty square of your half',()=>{const s=board({52:'P'});
 const p=picks(s,52,44,undefined,'snare');assert.ok(p.includes(sq('a3')));assert.ok(!p.includes(44));assert.ok(p.every(q=>q>=32));assert.ok(!p.includes(63));
 const n=resolveMove(s,52,44,undefined,'snare',undefined,sq('a3'));assert.deepEqual(stat(n,'trap'),{kind:'trap',at:sq('a3'),owner:'White',seat:'White'});
 assert.deepEqual(n.lastMove.effects,[{kind:'trap',at:sq('a3')}]);
 const m={...n,turn:'White',b:n.b.slice()};m.b[sq('d2')]='P';assert.ok(!picks(m,sq('d2'),sq('d3'),undefined,'snare').includes(sq('a3')),'not on an own snare');});
test('st snare: an enemy non-king ending on it dies; its capture stands; own pieces are safe',()=>{
 let s=board({[sq('b5')]:'n',[sq('a3')]:'P'});s.turn='Black';s.status=[{kind:'trap',at:sq('a3'),owner:'White',seat:'White'}];
 const before=legal(s,sq('b5'));const n=move(s,sq('b5'),sq('a3'));assert.equal(n.b[sq('a3')],'');assert.equal(n.lastMove.captured,'P');assert.equal(stat(n,'trap'),undefined);
 assert.deepEqual(n.lastMove.effects,[{kind:'spring',at:sq('a3'),piece:'n',result:'sprung',by:'White'}]);
 delete s.status;assert.deepEqual(legal(s,sq('b5')),before,'legal() never reads snares');
 const o=board({[sq('b1')]:'N'});o.status=[{kind:'trap',at:sq('a3'),owner:'White',seat:'White'}];const k=move(o,sq('b1'),sq('a3'));assert.equal(k.b[sq('a3')],'N');assert.ok(stat(k,'trap'));});
test('st snare: an enemy king clears it; it holds when springing would expose the mover\'s king',()=>{
 let s=board({0:'',[sq('d4')]:'k'});s.turn='Black';s.status=[{kind:'trap',at:sq('d3'),owner:'White',seat:'White'}];
 let n=move(s,sq('d4'),sq('d3'));assert.equal(n.b[sq('d3')],'k');assert.equal(stat(n,'trap'),undefined);assert.deepEqual(n.lastMove.effects,[{kind:'spring',at:sq('d3'),piece:'k',result:'cleared',by:'White'}]);
 s=board({0:'',[sq('e6')]:'k',[sq('e1')]:'R',[sq('c5')]:'n'});s.turn='Black';s.status=[{kind:'trap',at:sq('e4'),owner:'White',seat:'White'}];
 n=move(s,sq('c5'),sq('e4'));assert.equal(n.b[sq('e4')],'n');assert.ok(stat(n,'trap'));assert.deepEqual(n.lastMove.effects,[{kind:'spring',at:sq('e4'),piece:'n',result:'held',by:'White'}]);});
// 2.6 Love Potion
test('st love potion: the queen charms an adjacent enemy (not king or queen) by your pick',()=>{
 const s=board({[sq('d1')]:'Q',[sq('e5')]:'n',[sq('c5')]:'q',[sq('c4')]:'p'});
 assert.deepEqual(picks(s,sq('d1'),sq('d4'),undefined,'potion').sort((a,b)=>a-b),[sq('e5'),sq('c4')].sort((a,b)=>a-b));
 const n=move(s,sq('d1'),sq('d4'),'potion',undefined,undefined);assert.equal(n.b[sq('e5')],'n','no pick, no conversion (legal() simulation)');
 const m=resolveMove(s,sq('d1'),sq('d4'),undefined,'potion',undefined,sq('e5'));assert.equal(m.b[sq('e5')],'N');
 assert.equal(m.losses,undefined,'a conversion is not a permanent loss');
 assert.deepEqual(stat(m,'charm'),{kind:'charm',at:sq('d4'),owner:'White',plies:8});assert.deepEqual(stat(m,'follower'),{kind:'follower',at:sq('e5'),owner:'White',plies:8});
 assert.deepEqual(m.lastMove.effects,[{kind:'convert',at:sq('e5'),piece:'N'}]);
 assert.deepEqual(picks(board({[sq('d1')]:'Q',[sq('e5')]:'n'}),sq('d1'),sq('d4')),[],'no charm, no pick');});
test('st love potion: a check while charmed defects her and every follower; illegal if that exposes your king',()=>{
 const s=board({[sq('d4')]:'Q',[sq('e5')]:'N'});s.status=[{kind:'charm',at:sq('d4'),owner:'White',plies:6},{kind:'follower',at:sq('e5'),owner:'White',plies:6}];
 assert.deepEqual(picks(s,sq('d4'),sq('a4')),[],'a checking move has no pick');const n=move(s,sq('d4'),sq('a4'));
 assert.equal(n.b[sq('a4')],'q');assert.equal(n.b[sq('e5')],'n');assert.equal(stat(n,'charm'),undefined);assert.equal(stat(n,'follower'),undefined);
 assert.deepEqual(n.lastMove.effects,[{kind:'defect',at:[sq('a4'),sq('e5')]}]);
 assert.equal(n.losses,undefined,'defection is not a permanent loss');
 const t={...s,b:s.b.slice()};t.b[63]='';t.b[sq('d1')]='K';assert.ok(!legal(t,sq('d4')).includes(sq('a4')),'the defected queen would check d1');
 const d=board({[sq('d4')]:'Q',[sq('d2')]:'R',[sq('d8')]:''});d.b[0]='';d.b[sq('d8')]='k';d.status=[{kind:'charm',at:sq('d4'),owner:'White',plies:6}];
 const r=move(d,sq('d4'),sq('a4'));assert.equal(r.b[sq('a4')],'Q','a discovered check by another piece is not hers');});
test('st love potion: followers stay converted after the charm ends',()=>{const s=board({[sq('d4')]:'Q',[sq('e5')]:'N'});
 s.status=[{kind:'charm',at:sq('d4'),owner:'White',plies:1},{kind:'follower',at:sq('e5'),owner:'White',plies:1}];const n=move(s,sq('d4'),sq('d3'));
 assert.equal(n.b[sq('e5')],'N');assert.equal((n.status||[]).length,0);});
test('Love Potion permits the queen to save the checked king with a legal conversion', () => {
 const from=sq('d6'),to=sq('f4'),checker=sq('g4'),other=sq('e4');
 const s=board({63:'',[sq('f2')]:'K',[from]:'Q',[checker]:'n',[other]:'p',[sq('g3')]:'d'});
 const action={t:'move',from,to,card:'potion',place:checker,promo:null};
 assert.ok(threat(s,sq('f2'),'White'));
 assert.deepEqual(picks(s,from,to,undefined,'potion'),[checker]);
 assert.ok(actionLegal(s,action,['potion']));
 assert.ok(!actionLegal(s,{...action,place:other},['potion']));
 assert.ok(!actionLegal(s,{...action,place:null},['potion']));
 assert.equal(resolveAction(s,action).b[checker],'N');
 s.status=[{kind:'charm',at:from,owner:'White',plies:2}];
 assert.ok(actionLegal(s,{...action,card:null}));
 s.b[checker]='';
 assert.ok(!picks(s,from,to).includes(sq('g3')),'Dragons are immune even when adjacent');
});
test('the end check sees an escape that needs a fresh Love Potion', () => {
 const s=board({0:'',63:'',[sq('a1')]:'K',[sq('c3')]:'k',[sq('c2')]:'n',
  [sq('c4')]:'b',[sq('b8')]:'r',[sq('f3')]:'Q'});
 assert.equal(ending(s),'Black wins · checkmate');
 assert.equal(ending(s,['potion']),'');
 assert.ok([...legalActions(s,['potion'])].some(a=>a.from===sq('f3')&&a.to===sq('d1')&&a.place===sq('c2')));
});
test('an adjacent king makes the charmed queen and her followers defect before checking safety', () => {
 const from=sq('d4'),to=sq('d5'),queen=sq('d6'),follower=sq('b7');
 const s=board({0:'',63:'',[from]:'K',[queen]:'q',[follower]:'n',[sq('h8')]:'k'});
 s.status=[{kind:'charm',at:queen,owner:'Black',plies:1},{kind:'follower',at:follower,owner:'Black',plies:1}];
 const n=move(s,from,to);
 assert.equal(n.b[to],'K');
 assert.equal(n.b[queen],'Q');
 assert.equal(n.b[follower],'N');
 assert.deepEqual(n.status,[]);
 assert.deepEqual(n.lastMove.effects,[{kind:'defect',at:[queen,follower]}]);
 s.b[sq('h5')]='r';
 assert.ok(!legal(s,from).includes(to),'a rook that still attacks the destination makes the move illegal');
});
// 2.7 Plague Rat
test('st plague rat: the carrier moves, neighbours of both sides catch it, the holy are immune, the sick die 6 plies later',()=>{
 let s=board({[sq('b1')]:'N',[sq('d4')]:'p',[sq('b2')]:'P',[sq('d2')]:'B'});s=move(s,sq('b1'),sq('c3'),'plague');
 for(const q of ['c3','d4','b2'])assert.deepEqual(kinds(s,sq(q)),['sick'],q);assert.deepEqual(kinds(s,sq('d2')),[],'bishops are immune');
 assert.equal(s.status.find(x=>x.at===sq('d4')).plies,6);
 const line=[['a8','b8'],['h1','g1'],['b8','a8'],['g1','h1'],['a8','b8']];line.forEach(([a,b])=>{s=move(s,sq(a),sq(b));assert.ok(s.b[sq('c3')],'alive');});
 s=move(s,sq('h1'),sq('g1'));for(const q of ['c3','d4','b2'])assert.equal(s.b[sq(q)],'',q+' died');assert.equal(s.lastMove.captured,'');
 assert.deepEqual(s.lastMove.effects.filter(e=>e.kind==='die').map(e=>e.at).sort((a,b)=>a-b),[sq('d4'),sq('b2'),sq('c3')].sort((a,b)=>a-b));});
test('st plague rat: a due death that would expose the mover\'s king makes the move illegal',()=>{
 const s=board({[sq('h4')]:'N',[sq('h8')]:'r',[sq('a2')]:'P'});s.b[0]='';s.b[sq('a8')]='';s.b[sq('b8')]='k';s.status=[{kind:'sick',at:sq('h4'),owner:'White',plies:1}];
 assert.deepEqual(legal(s,sq('a2')),[]);assert.ok(legal(s,63).includes(sq('g1')));assert.equal(ending(s),'');});
test('st plague rat: a carrier that promotes is cured',()=>{const s=board({[sq('b7')]:'P'});s.status=[{kind:'sick',at:sq('b7'),owner:'White',plies:4}];
 const n=move(s,sq('b7'),sq('b8'),null,'q');assert.equal((n.status||[]).length,0);});
// Shared: travel and invariants
test('st statuses travel with castling rooks, Understudy and Changeling, and vanish with a captured piece',()=>{
 let s=board({63:'',60:'K',63:'R'});s.rights='K';s.status=[{kind:'shield',at:63,owner:'White',plies:3}];assert.equal(move(s,60,62).status[0].at,61);
 s=board({[sq('d4')]:'N',[sq('e4')]:'B'});s.status=[{kind:'sick',at:sq('d4'),owner:'White',plies:4}];const u=move(s,sq('d4'),sq('e4'),'understudy');assert.equal(stat(u,'sick').at,sq('e4'));
 s=board({52:'P',15:'n'});s.status=[{kind:'shield',at:15,owner:'Black',plies:3}];const n=move(s,52,44,'changeling');applyEffects(seats(n),'White',n.lastMove.effects,pick(0));assert.equal(stat(n,'shield').at,44);
 s=board({[sq('e4')]:'P',[sq('d5')]:'p'});s.status=[{kind:'cygnet',at:sq('d5'),owner:'Black',n:0}];
 assert.equal((move(s,sq('e4'),sq('d5')).status||[]).length,0);});
test('st invariant: random games with status cards never leave the mover\'s king in check; every piece status sits on a piece',()=>{
 const ids=[...Object.keys(STATUS_CARDS),'changeling','understudy','leap',null,null];
 for(let g=0;g<120;g++){const r=rng(g+11);let s=start();if(g%3===1){s.mode='duel';}
  for(let ply=0;ply<70;ply++){const want=ids[Math.floor(r()*ids.length)],moves=[];for(const c of [want,null])if(!moves.length)for(let i=0;i<64;i++)for(const j of legal(s,i,c||undefined))moves.push([i,j,c]);
   if(!moves.length)break;const [i,j,c]=moves[Math.floor(r()*moves.length)],promo=isPawnSq(s,i)&&(j<8||j>55)?'q':undefined,p=picks(s,i,j,promo,c||undefined);
   const mover=s.turn,n=resolveMove(s,i,j,promo,c||undefined,undefined,p.length?p[Math.floor(r()*p.length)]:undefined);applyEffects(seats(n),'White',n.lastMove.effects,r);
   assert.ok(!threat(n,n.b.indexOf(mover==='White'?'K':'k'),mover),`game ${g} ply ${ply}: ${c} left the king in check`);
   for(const x of n.status||[]){if(x.kind==='trap'){assert.ok(x.at>=0&&x.at<64);continue;}assert.ok(n.b[x.at],`game ${g} ply ${ply}: ${x.kind} on an empty square`);}
   s=n;}}});
const isPawnSq=(s,i)=>s.b[i].toLowerCase()==='p';
// Review fixes (Opus high review of stage 3)
test('st review: Drummer Boy never offers a square that a plague death leaves the king exposed by, or that is taken when it is placed',()=>{
 const s=board({0:'',[sq('e8')]:'k',[sq('e7')]:'p',[sq('e1')]:'R',[sq('b8')]:'n'});s.turn='Black';s.status=[{kind:'sick',at:sq('e7'),owner:'Black',plies:1}];
 assert.deepEqual(legal(s,sq('b8'),'drummer'),[]);
 for(let i=0;i<64;i++)for(const j of legal(s,i,'drummer'))for(const q of placements(s,i,j)){const n=resolveMove(s,i,j,undefined,'drummer',undefined,q);assert.ok(!threat(n,n.b.indexOf('k'),'Black'));}});
test('st review: an own snare never springs on your own queen after she defects',()=>{
 const s=board({0:'',63:'',[sq('a1')]:'K',[sq('h8')]:'k',[sq('d4')]:'Q'});s.status=[{kind:'charm',at:sq('d4'),owner:'White',plies:5},{kind:'trap',at:sq('b2'),owner:'White',seat:'White'}];
 assert.ok(!legal(s,sq('d4')).includes(sq('b2')),'the defected queen would check a1');
 const t={...s,status:[s.status[0]]};assert.ok(!legal(t,sq('d4')).includes(sq('b2')));});
test('st review: legality never depends on a snare the mover\'s seat cannot see (Changeling, Snare picks under a Treaty)',()=>{
 const s=board({0:'',[sq('h8')]:'k',[sq('a3')]:'b',[sq('b2')]:'B',[sq('d4')]:'N'});s.turn='Black';s.status=[{kind:'trap',at:sq('b2'),owner:'White',seat:'White'}];
 const bare={...s};delete bare.status;assert.deepEqual(legal(s,sq('a3'),'changeling'),legal(bare,sq('a3'),'changeling'));assert.ok(legal(s,sq('a3'),'changeling').includes(sq('b2')));
 const n=resolveMove(s,sq('a3'),sq('b2'),undefined,'changeling');assert.equal(n.b[sq('b2')],'');assert.deepEqual(applyEffects(seats(n),'Black',n.lastMove.effects.filter(e=>e.kind==='trade'),pick(0)),[{kind:'trade',seat:'Black',army:'Black',a:null,b:null}]);
 const w=board({[sq('b1')]:'N'});w.swapped=true;w.status=[{kind:'trap',at:sq('a3'),owner:'White',seat:'White'}];assert.equal(controller(w,'White'),'Black');
 assert.ok(picks(w,sq('b1'),sq('c3'),undefined,'snare').includes(sq('a3')),'seat Black cannot see seat White\'s trap, so the square is offered');
 const m=resolveMove(w,sq('b1'),sq('c3'),undefined,'snare',undefined,sq('a3'));assert.deepEqual(m.status.filter(x=>x.kind==='trap').map(x=>x.seat).sort(),['Black','White']);
 const o=board({[sq('b1')]:'N'});o.status=[{kind:'trap',at:sq('a3'),owner:'White',seat:'White'}];assert.ok(!picks(o,sq('b1'),sq('c3'),undefined,'snare').includes(sq('a3')),'not on your own trap');});
test('st review: a Snare after a defended duel still offers its squares',()=>{const s=board({[sq('e4')]:'P',[sq('d5')]:'p'});s.mode='duel';
 const p=picks(s,sq('e4'),sq('d5'),undefined,'snare','defended');assert.ok(p.includes(sq('a3')));assert.ok(p.includes(sq('e4')),'the repelled pawn left e4 empty');
 const n=resolveMove(s,sq('e4'),sq('d5'),undefined,'snare','defended',sq('a3'));assert.ok(stat(n,'trap'));});
// Cards v2 stage 4: Here Be Dragons (docs/design/cards-v2.md 2.9 and 8).
const knights=extra=>board({[sq('b1')]:'N',[sq('g1')]:'N',[sq('c1')]:'B',...extra});
test('dr: Here Be Dragons is a Jester card, never a law',()=>{
 assert.deepEqual(cards.dragon,[6,'Here Be Dragons','Lose a bishop. Fuse two knights. The Dragon burns any enemy pawn. Enemy pawns get Cold Feet.']);
 assert.ok(!LAWFUL.has('dragon'));assert.equal(SLOT.dragon,undefined);});
test('dr: played on one of exactly two knights, with a bishop',()=>{const s=knights();
 assert.deepEqual(legal(s,sq('g1'),'dragon').sort((a,b)=>a-b),[sq('e2'),sq('f3'),sq('h3')].sort((a,b)=>a-b));
 assert.deepEqual(legal(s,sq('c1'),'dragon'),[],'not on a bishop');
 assert.deepEqual(legal(knights({[sq('b1')]:''}),sq('g1'),'dragon'),[],'one knight');
 assert.deepEqual(legal(knights({[sq('c1')]:''}),sq('g1'),'dragon'),[],'no bishop');
 assert.deepEqual(legal(knights({[sq('a3')]:'N'}),sq('g1'),'dragon'),[],'three knights');});
test('dr: the knight moves and becomes a Dragon; the other knight and the only bishop go',()=>{const s=knights();
 assert.deepEqual(picks(s,sq('g1'),sq('f3'),undefined,'dragon'),[],'one bishop: no pick');
 const n=move(s,sq('g1'),sq('f3'),'dragon');assert.equal(n.b[sq('f3')],'D');assert.equal(n.b[sq('b1')],'');assert.equal(n.b[sq('c1')],'');
 assert.equal(n.lastMove.captured,'');assert.deepEqual(n.lastMove.effects.find(e=>e.kind==='fuse'),{kind:'fuse',at:sq('f3'),lost:[sq('b1'),sq('c1')]});
 const t=board({[sq('b8')]:'n',[sq('g8')]:'n',[sq('f8')]:'b'});t.turn='Black';assert.equal(move(t,sq('b8'),sq('c6'),'dragon').b[sq('c6')],'d');});
test('dr: with two bishops you pick one; only bishops that keep your king safe are offered',()=>{const s=knights({[sq('f1')]:'B'});
 assert.deepEqual(picks(s,sq('g1'),sq('f3'),undefined,'dragon').sort((a,b)=>a-b),[sq('c1'),sq('f1')]);
 const n=resolveMove(s,sq('g1'),sq('f3'),undefined,'dragon',undefined,sq('f1'));assert.equal(n.b[sq('f1')],'');assert.equal(n.b[sq('c1')],'B');
 assert.deepEqual(picks(s,sq('g1'),sq('f3'),undefined,'dragon','defended'),[],'a repelled knight fuses nothing');
 const pin=board({63:'',[sq('e1')]:'K',[sq('e8')]:'r',[sq('e2')]:'B',[sq('c1')]:'B',[sq('b1')]:'N',[sq('g1')]:'N'});
 assert.deepEqual(picks(pin,sq('g1'),sq('f3'),undefined,'dragon'),[sq('c1')]);
 assert.deepEqual(legal(board({63:'',[sq('e1')]:'K',[sq('e8')]:'r',[sq('e2')]:'B',[sq('b1')]:'N',[sq('g1')]:'N'}),sq('g1'),'dragon'),[],'the only bishop shields the king');
 assert.deepEqual(legal(board({63:'',[sq('e1')]:'K',[sq('e8')]:'r',[sq('e2')]:'N',[sq('c1')]:'B',[sq('g1')]:'N'}),sq('g1'),'dragon'),[],'the other knight shields the king');});
test('dr: the Dragon jumps like a knight; knight cards do not apply to it',()=>{const s=board({[sq('d4')]:'D'});
 const jumps=['c6','e6','b5','f5','b3','f3','c2','e2'].map(sq).sort((a,b)=>a-b);assert.deepEqual(legal(s,sq('d4')).sort((a,b)=>a-b),jumps);
 for(const c of ['feint','relay','echo','ferryman'])assert.deepEqual(legal(s,sq('d4'),c).sort((a,b)=>a-b),jumps,c);
 assert.deepEqual(legal(s,sq('d4'),'tin'),[],'Tin Soldier is pawn-only');});
test('dr: the Dragon can burn an enemy pawn anywhere and stays, scoring without a duel',()=>{
 const from=sq('d4'),near=sq('e6'),far=sq('a7'),friendly=sq('e2'),rook=sq('b6');
 const s=board({[from]:'D',[near]:'p',[far]:'p',[friendly]:'P',[rook]:'r'});
 s.mode='duel';
 const targets=legal(s,from);
 assert.equal(targets.filter(at=>at===near).length,1,'the knight-range pawn appears once');
 assert.ok(targets.includes(far)&&!targets.includes(friendly)&&!targets.includes(rook));
 assert.equal(duelOpens(s,from,far),false);
 assert.equal(threat(s,sq('a8'),'Black'),false,'burn range does not give check');
 const n=move(s,from,far);
 assert.equal(n.b[from],'D');assert.equal(n.b[far],'');assert.equal(n.turn,'Black');
 assert.equal(n.lastMove.captured,'p');assert.equal(n.lastMove.credit,'White');
 assert.deepEqual(n.lastMove.effects.find(e=>e.kind==='burn'),{kind:'burn',at:far,piece:'p'});
 assert.deepEqual(actionScore(s,n,{t:'move'}),{gain:1,scorer:'White'});
 assert.ok(!legal(s,from,'cloak').some(at=>at===near||at===far),'Red Cloak moves the Dragon instead of burning');
 s.status=[{kind:'shield',at:far,owner:'Black',plies:1}];
 assert.ok(!legal(s,from).includes(far),'an active shield blocks the burn');
 const black=board({[from]:'d',[sq('b2')]:'P',[sq('h7')]:'p'});
 black.turn='Black';
 assert.ok(legal(black,from).includes(sq('b2'))&&!legal(black,from).includes(sq('h7')));
 const chk=board({63:'',[sq('e1')]:'K',[sq('d2')]:'p',[sq('a6')]:'p',[sq('c8')]:'D'});
 assert.ok(legal(chk,sq('c8')).includes(sq('d2')),'a distant burn answers a pawn check');
 assert.ok(!legal(chk,sq('c8')).includes(sq('a6')),'a distant burn must resolve check');
 const mate=board({0:'',[sq('f2')]:'k',[sq('e5')]:'b',[sq('g2')]:'p'});
 assert.equal(ending(mate),'Black wins \u00b7 checkmate');
 mate.b[sq('c8')]='D';
 assert.deepEqual([...legalActions(mate)].map(({from,to})=>[from,to]),[[sq('c8'),sq('g2')]]);
 assert.equal(ending(mate),'','the distant burn is the only check escape');
});
test('dr: until it has two scorch marks only a knight or a Dragon captures a Dragon',()=>{const at=sq('d5');
 const can=(p,from,marks)=>{const s=board({[at]:'d',[from]:p});if(marks)s.status=[{kind:'scorch',at,owner:'White',n:marks}];return legal(s,from).includes(at);};
 assert.equal(can('Q',sq('d1')),false);assert.equal(can('B',sq('a2')),false);assert.equal(can('P',sq('e4')),false);assert.equal(can('K',sq('e4')),false);
 assert.equal(can('N',sq('c3')),true);assert.equal(can('D',sq('c3')),true);
 assert.equal(can('Q',sq('d1'),1),false);assert.equal(can('Q',sq('d1'),2),true);assert.equal(can('K',sq('e4'),2),true);});
test('dr: a Dragon check is answered only by a knight capture or a king move',()=>{
 const pos=p=>{const s=board({0:'',[sq('h8')]:'k',[sq('g8')]:'r',[sq('g7')]:'p',[sq('h7')]:'p',[sq('a6')]:'r',[sq('g6')]:p});s.turn='Black';return s;};
 assert.equal(ending(pos('N')),'');assert.equal(ending(pos('D')),'White wins \u00b7 checkmate');
 const t=pos('D');t.status=[{kind:'scorch',at:sq('g6'),owner:'Black',n:2}];assert.equal(ending(t),'');});
test('dr: a rook fireball scorches an enemy Dragon through pieces; the rook stays',()=>{const a4=sq('a4'),e4=sq('e4');
 const s=board({0:'',[sq('h8')]:'k',[a4]:'R',[sq('b4')]:'p',[e4]:'d'});assert.ok(legal(s,a4).includes(e4));assert.ok(!legal(s,a4,'tiptoe').includes(e4),'never a card move');
 s.mode='duel';assert.equal(duelOpens(s,a4,e4),false);delete s.mode;
 const n=move(s,a4,e4);assert.equal(n.b[a4],'R');assert.equal(n.b[e4],'d');assert.equal(n.lastMove.captured,'');assert.equal(n.turn,'Black');
 assert.deepEqual(stat(n,'scorch'),{kind:'scorch',at:e4,owner:'White',n:1});assert.deepEqual(n.lastMove.effects.find(e=>e.kind==='scorch'),{kind:'scorch',at:e4,n:1});
 const n2=move({...n,turn:'White'},a4,e4);assert.equal(stat(n2,'scorch').n,2);
 const w2={...n2,turn:'White'};assert.ok(!legal(w2,a4).includes(e4),'two marks: no fireball, and the line is blocked');
 const clear={...w2,b:w2.b.slice()};clear.b[sq('b4')]='';const c=move(clear,a4,e4);assert.equal(c.b[e4],'R');assert.equal(c.lastMove.captured,'d');assert.equal(stat(c,'scorch'),undefined);
 const m=move(n,e4,sq('c3'));assert.deepEqual(stat(m,'scorch'),{kind:'scorch',at:sq('c3'),owner:'White',n:1},'the marks travel');
 assert.ok(!legal(board({[a4]:'R',[e4]:'D'}),a4).includes(e4),'never at your own Dragon');});
test('dr: a rook across the board can target only one enemy Dragon per shot',()=>{const a4=sq('a4'),f6=sq('f6'),h7=sq('h7');
 const s=board({[a4]:'R',[f6]:'d',[h7]:'d'});assert.ok(legal(s,a4).includes(f6));assert.ok(!legal(s,a4,'watch').includes(f6));
 const n=move(s,a4,f6);assert.equal(n.b[a4],'R');assert.equal(n.b[f6],'d');assert.equal(stat(n,'scorch').at,f6);assert.equal(n.status.filter(x=>x.kind==='scorch').length,1);
 const twice=move({...n,turn:'White'},a4,f6);assert.ok(!legal({...twice,turn:'White'},a4).includes(f6),'the rook cannot capture off its rank or file');
 const checked=board({[a4]:'R',[f6]:'d',[sq('g2')]:'b'});assert.ok(!legal(checked,a4).includes(f6),'the shot cannot leave the king in check');});
test('dr: a fireball is not a capture for Red Cloak',()=>{const s=board({[sq('a4')]:'R',[sq('e4')]:'d'});s.status=[{kind:'taunt',at:sq('e4'),owner:'Black',plies:1}];
 assert.ok(legal(s,sq('a4')).includes(sq('a5')));});
test('dr: while your Dragon lives, enemy pawns have Cold Feet, home-rank promotion included',()=>{
 const s=board({[sq('d4')]:'D',[sq('e5')]:'p'});s.turn='Black';assert.ok(legal(s,sq('e5')).includes(sq('e6')));
 const t=board({[sq('e5')]:'p'});t.turn='Black';assert.ok(!legal(t,sq('e5')).includes(sq('e6')));
 assert.ok(!legal(board({[sq('d4')]:'D',[sq('e3')]:'P'}),sq('e3')).includes(sq('e2')),'not your own pawns');
 const h=board({[sq('d4')]:'D',[sq('e7')]:'p'});h.turn='Black';assert.equal(move(h,sq('e7'),sq('e8')).b[sq('e8')],'q');});
test('dr: a repelled knight fuses nothing',()=>{const s=knights({[sq('h3')]:'p'});s.mode='duel';assert.equal(duelOpens(s,sq('g1'),sq('h3'),'dragon'),true);
 const n=resolveMove(s,sq('g1'),sq('h3'),undefined,'dragon','defended');assert.equal(n.b[sq('g1')],'');assert.equal(n.b[sq('b1')],'N');assert.equal(n.b[sq('c1')],'B');assert.ok(!n.b.includes('D'));
 assert.equal(n.lastMove.effects.some(e=>e.kind==='fuse'),false);});
test('dr: a Dragon fights with 15 health',()=>assert.deepEqual(duelStart(board({[sq('d4')]:'D',[sq('e6')]:'n'}),sq('d4'),sq('e6')),{h:[15,9],max:[15,9]}));
test('dr: a fused sick knight is cured, and the plague never spreads to a Dragon',()=>{const s=knights();s.status=[{kind:'sick',at:sq('g1'),owner:'White',plies:4}];
 assert.equal(stat(move(s,sq('g1'),sq('f3'),'dragon'),'sick'),undefined);
 const t=board({[sq('d4')]:'D',[sq('d5')]:'P'});t.status=[{kind:'sick',at:sq('d5'),owner:'White',plies:6}];
 assert.ok(!move(t,63,62).status.some(x=>x.kind==='sick'&&x.at===sq('d4')));});
test('dr: ordinary chess has no Dragon, no curse and no fireball',()=>{const s=start();assert.ok(!s.b.some(p=>p&&p.toLowerCase()==='d'));
 assert.deepEqual(legal(s,sq('e2')).sort((a,b)=>a-b),[sq('e4'),sq('e3')].sort((a,b)=>a-b));assert.equal(s.status,undefined);
 const n=move(s,sq('g1'),sq('f3'));assert.equal(n.status,undefined);assert.equal(n.b[sq('f3')],'N');});
test('dr: randomAction picks a bishop when the card needs one',()=>{const s=knights({[sq('f1')]:'B'});
 for(let k=0;k<20;k++){const r=randomAction(s,Math.random,['dragon']);if(r.card==='dragon')assert.ok([sq('c1'),sq('f1')].includes(r.place));}});
test('dr review: the card makes a plain knight jump; no law move, no Understudy swap with a bishop',()=>{
 const s=board({[sq('b7')]:'B',[sq('d2')]:'N',[sq('e3')]:'B',[sq('g4')]:'N'});s.mode='chaos';s.laws=['understudy','relay','echo','ferryman'];
 const jumps=['b1','b3','c4','e4','f1','f3'].map(sq).filter(j=>!s.b[j]).sort((a,b)=>a-b);assert.deepEqual(legal(s,sq('d2'),'dragon').sort((a,b)=>a-b),jumps);
 assert.ok(legal(s,sq('d2')).includes(sq('e3')),'the swap is still a plain move under the law');});
test('st blunderbuss: a shot reports its capture, scores it, opens no duel and takes a corner rook\'s castling right',()=>{
 const s=board({63:'',[sq('f1')]:'K',[sq('h3')]:'r',[sq('h1')]:'R',[sq('f3')]:'b',0:'',[sq('e8')]:'k',[sq('h8')]:'r'});s.rights='kK';s.status=[{kind:'gun',at:sq('f1'),owner:'White',plies:5}];s.mode='duel';
 assert.equal(duelOpens(s,sq('f1'),sq('f3')),false);const n=move(s,sq('f1'),sq('f3'));assert.equal(n.lastMove.captured,'b');assert.equal(n.lastMove.credit,'White');
 assert.deepEqual(n.lastMove.effects.find(e=>e.kind==='shot'),{kind:'shot',at:sq('f3'),piece:'b'});assert.equal(n.b[sq('f1')],'K');
 const t=board({0:'',[sq('f8')]:'K',63:'',[sq('h1')]:'k',[sq('h8')]:'r'});t.rights='k';t.status=[{kind:'gun',at:sq('f8'),owner:'White',plies:5}];assert.equal(move(t,sq('f8'),sq('h8')).rights,'');});
test('law reach: a Long Lunch or Broken Compass pawn attacks the squares it can capture on (check, guarded squares)',()=>{
 const s=board({63:'',[sq('h1')]:'K',0:'',[sq('f8')]:'k',[sq('e6')]:'P'});s.turn='Black';s.mode='chaos';s.laws=['lance'];
 assert.ok(!legal(s,sq('f8')).includes(sq('g8')),'g8 is in the e6 pawn\'s long reach');assert.ok(legal(s,sq('f8')).includes(sq('e8')));
 s.b[sq('f7')]='n';assert.ok(legal(s,sq('f8')).includes(sq('g8')),'the square between is filled: no reach');
 const c=board({63:'',[sq('h1')]:'K',0:'',[sq('d4')]:'k',[sq('e3')]:'P'});c.turn='Black';c.mode='chaos';c.laws=['compass'];
 assert.ok(!legal(c,sq('d4')).includes(sq('d3')),'a compass pawn attacks beside itself');assert.ok(!legal(c,sq('d4')).includes(sq('e4'))&&legal(c,sq('d4')).includes(sq('c4')));
 c.laws=[];assert.ok(legal(c,sq('d4')).includes(sq('d3')),'ordinary chess: no reach sideways');});


function splitBoard(pieces, extra={}){
 const s=board({0:'',63:''});
 for(const [name,piece] of Object.entries(pieces))s.b[sq(name)]=piece;
 return Object.assign(s,extra);
}
const cast=(from,to)=>({t:'cast',from:sq(from),to:sq(to)});
const merge=(from,to)=>({t:'merge',from:sq(from),to:sq(to)});
const splitMove=(from,to,card=null,place=null)=>({t:'move',from:sq(from),to:sq(to),card,place});
const marks=(id,...names)=>names.map(name=>({kind:'split-link',id,at:sq(name)}));
const trap=(name,owner='Black')=>({kind:'trap',at:sq(name),owner,seat:owner});
const sick=(name,plies=1)=>({kind:'sick',at:sq(name),owner:'Black',plies});

test('Split Crown casts on the selected home-half square and samples each ordered pair once',()=>{
 for(const [army,queen,other,home] of [['White','b5','g4','a1'],['Black','g4','b5','a8']]){
  const s=splitBoard({h1:'K',h8:'k',b5:'Q',g4:'q'},{turn:army,swapped:true,ep:sq('e3'),mode:'duel'});
  const action=cast(queen,home),pool=castOutcomes(s,action.from,action.to),original=structuredClone(s);
  assert.equal(pool.length,6);
  assert.equal(new Set(pool.map(out=>JSON.stringify(out))).size,pool.length);
  assert.ok(pool.every(x=>x.first!==x.second&&x.at===action.to));
  assert.ok(actionLegal(s,action,['split']));
  const incomplete={t:'cast',from:action.from};
  assert.ok(!actionLegal(s,incomplete,['split']));
  assert.equal(resolveAction(s,incomplete),null);
  assert.equal(resolveAction(s,incomplete,{cast:pool[0]}),null);
  assert.ok(!actionLegal(s,action,[])&&!actionLegal(s,{...action,from:sq(other)},['split']));
  assert.ok(!actionLegal(s,{...action,to:sq(army==='White'?'a8':'a1')},['split']));
  assert.ok(!actionLegal(s,{...action,to:sq(army==='White'?'h1':'h8')},['split']));
  const casts=[...legalActions(s,['split','split'])].filter(x=>x.t==='cast');
  assert.equal(casts.length,30);
  assert.ok(casts.every(x=>actionLegal(s,x,['split'])));
  assert.ok(casts.some(x=>x.from===action.from&&x.to===action.to));
  const chosen=pool.find(x=>x.second==='r'),i=pool.indexOf(chosen);
  let calls=0;
  const n=resolveAction(s,action,{random:()=>{calls++;return (i+0.5)/pool.length;}});
  assert.deepEqual(n.lastMove.split,{id:1,...chosen});
  assert.equal(calls,1);assert.equal(n.lastMove.mover,controller(s,army));
  assert.equal(n.ep,-1);assert.equal(n.rights,'');assert.equal(n.mode,'duel');
  assert.equal(n.b[sq(home)],army==='White'?'R':'r');
  assert.equal(n.lastMove.credit,null);assert.deepEqual(s,original);
  assert.deepEqual(resolveAction(s,action,{random:rng(70)}),resolveAction(s,action,{random:rng(70)}));
 }
 const full=start();
 for(let at=32;at<64;at++)if(!full.b[at])full.b[at]='P';
 assert.deepEqual(castOutcomes(full,sq('d1')),[]);
 assert.ok(!actionLegal(full,cast('d1','d4'),['split']));
});

test('Split Crown blocks a check as the only card/action, with one timeout entry per queen',()=>{
 const s=splitBoard({b7:'k',d7:'p',d8:'Q',a1:'r',a2:'r',a3:'r',h2:'K'});
 assert.equal(ending(s),'Black wins \u00b7 checkmate');
 assert.equal(ending(s,['split']),'');
 const landings=['b2','c2','d2','e2','f2','g2'].map(sq);
 assert.deepEqual([...legalActions(s,['split'])],landings.map(to=>({t:'cast',from:sq('d8'),to})));
 assert.deepEqual(randomAction(s,pick(0.99),['split']),cast('d8','g2'));
 assert.ok(!actionLegal(s,cast('d8','b3'),['split']));
 const pool=castOutcomes(s,sq('d8'));
 assert.equal(pool.length,36);
 assert.deepEqual([...new Set(pool.map(x=>x.at))],landings);
 assert.ok(pool.every(x=>{const n=resolveAction(s,{t:'cast',from:sq('d8'),to:x.at},{cast:x});return !threat(n,sq('h2'),'White');}));
 const twoQueens=splitBoard({b7:'k',d7:'p',e7:'p',d8:'Q',e8:'Q',a1:'r',a2:'r',a3:'r',h2:'K'});
 assert.equal(ending(twoQueens),'Black wins \u00b7 checkmate');
 for(const [queenRoll,queen] of [[0.49,'d8'],[0.5,'e8']]){
  const rolls=[queenRoll,0.99];
  assert.deepEqual(randomAction(twoQueens,()=>rolls.shift(),['split']),cast(queen,'g2'));
  assert.equal(rolls.length,0);
 }
});

test('Split Crown separates reactive checkmate and stalemate from world wins',()=>{
 const s=splitBoard({a1:'K',c2:'k',b3:'q',h8:'Q',g8:'n',g7:'r',h7:'p'},
  {status:['g8','g7','h7'].map(name=>({kind:'shield',at:sq(name),owner:'Black',plies:3}))});
 assert.equal(ending(s),'Draw \u00b7 stalemate');
 assert.equal(ending(s,['split']),'');
 const escapes=[...legalActions(s,['split'])];
 assert.ok(escapes.length&&escapes.every(x=>x.t==='cast'&&x.from===sq('h8')&&actionLegal(s,x,['split'])));
 const race=splitBoard({a1:'k',h1:'K',h8:'Q'},{mode:'race'});
 assert.equal(ending(race,['split']),'Black wins \u00b7 Crown Run');
 const crossing=splitBoard({b7:'K',h8:'k',b8:'r',c7:'b'},{mode:'race',status:marks(1,'b8','c7')});
 const step=splitMove('b7','b8');
 assert.ok(actionLegal(crossing,step));
 assert.equal(ending(resolveAction(crossing,step)),'White wins \u00b7 Crown Run');
 const hill=splitBoard({d4:'K',h8:'k',h7:'q'},{mode:'hill',turn:'Black',status:[sick('f4')]});
 hill.b[sq('f4')]='r';
 const n=resolveAction(hill,cast('h7','c7'),{cast:{at:sq('c7'),first:'n',second:'b'}});
 assert.equal(ending(n,['split']),'White wins \u00b7 Claim the Throne');
});

test('Split Crown offers the safe merge direction without a card, including as the only check escape',()=>{
 const s=splitBoard({d8:'k',a8:'B',b7:'b',a1:'r',a2:'r',a3:'r',g2:'N',h2:'K',f3:'n'},
  {status:[...marks(8,'a8','g2'),sick('f3'),{kind:'shield',at:sq('b7'),owner:'Black',plies:3}]});
 const action=merge('a8','g2');
 assert.ok(threat(s,sq('h2'),'White'));
 assert.deepEqual([...legalActions(s)],[action]);
 assert.ok(actionLegal(s,action));
 assert.ok(!mergeLegal(s,sq('g2'),sq('a8')));
 assert.deepEqual(randomAction(s,pick(0),['split']),action);
 assert.equal(ending(s),'');
 const n=resolveAction(s,action);
 assert.equal(n.b[sq('g2')],'Q');assert.equal(n.b[sq('f3')],'');
 assert.equal(splitPartner(n,sq('g2')),-1);
 assert.deepEqual(actionScore(s,n,action),{gain:0,scorer:null});
});

test('Split Crown gives Understudy swaps and merges distinct actions and leaves a second pair intact',()=>{
 const s=splitBoard({a1:'R',e1:'K',h1:'R',h8:'k',c3:'N',d3:'B',g4:'R',f4:'N'},
  {table:'unhinged',laws:['understudy'],rights:'KQ',ep:sq('f3'),splitId:2,
   status:[...marks(1,'c3','d3'),...marks(2,'f4','g4'),trap('d3'),sick('c3'),{kind:'shield',at:sq('d3'),owner:'White',plies:3}]});
 const action=merge('c3','d3'), swap=splitMove('c3','d3'), options=[...legalActions(s)];
 assert.ok(options.some(x=>x.t==='move'&&x.from===swap.from&&x.to===swap.to));
 assert.ok(options.some(x=>x.t==='merge'&&x.from===action.from&&x.to===action.to));
 // Use a clean swap to test that the link travels with both pieces.
 const clean={...s,status:[...marks(1,'c3','d3'),...marks(2,'f4','g4')]};
 const moved=resolveAction(clean,swap);
 assert.deepEqual(moved.b.slice(sq('c3'),sq('d3')+1),['B','N']);
 assert.equal(splitPartner(moved,sq('c3')),sq('d3'));
 assert.equal(splitPartner(moved,sq('g4')),sq('f4'));
 const first={...s,status:[...s.status,{kind:'follower',at:sq('c3'),owner:'White',plies:4}]};
 const n=resolveAction(first,action);
 assert.deepEqual([n.b[action.from],n.b[action.to],n.ep,n.rights,n.splitId],['','Q',-1,'KQ',2]);
 assert.deepEqual(n.status,[...marks(2,'f4','g4'),trap('d3')]);
 assert.deepEqual(n.lastMove.split,{id:1});
 const legalMerges=options.filter(x=>x.t==='merge');
 assert.equal(legalMerges.length,4);
 const bases=options.filter(x=>x.t==='move');
 for(const [i,expected] of legalMerges.entries()){
  assert.deepEqual(randomAction(s,pick((bases.length+i+0.5)/(bases.length+legalMerges.length))),expected);
 }
});

test('Split Crown ends a queen charm, keeps followers, gains new infections, and skips Snare placement effects',()=>{
 const s=splitBoard({e1:'K',h1:'R',h8:'k',d4:'Q',e4:'p',a3:'N'},
  {rights:'K',mode:'chaos',laws:['bridge'],splitId:5,status:[
   {kind:'charm',at:sq('d4'),owner:'White',plies:4},{kind:'follower',at:sq('a3'),owner:'White',plies:3},
   sick('e4',4),trap('e3')]});
 const n=resolveAction(s,cast('d4','e3'),{cast:{at:sq('e3'),first:'n',second:'r'}});
 assert.deepEqual(n.status.filter(x=>x.kind==='sick').map(x=>[x.at,x.plies]),
  [['e4',3],['d4',6],['e3',6]].map(([name,plies])=>[sq(name),plies]));
 assert.equal(n.status.find(x=>x.kind==='follower').plies,2);
 assert.ok(!n.status.some(x=>x.kind==='charm'));
 assert.ok(n.status.some(x=>x.kind==='trap'));assert.deepEqual(n.lastMove.effects,[]);
 assert.deepEqual([n.rights,n.splitId,lawFate(s,'split'),n.laws],['K',6,null,['bridge']]);
 assert.ok(cardReady(s,'split')&&!LAWFUL.has('split'));
});

test('Red Cloak rules out both Split Crown actions while its capture is legal',()=>{
 const s=splitBoard({h1:'K',h8:'k',b1:'Q',c3:'N',d3:'B',f5:'r'},{status:[
  ...marks(1,'c3','d3'),{kind:'taunt',at:sq('f5'),owner:'Black',plies:1}]});
 assert.ok(legal(s,sq('d3')).includes(sq('f5')));
 assert.equal(castOutcomes(s,sq('b1')).length,0);
 assert.ok(!mergeLegal(s,sq('c3'),sq('d3')));
});

test('Split Crown resolves winner and defender links before calculating king safety and combat credit',()=>{
 const action=splitMove('d4','f5');
 const s=splitBoard({h1:'K',h8:'k',d4:'N',f5:'r'},{mode:'duel',status:marks(1,'d4','f5')});
 assert.ok(!mergeLegal(s,sq('d4'),sq('f5')));
 assert.ok(duelOpens(s,action.from,action.to));
 for(const [outcome,scorer,gain] of [['capture won','White',5],['defended','Black',3]]){
  const n=resolveAction(s,action,{outcome});
  assert.deepEqual([n.b[action.from],n.b[action.to]],['','']);
  assert.deepEqual(n.lastMove.effects.filter(e=>e.kind==='linked-loss').map(e=>e.piece),[outcome==='defended'?'r':'N']);
  assert.deepEqual(actionScore(s,n,action,outcome),{scorer,gain});
 }
 const t=splitBoard({h1:'K',a8:'k',h8:'r',h3:'R',d4:'N',f5:'b',b4:'n'},
  {mode:'duel',status:[...marks(1,'d4','h3'),...marks(2,'f5','b4')]});
 assert.ok(actionLegal(t,action));assert.ok(!duelOpens(t,action.from,action.to),'losing would remove the h3 blocker');
 const n=resolveAction(t,action);
 assert.equal(n.b[sq('h3')],'R');assert.equal(n.b[sq('b4')],'');
 assert.deepEqual(actionScore(t,n,action),{gain:3,scorer:'White'});
 t.status=marks(3,'f5','h3');
 assert.ok(!actionLegal(t,action),'winning would remove the h3 blocker');
});

test('Split Crown handles king captures and ranged shots directly, including corner rook rights',()=>{
 const s=splitBoard({h1:'K',h8:'k',h3:'r',a8:'r'},{mode:'duel',rights:'q',status:[
  ...marks(1,'h3','a8'),{kind:'gun',at:sq('h1'),owner:'White',plies:4}]});
 const shot=splitMove('h1','h3');
 assert.ok(actionLegal(s,shot)&&!duelOpens(s,shot.from,shot.to));
 const n=resolveAction(s,shot);
 assert.deepEqual([n.b[shot.from],n.b[shot.to],n.b[sq('a8')],n.rights],['K','','','']);
 assert.deepEqual(actionScore(s,n,shot),{gain:5,scorer:'White'});
 s.b[sq('h2')]=s.b[shot.to];s.b[shot.to]='';s.status=marks(1,'h2','a8');
 const step=splitMove('h1','h2');
 assert.ok(actionLegal(s,step)&&!duelOpens(s,step.from,step.to));
 assert.equal(resolveAction(s,step).b[sq('h2')],'K');
});

test('Split Crown resolves due plague deaths together before Snare and spreads only from survivors',()=>{
 const action=splitMove('d4','f5');
 const s=splitBoard({h1:'K',a8:'k',h8:'r',h3:'R',d4:'N',f6:'p'},
  {status:[...marks(1,'d4','h3'),sick('d4'),sick('h3'),trap('f5')]});
 const n=resolveAction(s,action);
 assert.deepEqual(n.lastMove.effects.map(x=>x.kind),['die','die']);
 assert.deepEqual(n.losses,{White:2},'both scheduled deaths are counted exactly once');
 assert.equal(n.b[sq('f5')],'');assert.equal(n.b[sq('h3')],'');
 assert.ok(n.status.some(x=>x.kind==='trap')&&!n.status.some(x=>x.kind==='sick'));
 s.status=[...marks(1,'d4','h3'),trap('f5')];
 const held=resolveAction(s,action);
 assert.equal(held.lastMove.effects[0].result,'held');
 assert.equal(splitPartner(held,sq('f5')),sq('h3'));
 assert.ok(held.status.some(x=>x.kind==='trap'));
 s.b[sq('h8')]='';s.b[sq('h3')]='r';
 const sprung=resolveAction(s,action);
 assert.deepEqual(sprung.lastMove.effects.map(x=>x.result||x.kind),['sprung','linked-loss']);
 assert.deepEqual(sprung.losses,{White:1,Black:1});
 assert.equal(sprung.b[sq('h3')],'');assert.deepEqual(actionScore(s,sprung,action),{gain:0,scorer:null});
});

test('Split Crown links follow Love Potion conversion, defection, and the controller of the army',()=>{
 const s=splitBoard({h1:'K',h8:'k',b4:'Q',c5:'n',d4:'B'},{swapped:true,loanMask:2,status:[
  ...marks(1,'c5','d4'),{kind:'charm',at:sq('b4'),owner:'White',plies:7}]});
 const c=splitMove('b4','b5',null,sq('c5'));
 assert.ok(actionLegal(s,c));
 const n=resolveAction(s,c);
 assert.equal(n.b[sq('c5')],'N');assert.equal(splitPartner(n,sq('c5')),sq('d4'));
 assert.deepEqual(actionScore(s,n,c),{gain:3,scorer:'Black'});
 const p=resolveAction(n,splitMove('h8','g8'));
 assert.ok(mergeLegal(p,sq('d4'),sq('c5')));
 const d=resolveAction(p,splitMove('b5','b8'));
 assert.equal(d.b[sq('c5')],'n');assert.equal(splitPartner(d,sq('c5')),sq('d4'));
 assert.ok(!mergeLegal({...d,turn:'White'},sq('d4'),sq('c5')));
});

test('Split Crown links follow the surviving pieces in Changeling swaps',()=>{
 const s=splitBoard({h1:'K',h8:'k',d4:'B',e6:'r',a5:'b',b7:'n',c7:'b'},
  {status:[...marks(1,'d4','e6'),...marks(2,'b7','c7'),sick('b7')]});
 const action=splitMove('d4','c3','changeling');
 assert.ok(actionLegal(s,action,['changeling']));
 const n=resolveAction(s,action);
 assert.deepEqual(n.lastMove.effects.map(e=>e.kind),['die','linked-loss','trade']);
 assert.deepEqual(swapPairs(n,'White'),[['c3','e6'],['c3','a5']].map(pair=>pair.map(sq)));
 applyEffects({s:n},'White',n.lastMove.effects,pick(0.99));
 assert.equal(n.b[sq('a5')],'B');assert.equal(splitPartner(n,sq('a5')),sq('e6'));
});

test('Split Crown settles capture before Dragon fusion, then removes all linked sacrifices together',()=>{
 const s=splitBoard({h1:'K',h8:'k',d4:'N',c3:'N',b2:'B',a2:'R',f5:'r',b7:'n'},
  {mode:'duel',status:[...marks(1,'d4','a2'),...marks(2,'b2','b7')]});
 const action=splitMove('d4','f5','dragon');
 assert.ok(actionLegal(s,action,['dragon']));
 const n=resolveAction(s,action,{outcome:'capture won'});
 assert.equal(n.b[sq('f5')],'D');assert.equal(splitPartner(n,sq('f5')),sq('a2'));
 assert.equal(n.b[sq('b7')],'');assert.deepEqual(actionScore(s,n,action),{gain:5,scorer:'White'});
 assert.ok(mergeLegal({...n,turn:'White'},sq('f5'),sq('a2')));
 const repelled=resolveAction(s,action,{outcome:'defended'});
 assert.equal(repelled.b[sq('a2')],'');assert.equal(repelled.b[sq('b2')],'B');
 assert.deepEqual(actionScore(s,repelled,action,'defended'),{gain:3,scorer:'Black'});
 s.status=marks(3,'d4','b2');
 assert.equal(resolveAction(s,action).b[sq('f5')],'','the transformed knight shares its sacrifice partner’s fate');
 s.status=marks(4,'b2','c3');
 assert.equal(resolveAction(s,action).lastMove.effects.some(x=>x.kind==='linked-loss'),false,'both lost as direct sacrifices');
 s.status=marks(5,'b2','f5');
 assert.ok(!actionLegal(s,action,['dragon']),'the capture takes the sole bishop first');
 s.b[sq('a3')]='B';
 assert.deepEqual(picks(s,action.from,action.to,undefined,'dragon'),[sq('a3')]);
 assert.ok(actionLegal(s,{...action,place:sq('a3')},['dragon']));
});

test('Split Crown lets a Dragon sacrifice remove a linked checker as the only escape',()=>{
 const s=splitBoard({h8:'k',h2:'K',a1:'r',a2:'r',a3:'r',b8:'B',a7:'p',c7:'p',d5:'N',f6:'N'},
  {status:[...marks(1,'b8','a2'),...['a7','c7'].map(name=>({kind:'shield',at:sq(name),owner:'Black',plies:3}))]});
 assert.equal(ending(s),'Black wins \u00b7 checkmate');
 assert.equal(ending(s,['dragon']),'');
 const action=splitMove('d5','f4','dragon');
 assert.ok(actionLegal(s,action,['dragon']));
 const n=resolveAction(s,action);
 assert.equal(n.b[sq('a2')],'');assert.equal(n.b[sq('f4')],'D');
 assert.deepEqual(actionScore(s,n,action),{gain:0,scorer:null});
});

test('Split Crown safety scan agrees with full settlement across seeded mixed positions',()=>{
 const random=rng(741);
 for(let i=0;i<32;i++){
  const s=splitBoard({a1:'K',h8:'k',c4:'Q',c5:'q'});
  s.turn=i%2?'Black':'White';
  s.laws=i%3?['bridge','lance','orbit','holiday']:[];
  const empty=s.b.map((p,at)=>p?-1:at).filter(at=>at>=0);
  s.status=[];
  const pair=[];
  for(let j=0;j<16;j++){
   const [at]=empty.splice(Math.floor(random()*empty.length),1);
   const types='rnbpRNBP', piece=types[Math.floor(random()*(j<2?3:types.length))];
   s.b[at]=j===1?piece.toUpperCase():piece;
   if(j<2)pair.push({kind:'split-link',id:1,at});
   if('rn'.includes(piece.toLowerCase())&&j%3===0)s.status.push({kind:'sick',at,owner:'Black',plies:j%2?2:1});
  }
  s.splitId=1;s.status.push(...pair,trap(i%2?'g6':'g3',i%2?'White':'Black'));
  const from=sq(i%2?'c5':'c4'),king=sq(i%2?'h8':'a1');
  const outcomes=castOutcomes(s,from),expected=[];
  const lo=i%2?0:32;
  for(let at=lo;at<lo+32;at++)if(!s.b[at]){
   for(const first of 'rbn')for(const second of 'rbn')if(first!==second){
    const cast={at,first,second};
    if(!threat(resolveAction(s,{t:'cast',from,to:at},{cast}),king,s.turn))expected.push(cast);
   }
  }
  assert.deepEqual(outcomes,expected,`seed 741, position ${i}`);
 }
});

const nuclearMove=(from,to,card='bomb',place=null)=>({t:'move',from:sq(from),to:sq(to),card,promo:null,place});
function nuclearBoard(pieces, flags={}){
 const s=board({0:'',63:''});
 for(const [at,p] of Object.entries(pieces))s.b[sq(at)]=p;
 return Object.assign(s,flags);
}
test('Nuclear Bomb wipes shielded and linked pawns by army, seals the throne, and records one replayable roll',()=>{
 const s=nuclearBoard({d4:'K',e5:'p',b2:'N',h8:'k',a8:'r',h2:'P'},
  {mode:'hill',woken:['hill','race'],rights:'q',status:[
   {kind:'shield',at:sq('e5'),owner:'Black',plies:9},
   {kind:'split-link',at:sq('e5'),id:3},{kind:'split-link',at:sq('a8'),id:3},
   {kind:'trap',at:sq('e4'),owner:'Black',seat:'Black'}]});
 const action=nuclearMove('d4','c3');
 assert.ok(actionLegal(s,action,['bomb']));
 const n=resolveAction(s,action,{random:fixed(0)});
 assert.equal(n.sealedCenter,true);
 assert.equal(n.mode,null);
 assert.equal(n.rights,'');
 assert.equal(n.b[sq('a8')],'');
 assert.equal(n.b.some(p=>p.toLowerCase()==='p'),false);
 assert.deepEqual(n.losses,{White:1,Black:2});
 assert.deepEqual(actionScore(s,n,action),{gain:0,scorer:null});
 assert.equal(ending(n),'');
 assert.equal(cardReady(n,'hill'),false);
 assert.deepEqual(dormant({...n,woken:[]},['hill','race']),['race']);
 assert.ok(cardReady(n,'race'));
 assert.ok(!n.status.some(x=>x.kind==='trap'||x.kind==='split-link'));
 assert.equal(n.status.filter(x=>x.kind==='gun'&&x.plies===8).length,2);
 assert.equal(n.status.find(x=>x.at===sq('b2')&&x.kind==='taunt').plies,1);
 const record=actionRecord(s,n,action);
 assert.deepEqual(record.wipe,{pawns:2,linked:1});
 const wipe=n.lastMove.effects.find(e=>e.kind==='pawn-wipe');
 assert.deepEqual(wipe.linked,[{at:sq('a8'),piece:'r'}]);
 assert.equal(wipe.firstSeal,true);
 assert.equal(record.bomb.length,3);
 assert.deepEqual(resolveAction(s,action,{outcome:record.outcome,bomb:record.bomb,random:()=>assert.fail('replay rolls')}),n);
 assert.equal(resolveAction(s,action,{outcome:null,bomb:record.bomb.slice(1)}),null);
 const occupied=nuclearBoard({d4:'K',e5:'n',h8:'k'});
 assert.ok(actionLegal(occupied,{...action,card:null}));
 assert.ok(!actionLegal(occupied,action,['bomb']));
});

test('Nuclear Bomb samples only king-safe powers and checks fixed guns before it can be played',()=>{
 const s=nuclearBoard({e1:'K',b1:'N',c2:'r',h8:'k'});
 const action=nuclearMove('b1','a3');
 for(const roll of [0,.999]){
  const n=resolveAction(s,action,{random:fixed(roll)});
  assert.equal(n.lastMove.bomb.find(x=>x.at===sq('c2')).power,'tiptoe','Bell Tower would check e1');
  assert.ok(!threat(n,sq('e1'),'White'));
  assert.equal(n.lastMove.bomb.find(x=>x.at===sq('c2')).kind,roll?'sick':'taunt');
 }
 const gun=nuclearBoard({e1:'K',b1:'N',e3:'k'});
 assert.ok(legal(gun,sq('b1')).includes(sq('a3')));
 assert.ok(!actionLegal(gun,action,['bomb']),'the opposing gun would check e1');
 const exposed=nuclearBoard({a1:'K',a8:'r',a3:'P',b1:'N',h7:'k'});
 assert.ok(legal(exposed,sq('b1')).includes(sq('c3')));
 assert.ok(!actionLegal(exposed,nuclearMove('b1','c3'),['bomb']),'the lost pawn would expose a1');
});

test('Nuclear Bomb reports linked losses from the wipe separately from the preceding capture',()=>{
 const s=nuclearBoard({a1:'K',b1:'N',c3:'b',b7:'r',h2:'P',h8:'k'},{status:[
  {kind:'split-link',at:sq('c3'),id:2},{kind:'split-link',at:sq('b7'),id:2}]});
 const action=nuclearMove('b1','c3');
 assert.ok(actionLegal(s,action,['bomb']));
 const n=resolveAction(s,action,{random:fixed(0)});
 assert.ok(n.lastMove.effects.some(e=>e.kind==='linked-loss'&&e.at===sq('b7')));
 assert.deepEqual(actionRecord(s,n,action).wipe,{pawns:1,linked:0});
});

test('the sealed center stops landings, sliding and placement while allowing jumps and later pawns',()=>{
 const s=nuclearBoard({a1:'K',h8:'k',d2:'R',d3:'N',c3:'B',b3:'P',e2:'Q'},
  {sealedCenter:true,table:'unhinged',laws:['bridge','echo']});
 assert.ok(!legal(s,sq('d2')).includes(sq('d6')),'Rope Bridge cannot cross the seal');
 assert.ok(!legal(s,sq('d3')).includes(sq('e5')));
 assert.ok(legal(s,sq('d3')).includes(sq('f5')),'a jump can cross the seal');
 assert.ok(!legal(s,sq('c3')).includes(sq('f6')),'the diagonal ray stops at d4');
 assert.ok(!castOutcomes(s,sq('e2')).some(x=>[27,28,35,36].includes(x.at)));
 assert.ok(!picks(s,sq('b3'),sq('b4'),undefined,'snare').some(x=>[27,28,35,36].includes(x)));
 const drummer=nuclearMove('b3','b4','drummer',sq('c2'));
 assert.ok(actionLegal(s,drummer,['drummer']));
 const n=resolveAction(s,drummer,{outcome:null});
 assert.equal(n.b[sq('c2')],'P');
 assert.equal(n.sealedCenter,true);
});

test('piece powers follow movement and coexist with laws while timers expire',()=>{
 const s=nuclearBoard({a1:'K',h8:'k',b2:'N',h3:'D',g7:'p'},
  {mode:'chaos',laws:['echo']});
 const n=resolveAction(s,nuclearMove('b2','c4'),{random:fixed(0)});
 assert.deepEqual(n.laws,['echo']);
 assert.equal(n.mode,'chaos');
 const black=move(n,sq('h8'),sq('g8'));
 assert.ok(legal(black,sq('c4')).includes(sq('c5')));
 assert.ok(legal(black,sq('c4')).includes(sq('a6')));
 assert.ok(legal(black,sq('h3')).includes(sq('g4')));
 const white=move(black,sq('c4'),sq('c5'));
 assert.equal(white.status.find(x=>x.kind==='power'&&x.at===sq('c5')).power,'relay');
 assert.ok(!white.status.some(x=>x.kind==='taunt'));
 assert.equal(white.status.find(x=>x.kind==='gun'&&x.owner==='White').plies,6);
 const hands={White:[],Black:[]}, key=s=>repetitionKey({s,hands,decks:hands});
 assert.notEqual(key(white),key({...white,sealedCenter:false}));
 assert.notEqual(key(white),key({...white,status:white.status.map(x=>x.power==='relay'?{...x,power:'echo'}:x)}));
});

test('Nuclear Bomb resolves after Oblivion and respects a hidden Snare that must hold',()=>{
 const s=nuclearBoard({g1:'K',h8:'k',h6:'p',f3:'N'},{mode:'oblivion',losses:{White:3}});
 const action=nuclearMove('f3','g5');
 assert.ok(actionLegal(s,action,['bomb']));
 assert.equal(oblivionChance(s,action),75);
 const refused=resolveAction(s,action,{random:fixed(0)});
 assert.equal(refused.sealedCenter,undefined);
 assert.equal(refused.b[sq('h6')],'p');
 assert.equal(actionRecord(s,refused,action).card,null);
 const accepted=resolveAction(s,action,{random:fixed(.8)});
 assert.equal(accepted.sealedCenter,true);
 assert.equal(accepted.mode,'oblivion');
 assert.equal(accepted.losses.Black,1);
 const trap=nuclearBoard({a1:'K',a8:'r',a3:'P',b2:'R',h7:'k'},
  {status:[{kind:'trap',at:sq('a2'),owner:'Black',seat:'Black'}]});
 const crossing=nuclearMove('b2','a2');
 assert.ok(actionLegal(trap,crossing,['bomb']));
 const held=resolveAction(trap,crossing,{random:fixed(0)});
 assert.equal(held.b[sq('a2')],'R');
 assert.equal(held.lastMove.effects.find(e=>e.kind==='spring').result,'held');
});

test('a Trial by Combat capture skips the duel when only the winning blast is safe',()=>{
 const s=nuclearBoard({a1:'K',a8:'r',a3:'P',b4:'N',a2:'p',h7:'k'},{mode:'duel'});
 const action=nuclearMove('b4','a2');
 assert.ok(actionLegal(s,action,['bomb']));
 assert.ok(duelOpens(s,action.from,action.to));
 assert.ok(!duelOpens(s,action.from,action.to,'bomb'));
 const loss=resolveAction(s,action,{outcome:'defended',random:fixed(0)});
 // The defender is wiped, which reveals the rook after the blocking pawn is also wiped.
 assert.equal(loss,null);
});

test('multiple Red Cloaks allow either legal capture on the reply',()=>{
 const s=nuclearBoard({e1:'K',b1:'N',g1:'N',c3:'r',f3:'r',h8:'k'},{sealedCenter:true});
 s.status=['c3','f3'].map(at=>({kind:'taunt',at:sq(at),owner:'Black',plies:1}));
 assert.deepEqual(legal(s,sq('b1')),[sq('c3')]);
 assert.deepEqual(legal(s,sq('g1')),[sq('f3')]);
 assert.deepEqual(legal(s,sq('e1')),[]);
});

const {sniperView, sniperMoveView, oblivionChance: sniperChance, oblivionOutcome: sniperRoll} =
 new Function(src+';return {sniperView,sniperMoveView,actionRecord,oblivionChance,oblivionOutcome}')();
const concealed = (at, owner, plies=6, seat=owner) => ({kind:'concealed',at:sq(at),owner,seat,plies});
const sniperTurn = (from,to,card=null) => ({t:'move',from:sq(from),to:sq(to),card,promo:null,place:null});
const sniperBoard = pieces => board(Object.fromEntries(Object.entries(pieces).map(([at,p])=>[sq(at),p])));

test('Sniper counts six completed plies and records permanent recipient privacy',()=>{
 const s=sniperBoard({c1:'B',b2:'B'}), cast=sniperTurn('c1','f4','sniper');
 assert.ok(actionLegal(s,cast,['sniper']));
 let n=resolveAction(s,cast,{outcome:null});
 const record=actionRecord(s,n,cast,null);
 assert.deepEqual(n.status,[concealed('f4','White')]);
 assert.equal(sniperView(n,'White').b[sq('f4')],'B');
 assert.equal(sniperView(n,'Black').b[sq('f4')],'');
 assert.equal(sniperView(n,null).b[sq('f4')],'');
 assert.equal(cardReady({...n,turn:'White'},'sniper'),false);
 assert.equal(sniperView({...n,loanMask:1},'Black').b[sq('f4')],'','a seat change does not disclose the caster’s bishop');
 for (const [i,[from,to]] of [['a8','a7'],['h1','g1'],['a7','a8'],['h1','g1'],['a8','a7'],['g1','h1']].entries()) {
  n=resolveAction(n,sniperTurn(from,to),{outcome:i===1?'refused':null});
  assert.equal(n.status[0]?.plies, i===5?undefined:5-i);
 }
 assert.equal(sniperView(n,'Black').b[sq('f4')],'B');
 for (const seat of ['Black',null]) {
  const masked=sniperMoveView(record,seat);
  assert.deepEqual([masked.from,masked.to,masked.hidden,masked.card],[null,null,true,'sniper']);
 }
});

test('a queen capture renews concealment to exactly two plies even on the last ply',()=>{
 for(const plies of [1,5]){
  const s=sniperBoard({f4:'B',e5:'q'});
  s.status=[concealed('f4','White',plies)];
  const action=sniperTurn('f4','e5'), n=resolveAction(s,action,{outcome:null});
  assert.ok(actionLegal(s,action));
  assert.deepEqual(n.status,[concealed('e5','White',2)]);
  const record=actionRecord(s,n,action,null);
  assert.equal(sniperMoveView(record,'Black').captured,'q');
  assert.equal(sniperMoveView(record,'Black').to,null);
 }
});

test('only the checking concealed bishop reveals and then hides after the reply',()=>{
 const s=sniperBoard({a8:'',h8:'k',f4:'B',a7:'b',e5:'q'});
 s.status=[concealed('f4','White'),concealed('a7','Black')];
 const n=resolveAction(s,sniperTurn('f4','e5'),{outcome:null});
 assert.equal(sniperView(n,null).b[sq('e5')],'B');
 assert.equal(sniperView(n,null).b[sq('a7')],'');
 const reply=sniperTurn('h8','h7');
 assert.ok(actionLegal(n,reply));
 assert.equal(sniperView(resolveAction(n,reply,{outcome:null}),null).b[sq('e5')],'');
});

test('Oblivion keeps hints and the refusal roll independent of unseen blockers and attackers',()=>{
 const action=sniperTurn('f3','g5');
 for (const pawn of ['', 'p']) {
  const a=sniperBoard({f3:'N',h6:pawn,e7:'b'}), b=sniperBoard({f3:'N',h6:pawn,a6:'b'});
  a.status=[concealed('e7','Black')]; b.status=[concealed('a6','Black')];
  for (const s of [a,b]) {s.mode='oblivion'; s.losses={White:3};}
  assert.deepEqual(sniperView(a,'White'),sniperView(b,'White'));
  for (const s of [a,b]) {
   assert.ok(actionLegal(s,action));
   assert.equal(sniperChance(s,action),pawn?75:100);
   assert.equal(sniperChance(sniperView(s,'White'),action),pawn?75:100);
   assert.equal(sniperRoll(s,action,()=>.24),pawn?'refused':null);
  }
 }
});

test('Oblivion reveals the bishop that would check after a no-move status tick',()=>{
 const s=sniperBoard({d2:'N',g2:'P',b7:'b',a6:'b'});
 s.status=[concealed('b7','Black'),{kind:'sick',at:sq('g2'),owner:'Black',plies:1}];
 s.mode='oblivion';
 const action=sniperTurn('d2','e4'), visible=sniperView(s,'White');
 assert.ok(actionLegal(s,action));
 assert.equal(visible.b[sq('b7')],'b');
 assert.equal(visible.sniperCheck,false);
 assert.equal(sniperChance(visible,action),100);
 assert.equal(sniperRoll(s,action,()=>0),null);
 const classic={...s,mode:null,turn:'Black'};
 assert.equal(sniperView(classic,'White').b[sq('b7')],'');
 const discovered=resolveAction(classic,sniperTurn('a8','a7'),{outcome:null});
 assert.equal(sniperView(discovered,null).b[sq('b7')],'b','the settled status death opened the line');
});
