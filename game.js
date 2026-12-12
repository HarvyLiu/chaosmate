'use strict';
// Jester (index 6) stands outside the ladder: never a law, never compared (docs/design/cards-v2.md section 1).
const ranks=['Normal','Rare','Epic','Mythic','Legendary','Chaos','Jester'];
// Each entry describes an alternate move, never a free extra turn.
const cards={
 boots:[0,'Rain Boots','A pawn may step sideways into an empty square.'],
 watch:[0,'Pocket Watch','Make a normal move and bank five seconds.'],
 retreat:[1,'Cold Feet','A pawn may retreat one empty square.'],
 leap:[1,'Leap Year','A pawn may jump two squares forward without capturing.'],
 feint:[1,'Stage Fright','A knight may step back one empty square.'],
 lance:[1,'Long Lunch','A pawn may capture two squares diagonally forward over an empty square.'],
 compass:[3,'Broken Compass','A pawn may move or capture one square in any direction.'],
 mask:[2,'Masquerade','A bishop may move as a knight.'],
 tiptoe:[0,'Tiptoe','A rook may step diagonally into an empty square.'],
 tunnel:[3,'Trapdoor','A non-king on an edge may teleport to the empty opposite edge of its rank.'],
 tower:[4,'The Bell Tower','A rook gains a knight jump for this move.'],
 relay:[0,'Moon Courier','A knight may step one empty square forward.'],
 slip:[0,'Silk Slippers','A bishop may sidestep one empty square.'],
 vault:[1,'Castle Stile','A rook may jump an adjacent piece to the empty square directly beyond.'],
 ram:[1,'Iron Forehead','A pawn may capture one square straight ahead.'],
 echo:[2,'Echoing Hooves','A knight may jump two squares diagonally.'],
 anchor:[2,'Silver Anchor','A bishop may drop two squares straight backward into an empty square.'],
 escort:[2,'Royal Escort','A pawn beside its king (including diagonally) may step diagonally forward without capturing.'],
 ferryman:[3,'Moon Ferry','A knight may cross to the empty reflected file on its rank.'],
 mirror:[3,'Looking Glass','A bishop may cross to the reflected file on its rank, even to capture.'],
 orbit:[3,'Orbital Crown','A queen may jump as a knight.'],
 phoenix:[4,'Ashen Foal','A knight that wins a capture leaves a friendly pawn on its starting square, except on the back ranks.'],
 borrow:[4,'Borrowed Banners','After this move, reverse both controllers for the next two plies.'],
 swap:[4,'Treaty of Two Crowns','After this move, permanently reverse both controllers. Checkmate still wins.'],
 duel:[5,'Trial by Combat','How to win: checkmate. Non-king captures open a secret duel unless losing would expose your king.'],
 race:[5,'Crown Run','How to win: reach the opposite back rank with your king, or checkmate.'],
 hill:[5,'Claim the Throne','How to win: start your turn with your king on a center square, not in check, or checkmate.'],
 post:[0,'Second Post','Make a normal move, then draw a card.'],
 found:[1,'Lost and Found','Make a normal move, then shuffle one of your used cards back into your deck.'],
 drummer:[2,'Drummer Boy','Make a normal move, then place a pawn on an empty square of your second rank.'],
 pickpocket:[2,'Pickpocket','Make a normal move; your opponent discards a random card.'],
 changeling:[6,'Changeling','Make a normal move, then a random piece of yours and one of theirs swap places. No kings.'],
 understudy:[1,'Understudy','Swap two of your adjacent non-king pieces. A pawn never swaps onto an end rank.'],
 bridge:[1,'Rope Bridge','A rook may pass through one friendly piece.'],
 holiday:[3,'Royal Holiday','Your king may jump as a knight, not into check.'],
 chaos:[5,'Pandemonium','How to win: checkmate. Every move card played from now on becomes a law for both sides.']};
