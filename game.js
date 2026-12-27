'use strict';
// Jester (index 6) stands outside the ladder: never a law, never compared (docs/design/cards-v2.md section 1).
const ranks=['Normal','Rare','Epic','Mythic','Legendary','Chaos','Jester'];
// Each card uses a turn.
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
 phoenix:[1,'Ashen Foal','A knight that wins a capture leaves a friendly pawn on its starting square, except on the back ranks.'],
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
 tin:[4,'Tin Soldier','Move a pawn. It can\'t be captured for five opposing turns, or until it changes piece type.'],
 cloak:[2,'Red Cloak','Move a non-king piece. Next turn, if your opponent can capture it, they must.'],
 duckling:[2,'Ugly Duckling','Move a pawn. Once it has made two captures, it becomes a random piece, never a king.'],
 blunder:[3,'Blunderbuss','Move your king or shoot its checker 2 squares away. Shoot at that range for 5 turns.'],
 snare:[3,'Snare','Make a normal move, then hide a snare in your half. An enemy non-king that steps on it dies.'],
 potion:[6,'Love Potion','Move your queen. Win adjacent foes for 5 turns. If she checks or a king nears, all defect.'],
 plague:[6,'Plague Rat','Infect your pawn, knight or rook and move it. Neighbours catch it; the sick die in 3 turns.'],
 dragon:[6,'Here Be Dragons','Lose a bishop. Fuse two knights. The Dragon burns any enemy pawn. Enemy pawns get Cold Feet.'],
 chaos:[5,'Pandemonium','How to win: checkmate. Every move card played from now on becomes a law for both sides.'],
 split:[6,'Split Crown','Split your queen into two random pieces. Place the second in your half. Lose one, lose both.'],
 oblivion:[5,'Oblivion','How to win: checkmate. Pieces may refuse moves into danger. Each loss makes refusal more likely.'],
 sniper:[4,'Sniper','Move a bishop and conceal it for six plies. Capturing an enemy queen resets concealment to two plies.'],
 bomb:[6,'Nuclear Bomb','Move, then wipe all pawns and seal the center. Survivors gain a permanent move and a timed status.']};
const SPLIT_CROWN='split';
const NUCLEAR_BOMB='bomb',CENTER=[27,28,35,36];
const blocked=(s,at)=>!!s.sealedCenter&&CENTER.includes(at);
const BOMB_POWERS={n:['relay','echo'],b:['slip','mask'],r:['tiptoe','tower'],q:['orbit'],k:['holiday'],d:['sidestep']};
// Pandemonium: cards that only generate moves become laws; effect cards, control cards, worlds and Jester cards never do.
const LAWFUL=new Set(Object.keys(cards).filter(k=>cards[k][0]<5&&cards[k][0]!==6&&!['watch','phoenix','borrow','swap','post','found','drummer','pickpocket','tin','cloak','duckling','blunder','snare','sniper'].includes(k)));
// Statuses (docs/design/cards-v2.md 2.1-2.7 and 7): s.status lists {kind, at, owner (an army), plies?, n?, seat?}; absent until the
// first status. Kinds (never a card id, so the server leak audit can tell them apart): shield (Tin Soldier), taunt (Red
// Cloak), cygnet (Ugly Duckling, n captures), gun (Blunderbuss), charm and follower (Love Potion), sick (Plague Rat), trap
// (Snare, on a square; seat = who hid it), split-link (a pair's public id). plies counts positions left:
// each action ticks the old ones, then adds the card's new ones at full count.
// Piece statuses travel with their piece; a snare stays on its square. Status cards move only the pieces in PIECE_OF.
const PIECE_OF={tin:'p',cloak:'pnbrqd',duckling:'p',blunder:'k',potion:'q',plague:'pnr',sniper:'b'},
 PLIES={shield:9,taunt:1,gun:8,charm:8,sick:6},CARD_STATUS={tin:'shield',cloak:'taunt',blunder:'gun',plague:'sick'};
const isBishop=p=>p==='b'||p==='B';
const marked=(s,at,kind)=>!!s.status&&s.status.some(x=>x.at===at&&x.kind===kind),flip=p=>p===p.toUpperCase()?p.toLowerCase():p.toUpperCase();
// Here Be Dragons (docs/design/cards-v2.md 2.9 and 8): a Dragon ('d'/'D') jumps like a knight. Scorch marks are a status
// {kind:'scorch', at, owner (the army that fired), n} that travels with the Dragon. A ranged move leaves the mover where it
// is: a Dragon can burn an enemy pawn anywhere ('burn'); a rook aimed at an enemy Dragon with fewer than two marks throws a
// fireball ('fire'). Blunderbuss: a king with a gun shoots a non-king two squares away in a line ('shot'). All are read from
// the board, so a move needs no new field.
const scorch=(s,at)=>{const x=s.status&&s.status.find(y=>y.kind==='scorch'&&y.at===at);return x?x.n:0;};
const ranged=(s,i,j,card)=>{const p=s.b[i],q=s.b[j];if(!p||!q||side(p)===side(q))return null;const t=p.toLowerCase(),u=q.toLowerCase();
 if(t==='k'&&u!=='k'){
  const dx=Math.abs(j%8-i%8),dy=Math.abs((j>>3)-(i>>3));
  if(dx!==1&&dy!==1&&dx<3&&dy<3&&!s.b[(i+j)/2]&&!blocked(s,(i+j)/2)&&
   (card==='blunder'?targets(s,j,null,true).includes(i):marked(s,i,'gun')))return 'shot';
 }
 return t==='d'&&u==='p'?'burn':t==='r'&&u==='d'&&scorch(s,j)<2?'fire':null;};
const near=i=>{const out=[];for(let a=-1;a<=1;a++)for(let h=-1;h<=1;h++)if(a||h){const j=xy(i%8+a,(i>>3)+h);if(j>=0)out.push(j);}return out;};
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
const inBoard=i=>Number.isInteger(i)&&i>=0&&i<64;
const CORNERS=[[0,'q','r'],[7,'k','r'],[56,'Q','R'],[63,'K','R']];
const kingSquare=(s,army)=>s.b.indexOf(army==='White'?'K':'k');
const kingSafe=(s,army)=>!threat(s,kingSquare(s,army),army);
// opts.mode: a world in force from move 1 (the Chaos table); opts.table 'unhinged': slot laws from move 1.
function start(o={}){const s={b:('rnbqkbnrpppppppp' + '.'.repeat(32)+'PPPPPPPPRNBQKBNR').split('').map(p=>p==='.'?'':p),turn:'White',rights:'KQkq',ep:-1,mode:null,woken:[]};
 if(o&&o.table==='unhinged'){s.table='unhinged';s.laws=[];}if(o&&cards[o.mode]&&cards[o.mode][0]===5){s.mode=o.mode;if(o.mode==='chaos')s.laws=[];}return s;}
// Unhinged: what playing `card` does to the laws, or null when it cannot become one (another table, not a law card).
// {law, replaces, held}: held is the slot's law now; law false = it plays once; replaces null with held === card = already in force.
function lawFate(s,card){const slot=SLOT[card];if(!s||s.table!=='unhinged'||!slot)return null;const held=(s.laws||[]).find(k=>SLOT[k]===slot)||null;
 if(held&&cards[card][0]<cards[held][0])return {law:false,replaces:null,held};return {law:true,replaces:held===card?null:held,held};}
