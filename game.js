'use strict';
const ranks=['Normal','Rare','Epic','Mythic','Legendary','Chaos'];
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
 hill:[5,'Claim the Throne','How to win: start your turn with your king on a center square, not in check, or checkmate.']};
const formats={Bullet:[60,0,6],Blitz:[180,2,10],Rapid:[600,5,18]};
const side=p=>p&& (p===p.toUpperCase()?'White':'Black'), enemy=s=>s==='White'?'Black':'White';
const xy=(x,y)=>x>=0&&x<8&&y>=0&&y<8?8*y+x:-1, square=i=>'abcdefgh'[i%8]+(8-(i>>3));
function start(){return {b:('rnbqkbnrpppppppp' + '.'.repeat(32)+'PPPPPPPPRNBQKBNR').split('').map(p=>p==='.'?'':p),turn:'White',rights:'KQkq',ep:-1,mode:null,awake:false};}
// Move sources: the card played plus every active law (s.laws, Pandemonium; empty until stage 2).
// threat() calls this with card null, so a law that adds a capture can give check.
function targets(s,i,card,attack=false){const b=s.b,p=b[i];if(!p)return [];const t=p.toLowerCase(),c=side(p),d=c==='White'?-1:1,x=i%8,y=i>>3,out=[];
 const src=new Set([card,...(s.laws||[])]),has=k=>src.has(k);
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
 if(t==='n'||t==='b'&&has('mask')||t==='r'&&has('tower')||t==='q'&&has('orbit'))for(const a of [-2,-1,1,2])for(const h of [-2,-1,1,2])if(Math.abs(a)+Math.abs(h)===3)add(dest(a,h));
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
 if(t==='k'&&!attack&&i===(c==='White'?60:4)&&!threat(s,i,c))for(const a of [-1,1]){const key=c==='White'?(a===1?'K':'Q'):(a===1?'k':'q');if(s.rights.includes(key)&&!b[i+a]&&!b[i+2*a]&&(a===1||!b[i-3])&&!threat(s,i+a,c))out.push(i+2*a);}
 if(has('tunnel')&&t!=='k'&&(x===0||x===7))add(xy(7-x,y),true);
 return [...new Set(out)];}
function threat(s,j,c){return s.b.some((p,i)=>side(p)===enemy(c)&&targets(s,i,null,true).includes(j));}
function advance(s,i,j,prom='q'){const b=s.b.slice(),p=b[i],k=p.toLowerCase(),w=side(p)==='White';let rights=s.rights;
 if(k==='p'&&j===s.ep&&!b[j]&&Math.abs(i%8-j%8)===1)b[j+(w?8:-8)]='';
 if(k==='k'){rights=rights.replace(w?/[KQ]/g:/[kq]/g,'');if(Math.abs(i-j)===2){const r=j>i?i+3:i-4;b[(i+j)/2]=b[r];b[r]='';}}
 for(const [pos,key] of [[0,'q'],[7,'k'],[56,'Q'],[63,'K']])if(i===pos||j===pos)rights=rights.replace(key,'');
 b[j]=k==='p'&&(j<8||j>55)?(w?prom.toUpperCase():prom):p;b[i]='';
 return {...s,b,rights,ep:k==='p'&&Math.abs(i-j)===16&&!b[(i+j)/2]?(i+j)/2:-1,turn:enemy(s.turn)};}
function contested(s,i,j){return s.mode==='duel'&&s.b[i].toLowerCase()!=='k'&&(s.b[j]||s.b[i].toLowerCase()==='p'&&j===s.ep&&Math.abs(i%8-j%8)===1);}
// D6: a capture opens a Trial by Combat duel only if losing it (outcome 'defended') would leave the
// mover's king safe; otherwise the capture resolves at once as won. `card` 'duel' puts the world in force.
function duelOpens(s,i,j,card){if(!contested(card==='duel'&&!s.mode?{...s,mode:'duel'}:s,i,j))return false;
 const n=resolveMove(s,i,j,undefined,card,'defended');return !threat(n,n.b.indexOf(s.turn==='White'?'K':'k'),s.turn);}
// Duel stamina by piece; fight.h is [attacker, defender].
const STAMINA={p:2,n:3,b:3,r:4,q:5};
// One round: a is the attacker's pick, b the defender's (0 Strike, 1 Guard, 2 Feint). Guard beats Strike,
// Feint beats Guard, Strike beats Feint. A tie drains both; the defender holds a double knockout. Pure.
function duelRound(fight,a,b){const h=fight.h.slice();if(a===b||b===(a+1)%3)h[0]--;if(a===b||a===(b+1)%3)h[1]--;
 return {h,outcome:h[0]<=0?'defended':h[1]<=0?'capture won':null};}