// Pandemonium: cards that only generate moves become laws; effect cards, control cards, worlds and Jester cards never do.
const LAWFUL=new Set(Object.keys(cards).filter(k=>cards[k][0]<5&&cards[k][0]!==6&&!['watch','phoenix','borrow','swap','post','found','drummer','pickpocket'].includes(k)));
// World activation (docs/design/chaos-activation.md): world cards are numbered in catalogue order; the die has one side per
// world, at least six. s.woken lists the awake world ids, for both players and for good (a missing list reads as none).
const WORLDS=Object.keys(cards).filter(k=>cards[k][0]===5),DIE_SIDES=Math.max(6,WORLDS.length),worldNo=id=>WORLDS.indexOf(id)+1;
// Unhinged table (docs/design/table-rules.md): law cards and the piece slot each one holds. A slot holds one law;
// a card of equal or higher rarity replaces it. 'phoenix' (Ashen Foal) is the one law card outside LAWFUL.
const SLOT={boots:'p',retreat:'p',leap:'p',lance:'p',ram:'p',escort:'p',compass:'p',relay:'n',feint:'n',echo:'n',ferryman:'n',phoenix:'n',
 slip:'b',mask:'b',anchor:'b',mirror:'b',tiptoe:'r',vault:'r',bridge:'r',tower:'r',orbit:'q',holiday:'k',understudy:'*',tunnel:'*'};
const formats={Bullet:[60,0,6],Blitz:[180,2,10],Rapid:[600,5,18]};
// Standard time control (docs/design/time-control.md): a fixed budget per move and a chosen deck size.
const CLOCKS=['move','game'],MOVE_SECS=[15,30,45,60,90],DECK_SIZES=[6,10,15,20,25];
const side=p=>p&& (p===p.toUpperCase()?'White':'Black'), enemy=s=>s==='White'?'Black':'White';
const xy=(x,y)=>x>=0&&x<8&&y>=0&&y<8?8*y+x:-1, square=i=>'abcdefgh'[i%8]+(8-(i>>3));
// opts.mode: a world in force from move 1 (the Chaos table); opts.table 'unhinged': slot laws from move 1.
function start(o={}){const s={b:('rnbqkbnrpppppppp' + '.'.repeat(32)+'PPPPPPPPRNBQKBNR').split('').map(p=>p==='.'?'':p),turn:'White',rights:'KQkq',ep:-1,mode:null,woken:[]};
 if(o&&o.table==='unhinged'){s.table='unhinged';s.laws=[];}if(o&&cards[o.mode]&&cards[o.mode][0]===5){s.mode=o.mode;if(o.mode==='chaos')s.laws=[];}return s;}
// Unhinged: what playing `card` does to the laws, or null when it cannot become one (another table, not a law card).
// {law, replaces, held}: held is the slot's law now; law false = it plays once; replaces null with held === card = already in force.
function lawFate(s,card){const slot=SLOT[card];if(!s||s.table!=='unhinged'||!slot)return null;const held=(s.laws||[]).find(k=>SLOT[k]===slot)||null;
 if(held&&cards[card][0]<cards[held][0])return {law:false,replaces:null,held};return {law:true,replaces:held===card?null:held,held};}