const isPawn=p=>!!p&&p.toLowerCase()==='p', endRank=i=>i<8||i>55;
const plagueVulnerable=p=>!!p&&'pnr'.includes(p.toLowerCase());
// Move sources: the card played plus every active law (s.laws, Pandemonium).
// threat() calls this with card null, so a law that adds a capture can give check.
// One Set per laws array (laws are never mutated: resolveMove makes a new array), so move generation under
// Pandemonium does not rebuild it on every call (CPU, design R1).
const lawSets=new WeakMap(),NO_LAWS=new Set();
const lawSet=laws=>{if(!laws||!laws.length)return NO_LAWS;let set=lawSets.get(laws);if(!set)lawSets.set(laws,set=new Set(laws));return set;};
// Order-preserving dedupe (cheaper than a Set for these short lists; CPU).
const uniq=a=>a.length<2?a:a.filter((v,k)=>a.indexOf(v)===k);
function targets(s,i,card,attack=false,power=powerAt(s,i)){const b=s.b,p=b[i];if(!p)return [];const t=p.toLowerCase(),c=side(p),d=c==='White'?-1:1,x=i%8,y=i>>3,out=[];
 const L=lawSet(s.laws),has=k=>k===card||L.has(k)||k===power,
  quiet=k=>k===card||L.has(k)||!attack&&k===power;
 const dest=(a,h)=>xy(x+a,y+h),add=(j,quiet=false)=>{if(j>=0&&(!b[j]||(!quiet&&side(b[j])!==c)))out.push(j);};
 const ort=[[1,0],[-1,0],[0,1],[0,-1]],diag=[[1,1],[-1,1],[1,-1],[-1,-1]],all=[...ort,...diag];
 if(t==='p'){
  for(const a of [-1,1]){const j=dest(a,d);if(j>=0&&(attack||b[j]&&side(b[j])!==c||j===s.ep))out.push(j);}
  if(attack){/* law reach counts as attack, like Blunderbuss: it gives check and guards squares */if(has('lance'))for(const a of [-1,1]){const j=dest(2*a,2*d);if(j>=0&&!b[dest(a,d)]&&!blocked(s,dest(a,d)))out.push(j);}
   if(has('compass'))for(const [a,h] of [[1,0],[-1,0],[0,1],[0,-1],[1,-d],[-1,-d]]){const j=dest(a,h);if(j>=0)out.push(j);}}
  if(!attack){const j=dest(0,d);if(j>=0&&!b[j]&&!blocked(s,j)){add(j);if(y===(d===1?1:6))add(dest(0,2*d),true);}
   if(has('boots'))for(const a of [-1,1])add(dest(a,0),true);
   if(has('retreat')||b.includes(c==='White'?'d':'D'))/* an enemy Dragon's curse is Cold Feet */add(dest(0,-d),true);if(has('leap'))add(dest(0,2*d),true);
   if(has('lance'))for(const a of [-1,1]){const j=dest(2*a,2*d);if(j>=0&&b[j]&&!b[dest(a,d)]&&!blocked(s,dest(a,d)))add(j);}
   if(has('compass'))for(const [a,h] of all)add(dest(a,h));}
 }
 if(t==='n'||t==='d'||t==='b'&&has('mask')||t==='r'&&has('tower')||t==='q'&&has('orbit')||t==='k'&&has('holiday'))for(const a of [-2,-1,1,2])for(const h of [-2,-1,1,2])if(Math.abs(a)+Math.abs(h)===3)add(dest(a,h));
 if(quiet('relay')&&t==='n')add(dest(0,d),true);
 if(quiet('slip')&&t==='b')for(const a of [-1,1])add(dest(a,0),true);
 if(has('vault')&&t==='r')for(const [a,h] of ort)if(b[dest(a,h)])add(dest(2*a,2*h),true);
 if(has('ram')&&t==='p'&&b[dest(0,d)])add(dest(0,d));
 if(has('echo')&&t==='n')for(const [a,h] of diag)add(dest(2*a,2*h));
 if(has('anchor')&&t==='b')add(dest(0,-2*d),true);
 if(has('escort')&&t==='p'&&all.some(([a,h])=>b[dest(a,h)]===(d<0?'K':'k')))for(const a of [-1,1])add(dest(a,d),true);
 if(has('ferryman')&&t==='n')add(xy(7-x,y),true);
 if(has('mirror')&&t==='b')add(xy(7-x,y));
 if(t==='n'&&has('feint'))add(dest(0,-d),true);
 if(t==='r'&&quiet('tiptoe')||t==='d'&&quiet('sidestep'))for(const [a,h] of diag)add(dest(a,h),true);
 if('brqk'.includes(t))for(const [a,h] of t==='r'?ort:t==='b'?diag:all){for(let n=1;n<=(t==='k'?1:7);n++){const j=dest(n*a,n*h);if(j<0||blocked(s,j))break;add(j);if(b[j])break;}}
 // Rope Bridge: a rook's slide continues past one friendly piece (squares beyond it only).
 if(has('bridge')&&t==='r')for(const [a,h] of ort){let over=false;for(let n=1;n<=7;n++){const j=dest(n*a,n*h);if(j<0||blocked(s,j))break;
  if(b[j]){if(!over&&side(b[j])===c){over=true;continue;}if(over)add(j);break;}if(over)add(j);}}
 // Understudy: swap with an adjacent friendly non-king; a pawn never lands on an end rank. Not an attack.
 if(has('understudy')&&!attack&&t!=='k')for(const [a,h] of all){const j=dest(a,h);
  if(j>=0&&b[j]&&side(b[j])===c&&b[j].toLowerCase()!=='k'&&!(t==='p'&&endRank(j))&&!(isPawn(b[j])&&endRank(i)))out.push(j);}
 if(t==='k'&&!attack&&i===(c==='White'?60:4)&&!threat(s,i,c))for(const a of [-1,1]){const key=c==='White'?(a===1?'K':'Q'):(a===1?'k':'q');if(s.rights.includes(key)&&!b[i+a]&&!b[i+2*a]&&(a===1||!b[i-3])&&!threat(s,i+a,c))out.push(i+2*a);}
 if(has('tunnel')&&t!=='k'&&(x===0||x===7))add(xy(7-x,y),true);
 // The cast can shoot its checker. An equipped gun also attacks empty squares and the enemy king.
 if(t==='k'&&(marked(s,i,'gun')||(!attack&&card==='blunder')))for(const [a,h] of all){const m=dest(a,h),j=dest(2*a,2*h);
  if(m>=0&&j>=0&&!b[m]&&!blocked(s,m)&&(attack?(!b[j]||side(b[j])!==c):ranged(s,i,j,card)==='shot'))out.push(j);}
 if(s.sealedCenter)for(let k=out.length-1;k>=0;k--)if(blocked(s,out[k]))out.splice(k,1);
 if(!s.status)return dragons(s,i,card,attack,uniq(out));
 // Tin Soldier: a shielded enemy is never a capture target (en passant included).
 return dragons(s,i,card,attack,uniq(out).filter(j=>!(b[j]&&side(b[j])!==c&&marked(s,j,'shield'))&&!(!attack&&t==='p'&&j===s.ep&&!b[j]&&marked(s,j-8*d,'shield'))));}
// A Dragon can burn an unshielded enemy pawn across the board. Rooks can scorch an enemy Dragon
// from anywhere on the board, and only knights and Dragons can capture it before two hits. Check uses normal attacks.
function dragons(s,i,card,attack,out){if(attack)return out;
 const b=s.b,t=b[i].toLowerCase(),white=side(b[i])==='White';
 if(t==='d'){
  if(!PIECE_OF[card]){
   const pawn=white?'p':'P';
   for(let j=0;j<64;j++)if(b[j]===pawn&&!out.includes(j)&&!marked(s,j,'shield'))out.push(j);
  }
  return out;
 }
 const foe=white?'d':'D';
 if(t==='n'||!b.includes(foe))return out;
 out=out.filter(j=>!(b[j]===foe&&scorch(s,j)<2));
 if(t==='r'&&card==null)for(let j=0;j<64;j++)if(b[j]===foe&&scorch(s,j)<2)out.push(j);
 return out;}
// A pawn reaches at most two files and two ranks away (Tunnel aside), so a far pawn is skipped without building its targets.
function threat(s,j,c){const far=!lawSet(s.laws).has('tunnel');return s.b.some((p,i)=>side(p)===enemy(c)&&!(far&&(p==='p'||p==='P')&&(Math.abs(i%8-j%8)>2||Math.abs((i>>3)-(j>>3))>2))&&targets(s,i,null,true).includes(j));}
function advance(s,i,j,prom='q',shot=ranged(s,i,j)){if(shot){const b=s.b.slice();if(shot!=='fire')b[j]='';return {...s,b,ep:-1,turn:enemy(s.turn)};} // the mover stays
 const b=s.b.slice(),p=b[i],k=p.toLowerCase(),w=side(p)==='White';let rights=s.rights;
 if(b[j]&&side(b[j])===side(p)){b[i]=b[j];b[j]=p; // Understudy swap
  for(const [pos,key] of CORNERS)if(i===pos||j===pos)rights=rights.replace(key,'');return {...s,b,rights,ep:-1,turn:enemy(s.turn)};}
 if(k==='p'&&j===s.ep&&!b[j]&&Math.abs(i%8-j%8)===1)b[j+(w?8:-8)]='';
 if(k==='k'){rights=rights.replace(w?/[KQ]/g:/[kq]/g,'');if(Math.abs(i-j)===2&&!s.b[j]){/* a Blunderbuss shot is no castling */const r=j>i?i+3:i-4;b[(i+j)/2]=b[r];b[r]='';}}
 for(const [pos,key] of CORNERS)if(i===pos||j===pos)rights=rights.replace(key,'');
 b[j]=k==='p'&&(j<8||j>55)?(w?prom.toUpperCase():prom):p;b[i]='';
 return {...s,b,rights,ep:k==='p'&&Math.abs(i-j)===16&&!b[(i+j)/2]&&!blocked(s,(i+j)/2)&&!(j<8||j>55)?(i+j)/2:-1,turn:enemy(s.turn)};}
