'use strict';
const test=require('node:test'), assert=require('node:assert/strict');
const src=require('node:fs').readFileSync(require.resolve('../game.js'),'utf8');
const {cards,start,legal,resolveMove,controller,ending}=new Function(src+';return {cards,start,legal,resolveMove,controller,ending}')();
function board(extra){const s=start();s.rights='';s.b.fill('');Object.assign(s.b,{0:'k',63:'K'},extra);return s;}
function move(s,i,j,card,p,outcome){assert.ok(legal(s,i,card).includes(j),`${card||'chess'}: ${i} → ${j}`);return resolveMove(s,i,j,p,card,outcome);}
test('27 distinct cards',()=>assert.equal(Object.keys(cards).length,27));
for(const [card,p,i,j,extra] of [
 ['relay','N',35,27],['slip','B',35,36],['vault','R',35,19,{27:'P'}],['ram','P',35,27,{27:'p'}],
 ['echo','N',35,17],['anchor','B',35,51],['escort','P',54,45],['ferryman','N',33,38],
 ['mirror','B',35,36],['orbit','Q',35,18]
])test(card+' offers a distinct move',()=>{const s=board({[i]:p,...extra});assert.ok(!legal(s,i).includes(j));assert.equal(move(s,i,j,card).b[j],p);});
test('phoenix leaves a pawn; preview includes its shield',()=>{const s=board({63:'',55:'K',48:'r',52:'N',35:'p'});assert.ok(!legal(s,52).includes(35));const n=move(s,52,35,'phoenix');assert.equal(n.b[52],'P');assert.equal(s.b[52],'N');s.mode='duel';assert.ok(!legal(s,52,'phoenix').includes(35));});
test('borrow flips both controllers for exactly the next two plies',()=>{let s=move(start(),52,36,'borrow');for(const [i,j] of [[12,28],[62,45]]){assert.equal(controller(s,'White'),'Black');assert.equal(controller(s,'Black'),'White');s=move(s,i,j);}assert.equal(s.turn,'Black');assert.equal(controller(s,'Black'),'Black');});
test('swap persists, ordinary army order and mate message survive',()=>{let s=start();for(const [i,j,c] of [[53,45,'swap'],[12,28],[54,38],[3,39]])s=move(s,i,j,c);assert.equal(controller(s,'Black'),'White');assert.equal(ending(s),'Black wins · checkmate');});
test('swap on the mating ply records the seat that delivered mate',()=>{let s=start();for(const [i,j,c] of [[53,45],[12,28],[54,38],[3,39,'swap']])s=move(s,i,j,c);assert.equal(ending(s),'Black wins · checkmate');assert.equal(s.lastMove.mover,'Black');assert.equal(controller(s,'Black'),'White');});
test('loan expiry preserves a treaty; watch credits the acting seat',()=>{let s=move(start(),52,36,'borrow');s=move(s,12,28,'swap');assert.equal(controller(s,'White'),'White');s=move(s,62,45,'watch');assert.equal(controller(s,'White'),'Black');assert.deepEqual(s.lastMove,{mover:'White',captured:'',credit:null,clockBonusMs:5000});});
test('duel: defended capture spends a borrowed ply and keeps defender',()=>{let s=board({35:'P',26:'p'});s.mode='duel';s.loanMask=1;const n=move(s,35,26,null,undefined,'defended');assert.equal(n.b[26],'p');assert.equal(n.b[35],'');assert.equal(controller(n,'White'),'White');assert.deepEqual(n.lastMove,{captured:'P',credit:'White',mover:'Black',clockBonusMs:0});});
test('opening perft depth 3',()=>{function count(s,d){if(!d)return 1;return s.b.reduce((n,_,i)=>n+legal(s,i).reduce((m,j)=>m+count(resolveMove(s,i,j),d-1),0),0);}assert.equal(count(start(),3),8902);});
test('castling, underpromotion, en passant and stalemate',()=>{let s=board({63:'R',60:'K'});s.rights='K';assert.equal(move(s,60,62).b[61],'R');assert.equal(move(board({9:'P'}),9,1,null,'n').b[1],'N');s=board({28:'P',27:'p'});s.ep=19;assert.equal(move(s,28,19).b[27],'');s=board({63:'',18:'K',17:'Q'});s.turn='Black';assert.equal(ending(s),'Draw · stalemate');});
// Intended (user, 2026-12-11): a pawn that Cold Feet or Broken Compass steps back onto its own home rank promotes. Chaos, not a bug.
test('a pawn stepping back onto its own home rank promotes (Cold Feet, Broken Compass)',()=>{let s=board({49:'P',57:''});assert.equal(move(s,49,57,'retreat').b[57],'Q');assert.equal(move(s,49,57,'compass','n').b[57],'N');s=board({14:'p',63:'',55:'K'});s.turn='Black';assert.equal(move(s,14,6,'retreat').b[6],'q');assert.equal(move(s,14,6,'compass','r').b[6],'r');});