const isPawn=p=>!!p&&p.toLowerCase()==='p', endRank=i=>i<8||i>55;
// Move sources: the card played plus every active law (s.laws, Pandemonium).
// threat() calls this with card null, so a law that adds a capture can give check.
// One Set per laws array (laws are never mutated: resolveMove makes a new array), so move generation under
// Pandemonium does not rebuild it on every call (CPU, design R1).
const lawSets=new WeakMap(),NO_LAWS=new Set();
const lawSet=laws=>{if(!laws||!laws.length)return NO_LAWS;let set=lawSets.get(laws);if(!set)lawSets.set(laws,set=new Set(laws));return set;};
function targets(s,i,card,attack=false){const b=s.b,p=b[i];if(!p)return [];const t=p.toLowerCase(),c=side(p),d=c==='White'?-1:1,x=i%8,y=i>>3,out=[];
 const L=lawSet(s.laws),has=k=>k===card||L.has(k);
 const dest=(a,h)=>xy(x+a,y+h),add=(j,quiet=false)=>{if(j>=0&&(!b[j]||(!quiet&&side(b[j])!==c)))out.push(j);};
 const ort=[[1,0],[-1,0],[0,1],[0,-1]],diag=[[1,1],[-1,1],[1,-1],[-1,-1]],all=[...ort,...diag];
 if(t==='p'){
  for(const a of [-1,1]){const j=dest(a,d);if(j>=0&&(attack||b[j]&&side(b[j])!==c||j===s.ep))out.push(j);}
  if(!attack){const j=dest(0,d);if(j>=0&&!b[j]){add(j);if(y===(d===1?1:6))add(dest(0,2*d),true);}
   if(has('boots'))for(const a of [-1,1])add(dest(a,0),true);
   if(has('retreat'))add(dest(0,-d),true);if(has('leap'))add(dest(0,2*d),true);
   if(has('lance'))for(const a of [-1,1]){const j=dest(2*a,2*d);if(j>=0&&b[j]&&!b[dest(a,d)])add(j);}
   if(has('compass'))for(const [a,h] of all)add(dest(a,h));}
 }
 if(t==='n'||t==='b'&&has('mask')||t==='r'&&has('tower')||t==='q'&&has('orbit')||t==='k'&&has('holiday'))for(const a of [-2,-1,1,2])for(const h of [-2,-1,1,2])if(Math.abs(a)+Math.abs(h)===3)add(dest(a,h));
 if(has('relay')&&t==='n')add(dest(0,d),true);
 if(has('slip')&&t==='b')for(const a of [-1,1])add(dest(a,0),true);
 if(has('vault')&&t==='r')for(const [a,h] of ort)if(b[dest(a,h)])add(dest(2*a,2*h),true);
 if(has('ram')&&t==='p'&&b[dest(0,d)])add(dest(0,d));
 if(has('echo')&&t==='n')for(const [a,h] of diag)add(dest(2*a,2*h));
 if(has('anchor')&&t==='b')add(dest(0,-2*d),true);
 if(has('escort')&&t==='p'&&all.some(([a,h])=>b[dest(a,h)]===(d<0?'K':'k')))for(const a of [-1,1])add(dest(a,d),true);
 if(has('ferryman')&&t==='n')add(xy(7-x,y),true);
 if(has('mirror')&&t==='b')add(xy(7-x,y));
 if(t==='n'&&has('feint'))add(dest(0,-d),true);
 if(t==='r'&&has('tiptoe'))for(const [a,h] of diag)add(dest(a,h),true);
 if('brqk'.includes(t))for(const [a,h] of t==='r'?ort:t==='b'?diag:all){for(let n=1;n<=(t==='k'?1:7);n++){const j=dest(n*a,n*h);if(j<0)break;add(j);if(b[j])break;}}
 // Rope Bridge: a rook's slide continues past one friendly piece (squares beyond it only).
 if(has('bridge')&&t==='r')for(const [a,h] of ort){let over=false;for(let n=1;n<=7;n++){const j=dest(n*a,n*h);if(j<0)break;
  if(b[j]){if(!over&&side(b[j])===c){over=true;continue;}if(over)add(j);break;}if(over)add(j);}}
 // Understudy: swap with an adjacent friendly non-king; a pawn never lands on an end rank. Not an attack.
 if(has('understudy')&&!attack&&t!=='k')for(const [a,h] of all){const j=dest(a,h);
  if(j>=0&&b[j]&&side(b[j])===c&&b[j].toLowerCase()!=='k'&&!(t==='p'&&endRank(j))&&!(isPawn(b[j])&&endRank(i)))out.push(j);}
 if(t==='k'&&!attack&&i===(c==='White'?60:4)&&!threat(s,i,c))for(const a of [-1,1]){const key=c==='White'?(a===1?'K':'Q'):(a===1?'k':'q');if(s.rights.includes(key)&&!b[i+a]&&!b[i+2*a]&&(a===1||!b[i-3])&&!threat(s,i+a,c))out.push(i+2*a);}
 if(has('tunnel')&&t!=='k'&&(x===0||x===7))add(xy(7-x,y),true);
 return [...new Set(out)];}