function contested(s,i,j){return s.mode==='duel'&&!ranged(s,i,j)&&s.b[i].toLowerCase()!=='k'&&side(s.b[j])!==side(s.b[i])&&(s.b[j]||s.b[i].toLowerCase()==='p'&&j===s.ep&&Math.abs(i%8-j%8)===1);}
// D6: a capture opens a Trial by Combat duel only if losing it (outcome 'defended') would leave the
// mover's king safe; otherwise the capture resolves at once as won. A world card's own move follows that world.
function duelOpens(s,i,j,card,place){if(!contested(cards[card]?.[0]===5?{...s,mode:card}:s,i,j))return false;
 const n=resolveMove(card===NUCLEAR_BOMB?seen(s):s,i,j,undefined,card,'defended',place);
 return kingSafe(n,s.turn)&&(card!==NUCLEAR_BOMB||!!bombPosition(n,s.turn));}
// Trial by Combat as a fighter (docs/design/chaos-engine.md section 6). Health by piece, every piece hits the same.
// fight.h and fight.max are [attacker, defender]; an en passant defender is a pawn.
const HEALTH={p:7,n:9,b:9,r:12,q:15,d:15},DUEL_ROUNDS=5;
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
function repel(s,i){const n={...s,b:s.b.slice(),ep:-1,turn:enemy(s.turn)};n.b[i]='';
 for(const [pos,key] of CORNERS)if(i===pos)n.rights=n.rights.replace(key,'');return n;}
// Army turn/order never changes identity. Bits 0 and 1 each invert one upcoming ply (Borrowed Banners);
// a Treaty clears any running loan (D5), so no seat ever moves more than two plies in a row.
function controller(s,army){return Boolean(s.swapped)!==Boolean(s.loanMask&1)?enemy(army):army;}
// Commit only destinations supplied by legal. lastMove describes seat-owned HUD effects;
// the caller spends/draws the mover's cards and applies clock and material credit once.
// lastMove.effects lists seat-owned effects ({kind, ...}) for applyEffects; board effects apply here.
// place: Drummer Boy's square (from placements()); the pawn is the moving army's and may give check.
function resolveMove(s,i,j,p,card,outcome,place){
 const defended=outcome==='defended',shot=defended?null:ranged(s,i,j,card),effects=[];
 const {n,captured}=movePosition(s,i,j,p,defended,shot,effects),mover=controller(s,s.turn);
 if((card==='phoenix'||lawSet(s.laws).has('phoenix'))&&!defended&&captured&&s.b[i].toLowerCase()==='n'&&i>=8&&i<56&&!blocked(s,i))n.b[i]=s.turn==='White'?'P':'p';
 // The chosen sacrifices must survive the capture. Transform the knight before removing both, so
 // their links can also take the new Dragon.
 let fused=null;
 if(card==='dragon'&&!defended){
  const white=s.turn==='White',N=white?'N':'n',B=white?'B':'b';
  const other=s.b.findIndex((x,q)=>x===N&&q!==i),bish=place==null?s.b.indexOf(B):place;
  if(n.b[j]===N&&other>=0&&n.b[other]===N&&bish>=0&&n.b[bish]===B){
   n.b[j]=white?'D':'d';fused={kind:'fuse',at:j,lost:[other,bish]};losePieces(n,[other,bish],effects);
   if(n.status)n.status=n.status.filter(x=>!(x.kind==='power'&&x.at===j));
  }
 }
 if(cards[card]?.[0]===5)n.mode=card;
 const fate=lawFate(s,card);
 if(fate){if(fate.law&&fate.held!==card)n.laws=[...s.laws.filter(k=>k!==fate.replaces),card];}
 else if(card==='chaos'||s.mode==='chaos'&&cards[card]?.[0]===5)n.laws=[]; // a world replacing Pandemonium ends its laws
 else if(s.mode==='chaos'&&LAWFUL.has(card)&&!(s.laws||[]).includes(card))n.laws=[...(s.laws||[]),card];
 const placed=card==='drummer'&&Number.isInteger(place)&&!n.b[place]&&!blocked(n,place);if(placed)n.b[place]=s.turn==='White'?'P':'p';
 if(s.status||PIECE_OF[card]||card==='snare')statusStep(s,n,defended||shot?-1:j,card,captured,place,mover,effects,shot==='shot'?i:undefined,i);
 if(!defended&&!shot&&n.status&&promotionAt(s,i,j))n.status=n.status.filter(x=>!(x.kind==='shield'&&x.at===j));
 if(fused)effects.push(fused);
 if(shot==='fire'&&n.b[j]){const count=scorch(s,j)+1;effects.push({kind:'scorch',at:j,n:count});
  n.status=[...(n.status||[]).filter(x=>!(x.kind==='scorch'&&x.at===j)),{kind:'scorch',at:j,owner:s.turn,n:count}];}
 if(shot==='burn'||shot==='shot')effects.push({kind:shot,at:j,piece:s.b[j]});
 effects.push(...(card==='post'?[{kind:'draw'}]:card==='found'?[{kind:'return'}]:card==='pickpocket'?[{kind:'discard'}]:card==='changeling'?[{kind:'trade',army:s.turn}]:placed?[{kind:'place',at:place}]:[]));
 n.loanMask=card==='swap'?0:(s.loanMask>>>1)^(card==='borrow'?3:0);
 n.swapped=Boolean(s.swapped)!==(card==='swap');
 n.lastMove={mover,captured,credit:captured?(defended?enemy(mover):mover):null,clockBonusMs:card==='watch'?5000:0,effects};
 // Unhinged: law {replaces} when the card became a law, null when it played once or was already in force.
 if(fate)n.lastMove.law=fate.law&&fate.held!==card?{replaces:fate.replaces}:null;
 return n;
}
function movePosition(s,i,j,p,defended,shot,effects){
 const n=defended?repel(s,i):advance(s,i,j,p,shot),at=defended?i:hits(s,i,j,shot);
 const captured=at<0?'':s.b[at];
 countLoss(n,captured);
 if(s.status){
  n.status=travel(s,i,j,defended,shot);
  const id=splitAt(s,at)?.id;
  if(id!==undefined)loseLinked(n,new Set([id]),effects);
 }
 return {n,captured};
}
const splitAt=(s,at)=>s.status?.find(x=>x.kind==='split-link'&&x.at===at);
const powerAt=(s,at)=>s.sealedCenter?s.status?.find(x=>x.kind==='power'&&x.at===at)?.power:undefined;
const withoutPieces=(st,squares)=>st.filter(x=>x.kind==='trap'||!squares.includes(x.at));
const armyLosses=(s,army)=>s.losses?.[army]||0;
function countLoss(s,piece){
 if(!piece)return;
 const army=side(piece);
 s.losses={...s.losses,[army]:armyLosses(s,army)+1};
}