function repel(s,i){const n={...s,b:s.b.slice(),ep:-1,turn:enemy(s.turn)};n.b[i]='';const right=({0:'q',7:'k',56:'Q',63:'K'})[i];if(right)n.rights=n.rights.replace(right,'');return n;}
// Army turn/order never changes identity. Bits 0 and 1 each invert one upcoming ply (Borrowed Banners);
// a Treaty clears any running loan (D5), so no seat ever moves more than two plies in a row.
function controller(s,army){return Boolean(s.swapped)!==Boolean(s.loanMask&1)?enemy(army):army;}
// Commit only destinations supplied by legal. lastMove describes seat-owned HUD effects;
// the caller spends/draws the mover's cards and applies clock and material credit once.
// lastMove.effects lists seat-owned effects ({kind, ...}) for applyEffects; board effects apply here.
function resolveMove(s,i,j,p,card,outcome){
 const defended=outcome==='defended', n=defended?repel(s,i):advance(s,i,j,p);
 const mover=controller(s,s.turn),captured=defended?s.b[i]:s.b[j]||
  (s.b[i].toLowerCase()==='p'&&s.ep===j&&Math.abs(i%8-j%8)===1?s.b[j+(s.turn==='White'?8:-8)]:'');
 if(card==='phoenix'&&!defended&&captured&&s.b[i].toLowerCase()==='n'&&i>=8&&i<56)n.b[i]=s.turn==='White'?'P':'p';
 if(cards[card]?.[0]===5)n.mode=card;
 n.loanMask=card==='swap'?0:(s.loanMask>>>1)^(card==='borrow'?3:0);
 n.swapped=Boolean(s.swapped)!==(card==='swap');
 n.lastMove={mover,captured,credit:captured?(defended?enemy(mover):mover):null,clockBonusMs:card==='watch'?5000:0,effects:[]};
 return n;
}
// Why a control card cannot be played now ('' when it can). D5: Banners waits while a loan runs ('loan').
// Banners and Treaty wait when the mover also made the previous ply ('twice'), so no seat moves 3 plies in a row.
function locked(s,card){if(card!=='borrow'&&card!=='swap')return '';if(card==='borrow'&&s.loanMask)return 'loan';
 return s.lastMove&&s.lastMove.mover===controller(s,s.turn)?'twice':'';}
// A move is legal when its won outcome leaves the mover's king safe (a duel that could expose it never opens: duelOpens).
function legal(s,i,card){if(side(s.b[i])!==s.turn||locked(s,card))return [];const key=s.turn==='White'?'K':'k';return targets(s,i,card).filter(j=>{
  if(s.b[j].toLowerCase()==='k')return false;
  const n=resolveMove(s,i,j,undefined,card);return !threat(n,n.b.indexOf(key),s.turn);
 });}
// Order: 1. Claim the Throne for the side to move (its king held a centre square through the other side's ply
// and is not in check); 2. Crown Run for the side that just moved; 3. mate or stalemate over the hand.
function ending(s,hand=[]){const prev=enemy(s.turn),own=s.b.indexOf(s.turn==='White'?'K':'k'),king=s.b.indexOf(prev==='White'?'K':'k');
 if(s.mode==='hill'&&[27,28,35,36].includes(own)&&!threat(s,own,s.turn))return s.turn+' wins · '+cards.hill[1];
 if(s.mode==='race'&&(prev==='White'?king<8:king>=56))return prev+' wins · '+cards.race[1];
 if([null,...new Set(hand)].some(card=>s.b.some((_,i)=>legal(s,i,card).length)))return '';return threat(s,s.b.indexOf(s.turn==='White'?'K':'k'),s.turn)?prev+' wins · checkmate':'Draw · stalemate';}
// Applies a move's lastMove.effects to seat-owned state m = {hands, decks, used} for the mover's seat.
// Stage 1 emits none; stage 2 adds draw, return, discard and place. An unknown kind is a bug.
function applyEffects(m,seat,effects=[],random=Math.random){for(const e of effects){switch(e.kind){default:throw new Error('Unknown effect '+e.kind);}}return m;}
function draw(s,deck,hand,random=Math.random){if(!deck.length)return '';const id=deck.pop();hand.push(id);if(cards[id][0]!==5||s.awake)return '';const die=1+Math.floor(random()*6);s.awake=die===6;return `Chaos die: ${die}. `+(s.awake?'Both hands awaken!':'Dormant until the next Chaos draw.');}
function shuffle(list){const a=list.slice();for(let i=a.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[a[i],a[j]]=[a[j],a[i]];}return a;}