function threat(s,j,c){return s.b.some((p,i)=>side(p)===enemy(c)&&targets(s,i,null,true).includes(j));}
function advance(s,i,j,prom='q'){const b=s.b.slice(),p=b[i],k=p.toLowerCase(),w=side(p)==='White';let rights=s.rights;
 if(b[j]&&side(b[j])===side(p)){b[i]=b[j];b[j]=p; // Understudy swap
  for(const [pos,key] of [[0,'q'],[7,'k'],[56,'Q'],[63,'K']])if(i===pos||j===pos)rights=rights.replace(key,'');return {...s,b,rights,ep:-1,turn:enemy(s.turn)};}
 if(k==='p'&&j===s.ep&&!b[j]&&Math.abs(i%8-j%8)===1)b[j+(w?8:-8)]='';
 if(k==='k'){rights=rights.replace(w?/[KQ]/g:/[kq]/g,'');if(Math.abs(i-j)===2){const r=j>i?i+3:i-4;b[(i+j)/2]=b[r];b[r]='';}}
 for(const [pos,key] of [[0,'q'],[7,'k'],[56,'Q'],[63,'K']])if(i===pos||j===pos)rights=rights.replace(key,'');
 b[j]=k==='p'&&(j<8||j>55)?(w?prom.toUpperCase():prom):p;b[i]='';
 return {...s,b,rights,ep:k==='p'&&Math.abs(i-j)===16&&!b[(i+j)/2]&&!(j<8||j>55)?(i+j)/2:-1,turn:enemy(s.turn)};}
function contested(s,i,j){return s.mode==='duel'&&s.b[i].toLowerCase()!=='k'&&side(s.b[j])!==side(s.b[i])&&(s.b[j]||s.b[i].toLowerCase()==='p'&&j===s.ep&&Math.abs(i%8-j%8)===1);}
// D6: a capture opens a Trial by Combat duel only if losing it (outcome 'defended') would leave the
// mover's king safe; otherwise the capture resolves at once as won. A world card's own move follows that world.
function duelOpens(s,i,j,card,place){if(!contested(cards[card]?.[0]===5?{...s,mode:card}:s,i,j))return false;
 const n=resolveMove(s,i,j,undefined,card,'defended',place);return !threat(n,n.b.indexOf(s.turn==='White'?'K':'k'),s.turn);}
// Trial by Combat as a fighter (docs/design/chaos-engine.md section 6). Health by piece, every piece hits the same.
// fight.h and fight.max are [attacker, defender]; an en passant defender is a pawn.
const HEALTH={p:7,n:9,b:9,r:12,q:15},DUEL_ROUNDS=5;
function duelStart(s,i,j){const h=[HEALTH[s.b[i].toLowerCase()],HEALTH[(s.b[j]||'p').toLowerCase()]];return {h,max:h.slice()};}
// Picks 0 Strike, 1 Guard, 2 Special. DUEL_HIT[a][b] = [to attacker, to defender]: Strike beats Guard (chip 1),
// Guard beats Special (the Special user takes 2), Special beats Strike (4 against 2); mirrors trade.
const DUEL_HIT=[[[2,2],[0,1],[4,2]],[[1,0],[0,0],[0,2]],[[2,4],[2,0],[4,4]]];
// One round, pure. A knocked-out attacker (a double knockout too) is 'defended'; after round DUEL_ROUNDS the attacker
// wins only with a strictly higher share of health left. A stored fight with no max reads max as h.
function duelRound(fight,a,b){const hit=DUEL_HIT[a][b].slice(),h=[fight.h[0]-hit[0],fight.h[1]-hit[1]],max=fight.max||fight.h;
 if(h[0]<=0)return {h,hit,outcome:'defended',end:'ko'};if(h[1]<=0)return {h,hit,outcome:'capture won',end:'ko'};
 if((fight.round||1)>=DUEL_ROUNDS)return {h,hit,outcome:h[0]*max[1]>h[1]*max[0]?'capture won':'defended',end:'time'};
 return {h,hit,outcome:null,end:null};}