// Direct losses are already accounted for by the action. Collateral squares refer to the settled
// locations, including a winner that just moved onto the square vacated by its linked opponent.
function loseLinked(n,ids,effects){
 if(!ids.size)return;
 const collateral=n.status.filter(x=>x.kind==='split-link'&&ids.has(x.id)).map(x=>x.at);
 for(const at of collateral)if(n.b[at]){
  effects.push({kind:'linked-loss',at,piece:n.b[at]});
  countLoss(n,n.b[at]);
  n.b[at]='';
 }
 n.status=withoutPieces(n.status,collateral);
}
function losePieces(n,squares,effects){
 if(!squares.length)return;
 for(const at of squares){countLoss(n,n.b[at]);n.b[at]='';}
 if(!n.status)return;
 const ids=new Set(n.status.filter(x=>x.kind==='split-link'&&squares.includes(x.at)).map(x=>x.id));
 n.status=withoutPieces(n.status,squares);
 loseLinked(n,ids,effects);
}
// Each enemy's attacks depend only on its own power, the settled board and the fixed guns.
// Red Cloak and Plague do not change immediate attacks. The product of these per-piece pools
// is the set of safe results, so sampling independently needs no retries or exponential scan.
function bombPosition(after,army){
 if(CENTER.some(at=>after.b[at]&&!isPawn(after.b[at])))return null;
 const n={...after,b:after.b.slice(),sealedCenter:true,ep:-1,
  status:(after.status||[]).filter(x=>x.kind!=='trap'||!CENTER.includes(x.at))};
 if(n.mode==='hill')n.mode=null;
 const pawns=[],effects=[];
 n.b.forEach((piece,at)=>{if(isPawn(piece))pawns.push({at,piece});});
 losePieces(n,pawns.map(x=>x.at),effects);
 for(const [at,key,rook] of CORNERS)if(n.b[at]!==rook)n.rights=n.rights.replace(key,'');
 for(const owner of ['White','Black']){
  const at=kingSquare(n,owner);
  if(at<0)return null;
  n.status=n.status.filter(x=>!(x.kind==='gun'&&x.at===at));
  n.status.push({kind:'gun',at,owner,plies:PLIES.gun});
 }
 const king=kingSquare(n,army),pool=[];
 for(let at=0;at<64;at++){
  const piece=n.b[at];
  if(!piece)continue;
  const type=piece.toLowerCase(),owner=side(piece),old=powerAt(n,at);
  const powers=(old?[old]:BOMB_POWERS[type]).filter(power=>owner===army||!targets(n,at,null,true,power).includes(king));
  if(!powers.length)return null;
  const statuses=type==='k'?['gun']:'nr'.includes(type)?['taunt','sick']:['taunt'];
  pool.push({at,owner,powers,statuses});
 }
 return {n,pool,effects,pawns};
}
function resolveBomb(after,army,replay,random){
 const result=bombPosition(after,army);
 if(!result)return null;
 const {n,pool,effects,pawns}=result;
 const roll=choices=>choices.length===1?choices[0]:choices[Math.floor(random()*choices.length)];
 const bomb=replay??pool.map(({at,powers,statuses})=>({at,power:roll(powers),kind:roll(statuses)}));
 if(bomb.length!==pool.length||pool.some(({at,powers,statuses},i)=>
  bomb[i]?.at!==at||!powers.includes(bomb[i].power)||!statuses.includes(bomb[i].kind)))return null;
 for(const [i,{at,power,kind}] of bomb.entries()){
  n.status=n.status.filter(x=>x.at!==at||x.kind!=='power'&&x.kind!==kind);
  const owner=pool[i].owner;
  n.status.push({kind:'power',at,power},{kind,at,owner,plies:PLIES[kind]});
 }
 const wipe={kind:'pawn-wipe',pawns,linked:effects.map(({at,piece})=>({at,piece})),firstSeal:!after.sealedCenter};
 n.lastMove={...after.lastMove,bomb,effects:[...after.lastMove.effects,...effects,wipe]};
 return n;
}
// Piece statuses after the board move of i to j: the mover's travel to j, a castling rook's to its new square, an Understudy
// partner's to i; a captured piece's (en passant too) and a repelled attacker's vanish. Snares stay. A new array.
function travel(s,i,j,defended,shot){const b=s.b,p=b[i];if(!s.status)return [];if(defended)return s.status.filter(x=>x.kind==='trap'||x.at!==i);
 if(shot)return s.status.filter(x=>x.kind==='trap'||!(shot!=='fire'&&x.at===j)); // a ranged move: the mover stays, a burned pawn's go
 const own=!!b[j]&&side(b[j])===side(p),pawn=p.toLowerCase()==='p'&&j===s.ep&&!b[j]&&Math.abs(i%8-j%8)===1?j+(side(p)==='White'?8:-8):-1,
  rook=p.toLowerCase()==='k'&&Math.abs(i-j)===2&&!b[j]?(j>i?i+3:i-4):-1;
 return s.status.filter(x=>x.kind==='trap'||!(x.at===j&&!own)&&x.at!==pawn).map(x=>{if(x.kind==='trap')return x;
  const at=x.at===i?j:own&&x.at===j?i:x.at===rook?(i+j)/2:x.at;return at===x.at?x:{...x,at};});}
// Love Potion: kings, queens and Dragons are immune to conversion.
const charmCheck=(n,j,army)=>targets(n,j,null,true).includes(n.b.indexOf(army==='White'?'k':'K'));
const convertible=(b,j,army)=>near(j).filter(q=>b[q]&&side(b[q])!==army&&!'kqd'.includes(b[q].toLowerCase()));
function defectQueen(b,st,queen,army,fx){
 const at=[queen,...st.filter(x=>x.kind==='follower'&&x.owner===army).map(x=>x.at)];
 for(const q of at)if(b[q])b[q]=flip(b[q]);
 fx.push({kind:'defect',at});
 return st.filter(x=>!(x.kind==='charm'&&x.at===queen)&&!(x.kind==='follower'&&x.owner===army));
}
// Snare squares for army on n: the empty squares of its half (ranks 1-4 for White) that hold none of its own snares.
// seat: the seat hiding it; only its own traps are excluded (under a Treaty or a loan the other seat's are hidden from it).
function snareSquares(n,army,seat){const lo=army==='White'?32:0,out=[];for(let q=lo;q<lo+32;q++)if(!n.b[q]&&!blocked(n,q)&&!(n.status||[]).some(x=>x.kind==='trap'&&x.at===q&&x.seat===seat))out.push(q);return out;}
// The state as the seat to move sees it online: the other seat's traps removed. Legality and picks read only this, so a
// server reject never tells a seat about a snare it cannot see.
const seen=s=>{if(!s.status)return s;const me=controller(s,s.turn);return s.status.some(x=>x.kind==='trap'&&x.seat!==me)?{...s,status:s.status.filter(x=>x.kind!=='trap'||x.seat===me)}:s;};
// Piece statuses have already travelled. Only ordinary landings trigger movement effects.
function statusStep(s,n,j,card,captured,place,mover,fx,equipAt=j,from=-1){const army=s.turn,b=n.b;let st=n.status||[],follower=null,grow=false;
 const add=x=>{st=st.filter(y=>!(y.kind===x.kind&&y.at===x.at&&y.seat===x.seat));st.push(x);},mine=at=>!!b[at]&&side(b[at])===army;
 if(mine(j)&&b[j].toLowerCase()==='k'){
  const foe=enemy(army),queen=armyPiece('q',foe);
  for(const at of near(j))if(b[at]===queen&&st.some(x=>x.kind==='charm'&&x.at===at))st=defectQueen(b,st,at,foe,fx);
 }
 let charm=b[j]&&b[j].toLowerCase()==='q'&&side(b[j])===army&&(card==='potion'||st.some(x=>x.kind==='charm'&&x.at===j));
 if(charm){if(charmCheck(n,j,army)){st=defectQueen(b,st,j,army,fx);charm=false;}
  else if(card!=='drummer'&&card!=='snare'&&Number.isInteger(place)&&convertible(b,j,army).includes(place)){
   b[place]=flip(b[place]);follower=place;st=st.filter(x=>!(x.kind==='follower'&&x.at===place));fx.push({kind:'convert',at:place,piece:b[place]});}}
 if(j>=0&&(card==='duckling'||st.some(x=>x.kind==='cygnet'&&x.at===j))){const old=st.find(x=>x.kind==='cygnet'&&x.at===j);st=st.filter(x=>x!==old);
  if(isPawn(b[j])){const count=(old?old.n:0)+(captured?1:0);if(count>=2)grow=true;else st.push({kind:'cygnet',at:j,owner:side(b[j]),n:count});}}
 // Transformations happen before the plague ticks. Bishops, queens and Dragons are immune.
 st=st.filter(x=>x.kind!=='sick'||plagueVulnerable(b[x.at]));
 const dead=[];st=st.flatMap(x=>x.plies==null?[x]:x.plies>1?[{...x,plies:x.plies-1}]:(x.kind==='sick'&&dead.push(x.at),[]));
 for(const at of dead)if(b[at])fx.push({kind:'die',at,piece:b[at]});
 n.status=st;losePieces(n,dead,fx);st=n.status;
 const sn=b[j]&&side(b[j])===army&&st.find(x=>x.kind==='trap'&&x.at===j&&x.owner!==army);
 if(sn){const p=b[j];if(p.toLowerCase()==='k'){st=st.filter(x=>x!==sn);fx.push({kind:'spring',at:j,piece:p,result:'cleared',by:sn.seat});}
  else{
   const trial={...n,b:b.slice(),status:st.filter(x=>x!==sn)},losses=[];
   losePieces(trial,[j],losses);
   const held=!kingSafe(trial,army)||card===NUCLEAR_BOMB&&!bombPosition(trial,army);
   fx.push({kind:'spring',at:j,piece:p,result:held?'held':'sprung',by:sn.seat});
   if(!held){for(const at of [j,...losses.map(e=>e.at)])b[at]='';n.losses=trial.losses;st=trial.status;fx.push(...losses);grow=false;}
  }}
 // The existing mark travels and ticks with its bishop. A queen capture renews even its last ply.
 if(mine(j)&&isBishop(b[j])){
  const mark=s.status?.find(x=>x.kind==='concealed'&&x.at===from);
  if(card==='sniper'||mark&&captured.toLowerCase()==='q')
   add({kind:'concealed',at:j,owner:army,seat:mark?.seat??mover,plies:mark&&captured.toLowerCase()==='q'?2:6});
 }
 st=st.filter(x=>x.kind!=='concealed'||isBishop(b[x.at])&&side(b[x.at])===x.owner);
 if(CARD_STATUS[card]&&mine(equipAt))add({kind:CARD_STATUS[card],at:equipAt,owner:army,plies:PLIES[CARD_STATUS[card]]});
 if(card==='potion'&&charm&&mine(j))add({kind:'charm',at:j,owner:army,plies:PLIES.charm});
 if(follower!==null&&mine(follower)){const ch=st.find(x=>x.kind==='charm'&&x.at===j);if(ch)add({kind:'follower',at:follower,owner:army,plies:ch.plies});}
 if(card==='snare'&&snareSquares({b,status:st},army,mover).includes(place)){add({kind:'trap',at:place,owner:army,seat:mover});fx.push({kind:'trap',at:place});}
 st=st.filter(x=>x.kind==='trap'||b[x.at]&&(x.kind!=='sick'||plagueVulnerable(b[x.at])));
 for(const x of st.filter(y=>y.kind==='sick'))for(const q of near(x.at))if(plagueVulnerable(b[q])&&!st.some(y=>y.kind==='sick'&&y.at===q))
  st.push({kind:'sick',at:q,owner:x.owner,plies:PLIES.sick});
 if(grow&&isPawn(b[j])){st=st.filter(x=>!(x.kind==='shield'&&x.at===j));fx.push({kind:'grow',at:j});}
 if(n.ep>=0&&!b[j])n.ep=-1; // the double-stepped pawn died
 for(const [pos,key,rook] of CORNERS)if(b[pos]!==rook)n.rights=n.rights.replace(key,'');
 if(st.length||s.status)n.status=st;else delete n.status;
}
// Why a control card cannot be played now ('' when it can). D5: Banners waits while a loan runs ('loan').
// Banners and Treaty wait when the mover also made the previous ply ('twice'), so no seat moves 3 plies in a row.
function locked(s,card){if(card!=='borrow'&&card!=='swap')return '';if(card==='borrow'&&s.loanMask)return 'loan';
 return s.lastMove&&s.lastMove.mover===controller(s,s.turn)?'twice':'';}
// Drummer Boy: the moving army's second-rank squares that are empty after the move and leave its king safe.
// A friendly pawn never exposes its own king, so when the plain move is safe every empty square is.
function placements(s,i,j,p,outcome){const n=resolveMove(s,i,j,p,undefined,outcome),key=s.turn==='White'?'K':'k',lo=s.turn==='White'?48:8,out=[];
 // Statuses: a plague death can expose the king or the pawn's square can still be taken when the pawn lands, so every
 // square is checked on the full move (the pawn is placed before the status step).
 if(s.status){for(let q=lo;q<lo+8;q++){const m=resolveMove(s,i,j,p,'drummer',outcome,q);if(m.lastMove.effects.some(e=>e.kind==='place')&&!threat(m,m.b.indexOf(key),s.turn))out.push(q);}return out;}
 for(let q=lo;q<lo+8;q++)if(!n.b[q])out.push(q);if(!out.length||!threat(n,n.b.indexOf(key),s.turn))return out;
 return out.filter(q=>{const b=n.b.slice();b[q]=s.turn==='White'?'P':'p';return !threat({...n,b},b.indexOf(key),s.turn);});}
// Changeling: the [own, enemy] square pairs of non-king pieces whose swap leaves army's king safe on n, the board after
// the move; a pawn never lands on an end rank. Own squares, then enemy squares, ascending. first: stop at the first pair.
function swapPairs(n,army,first=false){const out=[];for(const [a,b] of tradeCandidates(n,army))if(tradeSafe(n,army,a,b)){out.push([a,b]);if(first)break;}return out;}
// The pairs before the king-safety test (no kings, no pawn onto an end rank), in swapPairs order.
function tradeCandidates(n,army){const own=[],foe=[],out=[];n.b.forEach((p,i)=>{if(p&&p.toLowerCase()!=='k')(side(p)===army?own:foe).push(i);});
 for(const a of own)for(const b of foe)if(!(isPawn(n.b[a])&&endRank(b)||isPawn(n.b[b])&&endRank(a)))out.push([a,b]);return out;}
const tradeMarks=(status,a,b)=>status?.map(x=>x.kind==='trap'?x:x.at===a?{...x,at:b}:x.at===b?{...x,at:a}:x);
function tradeSafe(n,army,a,b){const t=n.b.slice();t[a]=n.b[b];t[b]=n.b[a];
 return kingSafe({...n,b:t,status:n.sealedCenter?tradeMarks(n.status,a,b):n.status},army);}
// Whether a card in hand can be played now: a world card needs its id woken and another (or no) world in force, Banners and
// Treaty follow locked(), and Lost and Found needs a used card to return (used = the seat's used pile).
function cardReady(s,id,used=[]){return typeof id==='string'&&Object.hasOwn(cards,id)&&(cards[id][0]!==5||(!!s&&(s.woken||[]).includes(id)&&s.mode!==id&&!(id==='hill'&&s.sealedCenter)))&&!(s&&locked(s,id))&&(id!=='found'||used.length>0)&&!(id==='sniper'&&s?.status?.some(x=>x.kind==='concealed'&&side(s.b[x.at])===s.turn));}
// A move is legal when its won outcome leaves the mover's king safe (a duel that could expose it never opens: duelOpens).
// Changeling: the move must be legal on its own (a swap never rescues the king) and leave at least one safe pair.
// Status cards move only their own pieces (PIECE_OF); Blunderbuss's own move never castles; Snare needs a square for its snare.
// Red Cloak: when a plain move can capture the cloaked piece, every legal move must capture it (cloakForced).
function legal(s,i,card,promo){const out=plainLegal(s,i,card,promo);if(!out.length||!s.status)return out;const forced=cloakForced(s);return forced.size?out.filter(j=>forced.has(hits(s,i,j,ranged(s,i,j,card)))):out;}
function plainLegal(s0,i,card,promo){if(card===SPLIT_CROWN||card==='sniper'&&!cardReady(s0,card)||card==='hill'&&s0.sealedCenter||side(s0.b[i])!==s0.turn||locked(s0,card))return [];if(PIECE_OF[card]&&!PIECE_OF[card].includes(s0.b[i].toLowerCase()))return [];if(card==='dragon'&&!fusable(s0,i))return [];
 const s=seen(s0);return targets(s,i,card).filter(j=>{
  if(s.b[j].toLowerCase()==='k')return false;
  if(card==='blunder'&&Math.abs(i-j)===2&&!s.b[j])return false;
  if(PIECE_OF[card]&&card!=='blunder'&&ranged(s,i,j))return false;
  if(card==='dragon'){const dx=Math.abs(i%8-j%8),dy=Math.abs((i>>3)-(j>>3));return dx*dy===2&&side(s.b[j])!==s.turn&&fuseBishops(s,i,j).length>0;} // a plain knight jump only
  if(promotionAt(s,i,j)&&promo===undefined)return PROMOTIONS.some(p=>canFinishMove(s,i,j,p,card));
  return canFinishMove(s,i,j,promo,card);
 });}
function canFinishMove(s,i,j,p,card){
 if(card==='drummer')return placements(s,i,j,p).length>0;
 const n=resolveMove(s,i,j,p,card);
 if(!safeMoveOutcome(n,s.turn,card)&&!safeConversions(s,i,j,p,card,n).length)return false;
 return card!=='snare'||snareSquares(n,s.turn,controller(s,s.turn)).length>0;
}
// The square a move i to j captures on (en passant: the passed pawn), or -1.
function hits(s,i,j,shot=ranged(s,i,j)){const p=s.b[i];if(shot==='fire')return -1;if(s.b[j])return side(s.b[j])!==side(p)?j:-1;return p.toLowerCase()==='p'&&j===s.ep&&Math.abs(i%8-j%8)===1?j+(side(p)==='White'?8:-8):-1;}
// The cloaked square the side to move must capture on, or -1. Cached per state and board (CPU: legal() runs it per piece).
const cloakCache=new WeakMap();
function cloakForced(s){const cloaks=s.status.filter(x=>x.kind==='taunt'&&s.b[x.at]&&side(s.b[x.at])!==s.turn);if(!cloaks.length)return NO_LAWS;
 const key=s.b.join(',')+s.ep+s.turn,hit=cloakCache.get(s);if(hit&&hit.key===key&&hit.status===s.status)return hit.v;
 const marked=new Set(cloaks.map(x=>x.at)),v=new Set();
 for(let k=0;k<64&&v.size<marked.size;k++)if(side(s.b[k])===s.turn)
  for(const j of plainLegal(s,k,null)){const at=hits(s,k,j);if(marked.has(at))v.add(at);}
 cloakCache.set(s,{key,v,status:s.status});return v;}
// Pick phase: the squares the mover picks from after moving i to j with card (Drummer Boy placements, Snare squares, or a
// charmed queen's conversions when she gives no check); [] when the move needs no pick. Never reads the other army's snares.
function picks(s0,i,j,p,card,outcome){const s=seen(s0);if(card==='drummer')return placements(s,i,j,p,outcome);
 if(card==='dragon'){const B=side(s.b[i])==='White'?'B':'b';return outcome==='defended'||s.b.filter(x=>x===B).length<2?[]:fuseBishops(s,i,j,p,outcome);}
 if(card==='snare')return snareSquares(resolveMove(s,i,j,p,undefined,outcome),s.turn,controller(s,s.turn));if(outcome==='defended')return [];
 return safeConversions(s,i,j,p,card);}
// A conversion can be the move's only defense. Offer choices only after simulating the complete turn.
const safeMoveOutcome=(n,army,card)=>kingSafe(n,army)&&(card!=='changeling'||swapPairs(n,army,true).length>0)&&
 (card!==NUCLEAR_BOMB||!!bombPosition(n,army));