function repel(s,i){const n={...s,b:s.b.slice(),ep:-1,turn:enemy(s.turn)};n.b[i]='';const right=({0:'q',7:'k',56:'Q',63:'K'})[i];if(right)n.rights=n.rights.replace(right,'');return n;}
// Army turn/order never changes identity. Bits 0 and 1 each invert one upcoming ply (Borrowed Banners);
// a Treaty clears any running loan (D5), so no seat ever moves more than two plies in a row.
function controller(s,army){return Boolean(s.swapped)!==Boolean(s.loanMask&1)?enemy(army):army;}
// Commit only destinations supplied by legal. lastMove describes seat-owned HUD effects;
// the caller spends/draws the mover's cards and applies clock and material credit once.
// lastMove.effects lists seat-owned effects ({kind, ...}) for applyEffects; board effects apply here.
// place: Drummer Boy's square (from placements()); the pawn is the moving army's and may give check.
function resolveMove(s,i,j,p,card,outcome,place){
 const defended=outcome==='defended', n=defended?repel(s,i):advance(s,i,j,p);
 const mover=controller(s,s.turn),captured=defended?s.b[i]:(side(s.b[j])===enemy(side(s.b[i]))?s.b[j]:'')||
  (s.b[i].toLowerCase()==='p'&&s.ep===j&&Math.abs(i%8-j%8)===1?s.b[j+(s.turn==='White'?8:-8)]:'');
 if((card==='phoenix'||lawSet(s.laws).has('phoenix'))&&!defended&&captured&&s.b[i].toLowerCase()==='n'&&i>=8&&i<56)n.b[i]=s.turn==='White'?'P':'p';
 if(cards[card]?.[0]===5)n.mode=card;
 const fate=lawFate(s,card);
 if(fate){if(fate.law&&fate.held!==card)n.laws=[...s.laws.filter(k=>k!==fate.replaces),card];}
 else if(card==='chaos'||s.mode==='chaos'&&cards[card]?.[0]===5)n.laws=[]; // a world replacing Pandemonium ends its laws
 else if(s.mode==='chaos'&&LAWFUL.has(card)&&!(s.laws||[]).includes(card))n.laws=[...(s.laws||[]),card];
 const placed=card==='drummer'&&Number.isInteger(place)&&!n.b[place];if(placed)n.b[place]=s.turn==='White'?'P':'p';
 const effects=card==='post'?[{kind:'draw'}]:card==='found'?[{kind:'return'}]:card==='pickpocket'?[{kind:'discard'}]:card==='changeling'?[{kind:'trade',army:s.turn}]:placed?[{kind:'place',at:place}]:[];
 n.loanMask=card==='swap'?0:(s.loanMask>>>1)^(card==='borrow'?3:0);
 n.swapped=Boolean(s.swapped)!==(card==='swap');
 n.lastMove={mover,captured,credit:captured?(defended?enemy(mover):mover):null,clockBonusMs:card==='watch'?5000:0,effects};
 // Unhinged: law {replaces} when the card became a law, null when it played once or was already in force.
 if(fate)n.lastMove.law=fate.law&&fate.held!==card?{replaces:fate.replaces}:null;
 return n;
}
// Why a control card cannot be played now ('' when it can). D5: Banners waits while a loan runs ('loan').
// Banners and Treaty wait when the mover also made the previous ply ('twice'), so no seat moves 3 plies in a row.
function locked(s,card){if(card!=='borrow'&&card!=='swap')return '';if(card==='borrow'&&s.loanMask)return 'loan';
 return s.lastMove&&s.lastMove.mover===controller(s,s.turn)?'twice':'';}
// Drummer Boy: the moving army's second-rank squares that are empty after the move and leave its king safe.
// A friendly pawn never exposes its own king, so when the plain move is safe every empty square is.
function placements(s,i,j,p,outcome){const n=resolveMove(s,i,j,p,undefined,outcome),key=s.turn==='White'?'K':'k',lo=s.turn==='White'?48:8,out=[];
 for(let q=lo;q<lo+8;q++)if(!n.b[q])out.push(q);if(!out.length||!threat(n,n.b.indexOf(key),s.turn))return out;
 return out.filter(q=>{const b=n.b.slice();b[q]=s.turn==='White'?'P':'p';return !threat({...n,b},b.indexOf(key),s.turn);});}