function safeConversions(s,i,j,p,card,base){
 if(card==='drummer'||card==='snare'||s.b[i]?.toLowerCase()!=='q'||!(card==='potion'||marked(s,i,'charm')))return [];
 const {n}=movePosition(s,i,j,p,false,ranged(s,i,j,card),[]);
 n.laws=(base||resolveMove(s,i,j,p,card)).laws;
 if(n.b[j].toLowerCase()!=='q'||charmCheck(n,j,s.turn))return [];
 return convertible(n.b,j,s.turn).filter(at=>safeMoveOutcome(resolveMove(s,i,j,p,card,undefined,at),s.turn,card));
}
// Here Be Dragons: played on one of exactly two knights of the army, which has a bishop to lose.
function fusable(s,i){const w=side(s.b[i])==='White',N=w?'N':'n';return s.b[i]===N&&s.b.filter(x=>x===N).length===2&&s.b.includes(w?'B':'b');}
// The bishops whose loss keeps the king safe after the fusing move i to j (the whole move is simulated, statuses included).
function fuseBishops(s,i,j,p,outcome){const B=side(s.b[i])==='White'?'B':'b',out=[];
 s.b.forEach((x,q)=>{if(x!==B)return;const n=resolveMove(s,i,j,p,'dragon',outcome,q);
  if(n.lastMove.effects.some(e=>e.kind==='fuse')&&kingSafe(n,s.turn))out.push(q);});return out;}

const armyPiece=(type,army)=>army==='White'?type.toUpperCase():type;
const SPLIT_TYPES=['r','b','n'];
const forcedCapture=s=>s.status&&cloakForced(s).size>0;
function splitPosition(s,squares){
 const n={...s,b:s.b.slice(),turn:enemy(s.turn),ep:-1,loanMask:s.loanMask>>>1,swapped:!!s.swapped,
  status:withoutPieces(s.status||[],squares)};
 // Remove rights invalid on the input or touched by the action, including a new rook's square.
 for(const [at,key,rook] of CORNERS)if(s.b[at]!==rook||squares.includes(at))n.rights=n.rights.replace(key,'');
 return n;
}
// All queens and type combinations share the same safety scan. The first piece occupies the
// queen's square, and queens have no sickness or link to remove. Neither the queen's old marks
// nor a new infection can affect attacks on the caster's king in this timer step.
function castLandings(s,firstOnly=false){
 if(forcedCapture(s))return [];
 const lo=s.turn==='White'?32:0,empty=[];
 for(let at=lo;at<lo+32;at++)if(!s.b[at]&&!blocked(s,at))empty.push(at);
 if(!empty.length)return [];
 const n=splitPosition(s,[]),block=armyPiece('b',s.turn);
 statusStep(s,n,-1,null,'',null,controller(s,s.turn),[]);
 if(kingSafe(n,s.turn))return firstOnly?empty.slice(0,1):empty;
 const out=[];
 for(const at of empty){
  n.b[at]=block;
  if(kingSafe(n,s.turn)){out.push(at);if(firstOnly)break;}
  n.b[at]='';
 }
 return out;
}
function castSquares(s,from){
 return s.b[from]===armyPiece('q',s.turn)?castLandings(s):[];
}
function castOutcomes(s,from,to){
 const squares=castSquares(s,from);
 const landings=to===undefined?squares:squares.includes(to)?[to]:[];
 const out=[];
 for(const at of landings)for(const first of SPLIT_TYPES)for(const second of SPLIT_TYPES)
  if(first!==second)out.push({at,first,second});
 return out;
}
function splitPartner(s,from){
 const mark=splitAt(s,from);
 return mark?(s.status.find(x=>x.kind==='split-link'&&x.id===mark.id&&x.at!==from)?.at??-1):-1;
}
function mergeLegal(s,from,to){
 return inBoard(from)&&inBoard(to)&&side(s.b[from])===s.turn&&side(s.b[to])===s.turn&&
  splitPartner(s,from)===to&&!forcedCapture(s)&&kingSafe(resolveSplit(s,{t:'merge',from,to}),s.turn);
}
// Only commit an authorized action. Casts take an explicit legal outcome for pure simulations,
// or draw one at the authority. Each committed cast gets a new ID even after all older pairs die.
function resolveSplit(s,{t,from,to},cast){
 const mover=controller(s,s.turn),effects=[];
 const n=splitPosition(s,[from,t==='cast'?cast.at:to]);
 let split;
 if(t==='cast'){
  const {at,first,second}=cast,id=(s.splitId||0)+1;
  n.b[from]=armyPiece(first,s.turn);n.b[at]=armyPiece(second,s.turn);
  n.splitId=id;n.status.push({kind:'split-link',at:from,id},{kind:'split-link',at,id});
  split={id,at,first,second};
 }else{
  n.b[from]='';n.b[to]=armyPiece('q',s.turn);
  split={id:splitAt(s,from).id};
 }
 statusStep(s,n,-1,null,'',null,mover,effects);
 n.lastMove={mover,captured:'',credit:null,clockBonusMs:0,effects,split};
 return n;
}
const oblivionRisk=(s,army=s.turn)=>Math.min(50,10+5*armyLosses(s,army));
function refuseMove(s){
 const mover=controller(s,s.turn),effects=[];
 const n={...s,b:s.b.slice(),turn:enemy(s.turn),ep:-1,loanMask:s.loanMask>>>1,swapped:!!s.swapped};
 if(s.status)statusStep(s,n,-1,null,'',null,mover,effects);
 n.lastMove={mover,captured:'',credit:null,clockBonusMs:0,effects,outcome:'refused'};
 return n;
}

// Project only committed positions. Each bishop must independently attack a king to be revealed.
const concealment=s=>(s.status||[]).filter(x=>x.kind==='concealed'&&isBishop(s.b[x.at]));
function hiddenBishops(s,seat){
 const marks=concealment(s).filter(x=>x.seat!==seat);
 const tick=marks.length&&s.mode==='oblivion'?refuseMove(s):null;
 return marks.filter(({at})=>{
  const army=side(s.b[at]),foe=enemy(army);
  return !targets(s,at,null,true).includes(kingSquare(s,foe))&&
   !(tick&&foe===s.turn&&tick.b[at]===s.b[at]&&targets(tick,at,null,true).includes(kingSquare(tick,foe)));
 }).map(x=>x.at);
}
function sniperView(s,seat){
 if(!s||Object.hasOwn(s,'sniperFog'))return s;
 const marks=concealment(s);
 if(!marks.some(x=>x.seat!==seat))return s;
 const at=hiddenBishops(s,seat);
 const b=s.b.slice();
 for(const q of at)b[q]='';
 return {...s,b,status:s.status.filter(x=>x.kind==='trap'||!at.includes(x.at)&&(x.kind!=='concealed'||x.seat===seat)),
  sniperFog:!!at.length,sniperCheck:!kingSafe(s,s.turn),
  ...(s.mode==='oblivion'&&{oblivionGuaranteed:!kingSafe(s,s.turn)||!kingSafe(refuseMove(s),s.turn)})};
}
// A record keeps its original privacy even if the bishop is later revealed, captured or expires.
function sniperMoveSeat(s,action){
 const mark=concealment(s).find(x=>x.at===action.from||
  x.at===action.to&&(action.t==='merge'||side(s.b[action.to])===s.turn));
 return mark?.seat??(action.card==='sniper'?controller(s,s.turn):undefined);
}
function sniperMask(record,seat){
 const {privateSeat, privacy, from, to, ...rest}=record;
 return privateSeat&&seat!==privateSeat?{...rest,from:null,to:null,hidden:true}:{...rest,from,to};
}
// Coordinates can also occur in placement, trade and collateral effects.
function effectSquares(e){
 return [e.at,e.a,e.b,e.lost,e.pawns?.map(x=>x.at),e.linked?.map(x=>x.at)].flat().filter(Number.isInteger);
}
function sniperSecrets(before,after,action,effects){
 const marks=concealment(before);
 const next=concealment(after);
 if(!marks.length&&!next.length&&action.card!=='sniper')return undefined;
 return Object.fromEntries(['White','Black',null].map(seat=>{
  const at=new Set([...hiddenBishops(before,seat),...hiddenBishops(after,seat)]);
  const mover=sniperMoveSeat(before,action);
  if(mover&&mover!==seat){at.add(action.from);at.add(action.to);}
  // A swap can move a bishop on its last concealed ply, before the mark can be read in the new state.
  for(const e of effects)if(e.kind==='trade'){
   if(at.has(e.a)||at.has(e.b)){at.add(e.a);at.add(e.b);}
  }
  return [seat,[...at]];
 }));
}
function sniperFightView(fight,seat){
 if(!fight)return fight;
 const {privacy,...view}=fight;
 if(privacy?.[seat]?.some(at=>at===view.from||at===view.to)){
  view.from=view.to=null;
  if(Object.hasOwn(view,'place'))view.place=null;
  view.hidden=true;
 }
 return view;
}
function sniperMoveView(move,seat,secrets){
 if(!move)return move;
 const at=(secrets||move.privacy)?.[seat]||[];
 const masked=sniperMask(move,seat);
 if(masked.bomb)masked.bomb=masked.bomb.filter(x=>!at.includes(x.at));
 if(masked.effects)masked.effects=masked.effects.filter(e=>!effectSquares(e).some(q=>at.includes(q)));
 return masked;
}
function oblivionChance(s,{t,from,to,card,promo,place}){
 if(s.mode!=='oblivion'||t!=='move'||!s.b[from]||s.b[from].toLowerCase()==='k')return 100;
 const visible=sniperView(s,controller(s,s.turn));
 if(visible.oblivionGuaranteed??(!kingSafe(s,s.turn)||!kingSafe(refuseMove(s),s.turn)))return 100;
 const publicState=visible.status?{...visible,status:visible.status.filter(x=>x.kind!=='trap')}:visible;
 if(!kingSafe(publicState,s.turn)||!kingSafe(refuseMove(publicState),s.turn))return 100;
 // No future plague deaths in the estimate. Other statuses still tick and may expire.
 const forecast=publicState.status?{...publicState,status:publicState.status.map(x=>x.kind==='sick'&&x.plies<=2?{...x,plies:3}:x)}:publicState;
 const shot=ranged(forecast,from,to,card),at=shot?from:to;
 // Nuclear Bomb rolls its board and survivor powers only after the underlying move succeeds.
 const n=resolveMove(forecast,from,to,promo||undefined,card||undefined,null,place??undefined);
 if(side(n.b[at])!==s.turn)return 100;
 for(let i=0;i<64;i++){
  const p=n.b[i];
  if(side(p)!==n.turn)continue;
  const ep=isPawn(p)&&n.ep>=0&&n.ep+(n.turn==='White'?8:-8)===at;
  const target=ep?n.ep:at;
  if(hits(n,i,target)===at&&targets(n,i).includes(target)&&legal(n,i).includes(target))return 100-oblivionRisk(s);
 }
 return 100;
}
function oblivionOutcome(s,action,random){
 const chance=oblivionChance(s,action);
 return chance<100&&random()<(100-chance)/100?'refused':null;
}
function oblivionRouteOdds(s,from,to,card,promo){
 s=sniperView(s,controller(s,s.turn));
 const chances=new Set();
 const promos=promo?[promo]:promotionAt(s,from,to)?promotionChoices(s,from,to,card):[null];
 for(const p of promos){
  const places=picks(s,from,to,p||undefined,card||undefined);
  for(const place of places.length?places:[null])chances.add(oblivionChance(s,{t:'move',from,to,card,promo:p,place}));
 }
 return [...chances].sort((a,b)=>a-b);
}