// Changeling: the [own, enemy] square pairs of non-king pieces whose swap leaves army's king safe on n, the board after
// the move; a pawn never lands on an end rank. Own squares, then enemy squares, ascending. first: stop at the first pair.
function swapPairs(n,army,first=false){const out=[];for(const [a,b] of tradeCandidates(n,army))if(tradeSafe(n,army,a,b)){out.push([a,b]);if(first)break;}return out;}
// The pairs before the king-safety test (no kings, no pawn onto an end rank), in swapPairs order.
function tradeCandidates(n,army){const own=[],foe=[],out=[];n.b.forEach((p,i)=>{if(p&&p.toLowerCase()!=='k')(side(p)===army?own:foe).push(i);});
 for(const a of own)for(const b of foe)if(!(isPawn(n.b[a])&&endRank(b)||isPawn(n.b[b])&&endRank(a)))out.push([a,b]);return out;}
function tradeSafe(n,army,a,b){const t=n.b.slice();t[a]=n.b[b];t[b]=n.b[a];return !threat({...n,b:t},t.indexOf(army==='White'?'K':'k'),army);}
// Whether a card in hand can be played now: a world card needs its id woken and another (or no) world in force, Banners and
// Treaty follow locked(), and Lost and Found needs a used card to return (used = the seat's used pile).
function cardReady(s,id,used=[]){return !!cards[id]&&(cards[id][0]!==5||(!!s&&(s.woken||[]).includes(id)&&s.mode!==id))&&!(s&&locked(s,id))&&(id!=='found'||used.length>0);}
// A move is legal when its won outcome leaves the mover's king safe (a duel that could expose it never opens: duelOpens).
// Changeling: the move must be legal on its own (a swap never rescues the king) and leave at least one safe pair.
function legal(s,i,card){if(side(s.b[i])!==s.turn||locked(s,card))return [];const key=s.turn==='White'?'K':'k';return targets(s,i,card).filter(j=>{
  if(s.b[j].toLowerCase()==='k')return false;
  if(card==='drummer')return placements(s,i,j).length>0;
  const n=resolveMove(s,i,j,undefined,card);if(threat(n,n.b.indexOf(key),s.turn))return false;
  return card!=='changeling'||swapPairs(n,s.turn,true).length>0;
 });}
// CPU (design R1): a card whose moves the no-card scan already covers adds nothing to "is there a legal move":
// a law already in force, or a card that only makes a normal move (its effect, world or loan never changes
// which moves are legal; Changeling only removes moves). Pandemonium is never skipped: playing it clears the laws; nor is any world card while
// Pandemonium rules with laws in force, since replacing it clears them too.
const PLAIN=new Set(['watch','post','found','pickpocket','changeling','borrow','swap','duel','race','hill']);
const adds=(s,card)=>(!PLAIN.has(card)||cards[card][0]===5&&s.mode==='chaos'&&!!(s.laws||[]).length)&&!(s.laws||[]).includes(card);
// Order: 1. Claim the Throne for the side to move (its king held a centre square through the other side's ply
// and is not in check); 2. Crown Run for the side that just moved; 3. mate or stalemate over the hand.
// withNull false: the caller already knows the no-card scan has no move (the server's later end-check chunks).
function ending(s,hand=[],withNull=true){const prev=enemy(s.turn),own=s.b.indexOf(s.turn==='White'?'K':'k'),king=s.b.indexOf(prev==='White'?'K':'k');
 if(s.mode==='hill'&&[27,28,35,36].includes(own)&&!threat(s,own,s.turn))return s.turn+' wins · '+cards.hill[1];
 if(s.mode==='race'&&(prev==='White'?king<8:king>=56))return prev+' wins · '+cards.race[1];
 if([...(withNull?[null]:[]),...new Set(hand)].some(card=>(card===null||adds(s,card))&&s.b.some((_,i)=>legal(s,i,card).length)))return '';return threat(s,s.b.indexOf(s.turn==='White'?'K':'k'),s.turn)?prev+' wins · checkmate':'Draw · stalemate';}
// Applies a move's lastMove.effects to seat-owned state m = {s, hands, decks, used, fresh?} for the mover's seat,
// after the played card is on m.used[seat]. Random choices happen here, never in s. Returns what happened, per
// effect: draw {seat, id} (id hidden from the other seat; no die: the turn rolls once, after its draw), return {seat, id}, discard {seat: the victim, id},
// place {seat, at}, trade {seat, army, a, b} (Changeling: m.s changes in place; a is army's square, b the enemy's, both null
// when no safe pair is left, as after a defended duel). id is null when there was nothing to take. An unknown kind is a bug.
function applyEffects(m,seat,effects=[],random=Math.random){const out=[];for(const e of effects){switch(e.kind){
 case 'draw':out.push({kind:'draw',seat,id:draw(m.decks[seat],m.hands[seat])});break;
 case 'return':{const used=m.used[seat],n=used.length-1;if(n<1){out.push({kind:'return',seat,id:null});break;}
  const [id]=used.splice(Math.floor(random()*n),1),deck=m.decks[seat];deck.splice(Math.floor(random()*(deck.length+1)),0,id);out.push({kind:'return',seat,id});break;}
 case 'discard':{const other=enemy(seat),hand=m.hands[other];if(!hand.length){out.push({kind:'discard',seat:other,id:null});break;}
  const k=Math.floor(random()*hand.length),[id]=hand.splice(k,1);m.used[other].push(id);if(m.fresh&&k===hand.length)m.fresh[other]=false;out.push({kind:'discard',seat:other,id});break;}
 case 'place':out.push({kind:'place',seat,at:e.at});break;
 // trade: a uniform draw among the safe pairs, by rejection (CPU: usually one threat() test, not one per pair).
 case 'trade':{const s=m.s,pool=tradeCandidates(s,e.army);let pair=null;
  while(pool.length){const [c]=pool.splice(Math.floor(random()*pool.length),1);if(tradeSafe(s,e.army,c[0],c[1])){pair=c;break;}}
  if(!pair){out.push({kind:'trade',seat,army:e.army,a:null,b:null});break;}
  const [a,b]=pair,p=s.b[a],pawn=s.ep+(e.army==='White'?-8:8);s.b[a]=s.b[b];s.b[b]=p;
  for(const [pos,key] of [[0,'q'],[7,'k'],[56,'Q'],[63,'K']])if(a===pos||b===pos)s.rights=s.rights.replace(key,'');
  if(s.ep>=0&&(a===pawn||b===pawn))s.ep=-1;out.push({kind:'trade',seat,army:e.army,a,b});break;}
 default:throw new Error('Unknown effect '+e.kind);}}return out;}
// Draws the top card into hand; returns its id, or null when the deck is empty.
function draw(deck,hand){if(!deck.length)return null;const id=deck.pop();hand.push(id);return id;}
// The distinct world ids in a hand that are still dormant, in catalogue order.
function dormant(s,hand){const w=s.woken||[];return WORLDS.filter(id=>hand.includes(id)&&!w.includes(id));}
// Once per turn, after the mover's draw: null when the hand holds no dormant world card; otherwise one die. The roller's
// dormant card with the number that came up wakes (s.woken becomes a new array). Returns {die, sides, woke: id or null}.
function rollWorlds(s,hand,random=Math.random){const d=dormant(s,hand);if(!d.length)return null;const die=1+Math.floor(random()*DIE_SIDES),woke=d.find(id=>worldNo(id)===die)||null;
 if(woke)s.woken=WORLDS.filter(id=>id===woke||(s.woken||[]).includes(id));return {die,sides:DIE_SIDES,woke};}
// Standard timeout: a uniformly random legal move with no card; only when there is none, a random move over the
// given (already playable) hand cards. A promotion becomes a queen; Drummer Boy places at a random square. null if none.
function randomMove(s,random=Math.random,hand=[]){for(const pool of [[null],[...new Set(hand)]]){const moves=[];
 for(const c of pool)for(let i=0;i<64;i++)for(const j of legal(s,i,c||undefined))moves.push([i,j,c]);if(!moves.length)continue;
 const [from,to,card]=moves[Math.floor(random()*moves.length)],promo=isPawn(s.b[from])&&endRank(to)?'q':null;
 let place=null;if(card==='drummer'){const q=placements(s,from,to,promo||undefined);place=q[Math.floor(random()*q.length)];}
 return {from,to,card,promo,place};}return null;}
function shuffle(list){const a=list.slice();for(let i=a.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[a[i],a[j]]=[a[j],a[i]];}return a;}