function resolveAction(s,action,{outcome,cast,bomb,random=Math.random}={}){
 if(action.t==='move'){
  // A recorded outcome (null for a successful move) bypasses the roll on replay.
  if(outcome===undefined)outcome=oblivionOutcome(s,action,random);
  if(outcome==='refused')return refuseMove(s);
  const n=resolveMove(s,action.from,action.to,action.promo||undefined,action.card||undefined,outcome,action.place??undefined);
  return action.card===NUCLEAR_BOMB?resolveBomb(n,s.turn,bomb,random):n;
 }
 if(action.t!=='cast'&&action.t!=='merge')return null;
 if(action.t==='cast'){
  if(!inBoard(action.to))return null;
  if(!cast){
   const pool=castOutcomes(s,action.from,action.to);
   if(!pool.length)return null;
   cast=pool[Math.floor(random()*pool.length)];
  }
  if(cast.at!==action.to)return null;
 }
 return resolveSplit(s,action,cast);
}
const promotionAt=(s,from,to)=>isPawn(s.b[from])&&endRank(to);
const PROMOTIONS=['q','r','b','n'];
// Call with a legal move base. Its destination is known to work for at least one piece.
function promotionChoices(s,from,to,card){
 const visible=seen(s);
 return PROMOTIONS.filter(p=>canFinishMove(visible,from,to,p,card??undefined));
}
const actionCard=action=>action.t==='cast'?SPLIT_CROWN:action.t==='move'?action.card??null:null;
function actionLegal(s,action,hand=[],used=[]){
 const {t,from,to,promo=null,place=null}=action,card=actionCard(action);
 if(!inBoard(from)||card!==null&&(!hand.includes(card)||!cardReady(s,card,used)))return false;
 if(t==='cast')return inBoard(to)&&castSquares(s,from).includes(to);
 if(t==='merge')return mergeLegal(s,from,to);
 if(t!=='move'||!inBoard(to)||(promotionAt(s,from,to)?!PROMOTIONS.includes(promo):promo!==null)||
   !legal(s,from,card??undefined,promo??undefined).includes(to))return false;
 const choices=picks(s,from,to,promo??undefined,card??undefined);
 return choices.length?choices.includes(place):place===null;
}
// Move bases share their weight across promotion and placement choices, and each queen
// has one cast base regardless of how many squares are available.
function* actionBases(s,card,checkpoints=false){
 if(card===SPLIT_CROWN){
  const queen=armyPiece('q',s.turn);
  if(s.b.includes(queen)&&castLandings(s,true).length)
   for(let from=0;from<64;from++)if(s.b[from]===queen)yield {t:'cast',from};
  return;
 }
 for(let from=0;from<64;from++){
  if(checkpoints&&side(s.b[from])===s.turn)yield null;
  for(const to of legal(s,from,card??undefined))yield {t:'move',from,to,card};
 }
 if(card===null&&s.status)for(const mark of s.status){
  if(mark.kind!=='split-link')continue;
  const from=mark.at,to=splitPartner(s,from);
  if(mergeLegal(s,from,to))yield {t:'merge',from,to};
 }
}
// Seat-visible engine state, that seat's hand, and its used cards. Each result can be submitted
// as-is; a planner may simulate each visible legal cast outcome separately on a copy.
// Checkpoints let a yielding caller pause even during a scan that finds no legal actions.
function* legalActions(s,hand=[],used=[],checkpoints=false){
 for(const card of [null,...new Set(hand.filter(id=>cardReady(s,id,used)))])for(const action of actionBases(s,card,checkpoints)){
  if(!action){yield null;continue;}
  if(action.t==='cast'){
   for(const to of castSquares(s,action.from))yield {...action,to};
   continue;
  }
  if(action.t==='merge'){yield action;continue;}
  const {from,to}=action,promos=promotionAt(s,from,to)?promotionChoices(s,from,to,card):[null];
  for(const promo of promos){
   const places=picks(s,from,to,promo??undefined,card??undefined);
   for(const place of places.length?places:[null])yield {...action,promo,place};
  }
 }
}
// CPU (design R1): a card whose moves the no-card scan already covers adds nothing to "is there a legal action":
// a law already in force, or a card that only makes a normal move (its effect, world or loan never changes
// which moves are legal; Changeling only removes moves). Pandemonium is never skipped: playing it clears the laws; nor is any world card while
// Pandemonium rules with laws in force, since replacing it clears them too.
// Dragon fusion can survive a plague tick or remove an opposing linked sacrifice.
const PLAIN=new Set(['watch','post','found','pickpocket','changeling','borrow','swap','duel','race','hill','oblivion','tin','cloak','duckling','snare','plague','sniper']);
const adds=(s,card)=>(!PLAIN.has(card)||cards[card][0]===5&&s.mode==='chaos'&&!!(s.laws||[]).length)&&!(s.laws||[]).includes(card);
// Order: 1. Claim the Throne for the side to move (its king held a centre square through the other side's ply
// and is not in check); 2. Crown Run for the side that just moved; 3. mate or stalemate over the hand.
// withNull false: the caller already knows the no-card scan has no move (the server's later end-check chunks).
function objectiveWinner(s){const prev=enemy(s.turn),own=kingSquare(s,s.turn),king=kingSquare(s,prev);
 if(s.mode==='hill'&&!s.sealedCenter&&CENTER.includes(own)&&!threat(s,own,s.turn))return s.turn;
 if(s.mode==='race'&&(prev==='White'?king<8:king>=56))return prev;
 return null;}
function ending(s,hand=[],withNull=true){const prev=enemy(s.turn),own=kingSquare(s,s.turn),winner=objectiveWinner(s);
 if(winner)return winner+' wins · '+cards[s.mode][1];
 if([...(withNull?[null]:[]),...new Set(hand)].some(card=>(card===null||adds(s,card))&&!actionBases(s,card).next().done))return '';
 return threat(s,own,s.turn)?prev+' wins · checkmate':'Draw · stalemate';}

const REPETITION_DRAW='Draw · threefold repetition', AGREEMENT_DRAW='Draw · agreement';
function repetitionEnPassant(s,hand,used){
 if(!inBoard(s.ep)||s.b[s.ep])return -1;
 const passed=s.ep+(s.turn==='White'?8:-8);
 if(s.b[passed]!==armyPiece('p',enemy(s.turn)))return -1;
 const pawn=armyPiece('p',s.turn), cards=[undefined,...new Set(hand.filter(id=>cardReady(s,id,used)&&adds(s,id)))];
 return s.b.some((p,from)=>p===pawn&&Math.abs(from%8-s.ep%8)===1&&
  cards.some(card=>legal(s,from,card).includes(s.ep)))?s.ep:-1;
}
// Authority only. Card bags can be reordered without changing which random outcomes are possible.
// Deck order matters. Split links name the other square instead of the generated pair number.
function repetitionKey({s,hands,decks,used={}}){
 const seat=controller(s,s.turn), sorted=list=>[...(list||[])].sort();
 const statuses=(s.status||[]).filter(x=>x.kind==='trap'||s.b[x.at]).slice()
  .sort((a,b)=>a.at-b.at||a.kind.localeCompare(b.kind))
  .map(x=>[x.kind,x.at,x.owner??null,x.seat??null,x.plies??null,x.n??null,
   x.kind==='split-link'?splitPartner(s,x.at):x.power??null]);
 const canLock=hands[seat].includes('swap')||!s.loanMask&&hands[seat].includes('borrow');
 const key=[s.b.map(p=>p||'.').join(''),s.turn,sorted(s.rights).join(''),
  repetitionEnPassant(s,hands[seat],used[seat]),Boolean(s.swapped),s.loanMask||0,
  canLock&&s.lastMove?.mover===seat,s.table||null,s.mode||null,sorted(s.woken),sorted(s.laws),statuses,
  ['White','Black'].map(k=>[sorted(hands[k]),decks[k],sorted(used[k])])];
 if(s.mode==='oblivion'||['White','Black'].some(k=>hands[k].includes('oblivion')||decks[k].includes('oblivion')||used[k]?.includes('oblivion')))
  key.push(armyLosses(s,'White'),armyLosses(s,'Black'));
 if(s.sealedCenter)key.push(true);
 return JSON.stringify(key);
}
function countPosition(counts,match){
 const key=repetitionKey(match);
 return (counts[key]=(counts[key]||0)+1);
}

const MATERIAL={p:1,n:3,b:3,r:5,q:9,k:0,d:6};
const material=(s,army)=>s.b.reduce((total,p)=>total+(side(p)===army?MATERIAL[p.toLowerCase()]:0),0);
function actionScore(s0,s,action,outcome){
 if(action.t!=='move'||s.lastMove.outcome==='refused')return {gain:0,scorer:null};
 const lostArmy=outcome==='defended'?s0.turn:enemy(s0.turn);
 const collateral=s.lastMove.effects.reduce((total,e)=>total+(e.kind==='pawn-wipe'?e.pawns.filter(p=>side(p.piece)===lostArmy).length:
  (e.kind==='die'||e.kind==='linked-loss')&&side(e.piece)===lostArmy?MATERIAL[e.piece.toLowerCase()]:0),0);
 const gain=Math.max(0,material(s0,lostArmy)-material(s,lostArmy)-collateral);
 return {gain,scorer:gain?controller(s0,enemy(lostArmy)):null};
}
// One public history row and the same resolved action fields in lastMove.
function actionRecord(s0,s,action,outcome){
 const {t,from,promo}=action,to=t==='cast'?s.lastMove.split.at:action.to;
 const refused=s.lastMove.outcome==='refused';
 const wipe=s.lastMove.effects.find(e=>e.kind==='pawn-wipe');
 const privateSeat=sniperMoveSeat(s0,refused?{...action,card:null}:action);
 return {...(privateSeat&&{privateSeat}),from,to,piece:s0.b[from],captured:s.lastMove.captured,card:refused?null:actionCard(action),outcome:refused?'refused':outcome||null,
  promo:t==='move'&&!refused&&outcome!=='defended'&&promotionAt(s0,from,to)?promo||'q':null,
  army:s0.turn,seat:controller(s0,s0.turn),...(t==='move'?{}:{action:t,split:s.lastMove.split}),
  ...(s.lastMove.bomb?{bomb:s.lastMove.bomb}:{}),...(wipe?{wipe:{pawns:wipe.pawns.length,linked:wipe.linked.length}}:{})};
}
function publicMove({from,to,piece,captured,card,outcome,promo,army,seat,action,split,bomb,wipe,privateSeat,hidden},seq){
 return {seq,from,to,piece,captured,card,outcome,promo,army,seat,...(privateSeat&&{privateSeat}),...(hidden&&{hidden}),...(action?{action,split}:{}),...(bomb?{bomb}:{}),...(wipe?{wipe}:{})};
}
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
  const k=Math.floor(random()*hand.length),[id]=hand.splice(k,1);if(m.fresh&&k===hand.length)m.fresh[other]=false;out.push({kind:'discard',seat:other,id});break;}
 case 'place':out.push({kind:'place',seat,at:e.at});break;
 // trade: a uniform draw among the safe pairs, by rejection (CPU: usually one threat() test, not one per pair).
 case 'trade':{const s=m.s,pool=tradeCandidates(s,e.army);let pair=null;
  while(pool.length){const [c]=pool.splice(Math.floor(random()*pool.length),1);if(tradeSafe(s,e.army,c[0],c[1])){pair=c;break;}}
  if(!pair){out.push({kind:'trade',seat,army:e.army,a:null,b:null});break;}
  const [a,b]=pair,p=s.b[a],pawn=s.ep+(e.army==='White'?-8:8);s.b[a]=s.b[b];s.b[b]=p;
  for(const [pos,key] of [[0,'q'],[7,'k'],[56,'Q'],[63,'K']])if(a===pos||b===pos)s.rights=s.rights.replace(key,'');
  if(s.ep>=0&&(a===pawn||b===pawn))s.ep=-1;
  if(s.status)s.status=tradeMarks(s.status,a,b);out.push({kind:'trade',seat,army:e.army,a,b});break;}
 // grow (Ugly Duckling): a random knight, bishop, rook or queen of the pawn's side; a bishop or queen is cured of the plague.
 case 'grow':{const s=m.s,p=s.b[e.at];if(!isPawn(p)){out.push({kind:'grow',seat,at:e.at,piece:null});break;}
  const t='nbrq'[Math.floor(random()*4)],piece=side(p)==='White'?t.toUpperCase():t;s.b[e.at]=piece;
  if(s.status&&'bq'.includes(t))s.status=s.status.filter(x=>!(x.kind==='sick'&&x.at===e.at));out.push({kind:'grow',seat,at:e.at,piece});break;}
 // Board reports from resolveMove (statuses): nothing left to decide. trap (a placement) and a held spring are private to the owner online.
 case 'trap':case 'spring':case 'die':case 'linked-loss':case 'convert':case 'defect':case 'fuse':case 'burn':case 'scorch':case 'shot':case 'pawn-wipe':out.push({...e,seat});break;
 default:throw new Error('Unknown effect '+e.kind);}}return out;}
// Draws the top card into hand; returns its id, or null when the deck is empty.
function draw(deck,hand){if(!deck.length)return null;const id=deck.pop();hand.push(id);return id;}
// The distinct world ids in a hand that are still dormant, in catalogue order.
function dormant(s,hand){const w=s.woken||[];return WORLDS.filter(id=>hand.includes(id)&&!w.includes(id)&&!(id==='hill'&&s.sealedCenter));}
// Once per turn, after the mover's draw: null when the hand holds no dormant world card; otherwise one die. The roller's
// dormant card with the number that came up wakes (s.woken becomes a new array). Returns {die, sides, woke: id or null}.
function rollWorlds(s,hand,random=Math.random){const d=dormant(s,hand);if(!d.length)return null;const die=1+Math.floor(random()*DIE_SIDES),woke=d.find(id=>worldNo(id)===die)||null;
 if(woke)s.woken=WORLDS.filter(id=>id===woke||(s.woken||[]).includes(id));return {die,sides:DIE_SIDES,woke};}
// Standard timeout: sample no-card actions first, including each merge direction. If those
// are exhausted, sample actions from the ready hand. For a cast, choose a square after
// choosing the queen. The piece types are rolled at resolution.
function randomAction(s,random=Math.random,hand=[]){
 for(const pool of [[null],[...new Set(hand)]]){
  const actions=pool.flatMap(card=>[...actionBases(s,card)]);
  if(!actions.length)continue;
  const action=actions[Math.floor(random()*actions.length)];
  if(action.t==='cast'){
   const squares=castSquares(s,action.from);
   return {...action,to:squares[Math.floor(random()*squares.length)]};
  }
  if(action.t!=='move')return action;
  const {from,to,card}=action,promo=promotionAt(s,from,to)?promotionChoices(s,from,to,card)[0]:null;
  const places=picks(s,from,to,promo??undefined,card??undefined);
  return {...action,promo,place:places.length?places[Math.floor(random()*places.length)]:null};
 }
 return null;
}
function shuffle(list){const a=list.slice();for(let i=a.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[a[i],a[j]]=[a[j],a[i]];}return a;}
