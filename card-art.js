'use strict';
// Small relief prints. Each plate has its own composition; the press supplies
// the paper, flecks and keyline. No fragment IDs, even for duplicate cards.
const cardFace = (() => {
  const ink='#142f29', pine='#507764', sage='#9eb197', gold='#e8c779', paper='#f6eac6';
  const cut=(d,fill=gold)=>`<path d="${d}" fill="${fill}" stroke="${ink}" stroke-width="1.5"/>`;
  const line=(d,color=ink,w=1.3)=>`<path d="${d}" fill="none" stroke="${color}" stroke-width="${w}"/>`;
  const disk=(x,y,r,c)=>`<circle cx="${x}" cy="${y}" r="${r}" fill="${c}"/>`;
  const group=(t,s)=>`<g transform="${t}">${s}</g>`;
  const repeat=(n,f)=>Array.from({length:n},(_,i)=>f(i)).join('');
  const water=line('M4 83q15 -5 32 -1t29 0m8 4q18 -4 29 -1m8 -6q18 -4 45 0M16 90l27 -1m33 5l34 -3m12 -5h18',sage);
  const mountain=cut('M-3 84l30 -32 12 9 22 -34 20 29 20 -18 63 42v27H-3Z',pine)+line('M23 60l5 -6 8 11m13 -9 13 -24 -4 22 8 -8 9 10m18 -7 8 -8 -1 11',sage);
  const pawn=(x,y,s,c)=>group(`translate(${x} ${y}) scale(${s})`,disk(0,-20,7,c)+cut('M-7 -13H7l-3 5q0 11 9 17v5h-26V9q9 -6 9 -17Z',c)+line('M-10 9H9m-14 -19h10'));
  const crown=cut('M-19 -13l10 8 9 -15 8 15 12 -9 -5 24h-30Z')+line('M-14 4h28m-13 -13 3 4 -3 3 -3 -3Z');
  const plates={
    boots: line('M18 13l-6 13m24 -20 -8 17m77 -15 -7 14m31 7 -6 13m22 8 -6 14m-100 -26 -6 13',sage,2)+water+
      cut('M48 21l30 5 -7 34q4 8 17 8 12 0 13 11 -17 9 -55 -2l2 -18Z',pine)+cut('M72 28l29 -4 -1 33q0 9 16 10 13 1 15 12 -18 11 -59 5l1 -24Z')+line('M73 34l24 -4M77 38l-1 27m7 -26 -1 14m-9 25q34 5 54 -4M51 27l20 4M50 70l12 2'),
    watch: line('M71 21C50 14 49 3 35 9S20 31 9 21',gold,3)+disk(74,20,9,gold)+disk(74,20,5,ink)+cut('M70 27l11 -2 2 7 -12 3Z')+disk(80,60,34,gold)+disk(80,60,29,ink)+disk(80,60,26,paper)+repeat(12,i=>group(`rotate(${i*30} 80 60)`,line('M80 37v4')))+line('M67 48l13 12 15 -9',ink,3)+disk(80,60,3,gold)+line('M43 66q4 23 24 28m47 -42q3 15 -4 25',sage),
    retreat: mountain+cut('M0 88l42 -18 24 6 27 -10 67 17v21H0Z',paper)+cut('M54 61q-19 -22 -30 -14 13 2 14 13 -11 -7 -19 -3 11 4 18 17 15 12 39 1l15 -3 -9 -8 -8 -14 -10 9Z',gold)+line('M45 65q8 9 22 4m12 -7 2 1')+repeat(4,i=>group(`translate(${91+i*15} ${83-i*3}) rotate(-15)`,cut('M0 0q4 -4 7 0l-2 3 -5 1Z',pine))),
    leap: water+cut('M0 74q28 -21 52 0l-23 2 11 5Q14 87 0 81Z',pine)+cut('M109 74q25 -13 51 -2v10q-25 5 -51 -8Z',sage)+cut('M49 56l-22 4 21 -12q7 -16 24 -19l17 1 12 -9 9 2 6 8 -6 8 -11 1 -13 11 23 -2 14 8 -18 -2 -29 6 -6 -5 -15 9 -21 3 15 -9Z')+disk(105,28,2,ink)+line('M58 47q11 -15 22 -11m-52 5 13 -7m-18 0 11 -6',sage,2),
    feint: cut('M0 0h45Q42 26 23 47L33 91H0ZM160 0h-40q2 29 19 46l-11 46h32Z',pine)+line('M10 0q3 27 12 44m8 -42 -7 38m127 -39 -10 40m-124 7 13 -4m108 -1 14 5',gold)+cut('M43 84q5 -19 26 -30l8 -13 -15 5 -10 -6 17 -20 1 -11 9 8 10 -6 -1 9q24 19 18 49l7 15Z')+line('M85 25q13 15 12 35m-8 -30q10 17 6 30M55 78l46 1')+disk(74,29,2,ink),
    lance: cut('M9 80q34 -16 60 -8t79 4l-10 11q-62 15 -129 -7Z',sage)+cut('M34 72l5 -10q4 -24 30 -29l1 -7h9v7q27 6 32 32l7 6Z')+line('M45 58q6 -14 17 -17M36 66l71 -1')+group('rotate(32 109 48)',cut('M106 11h2v17h3V9h2v19h3V11h2v23l-4 6 2 44q-3 5 -6 0l1 -44 -5 -6Z',paper)),
    compass: cut('M6 33l34 -15 37 10 41 -11 36 13 -9 55 -35 -9 -39 16 -36 -13 -31 9Z',sage)+line('M39 25l-6 48m77 -47 -6 43M12 58q10 -17 22 -13m83 18q13 -6 22 -1')+disk(79,53,32,gold)+disk(79,53,27,ink)+disk(79,53,24,paper)+cut('M61 72l12 -23 9 8Z',pine)+cut('M80 48l11 -16 -3 20Z')+line('M85 30l-9 13 4 6 -10 12m35 -8h-5m-46 0h5')+disk(77,54,3,ink),
    mask: cut('M53 54Q26 28 42 5q21 6 24 34Q60 16 79 7q7 24 -14 45Z',sage)+line('M45 12l15 33m-12 -25 7 4m20 -10 -12 26')+line('M45 53Q16 33 7 57t24 20m83 -29q29 -25 36 -6t-19 23',gold,2)+cut('M34 42q23 -9 44 4 21 -16 51 -14l-10 26q-13 22 -30 8l-7 11 -9 -10Q46 82 34 42Z')+cut('M47 50q10 -4 22 7 -14 7 -22 -7Zm48 3q9 -13 21 -12 -4 15 -21 12Z',ink)+line('M42 45q17 -5 31 7m18 -5 26 -11'),
    tiptoe: cut('M0 92l25 -20h35v-9h32v-9h36v-9h32v59H0Z',sage)+line('M12 92h47v-9h34v-9h36v-9h28')+group('rotate(-17 74 65)',cut('M53 16h9v8h8v-8h9v8h8v-8h9v19l-9 5 4 17 6 6 -2 6H55l-2 -6 7 -6 3 -17 -10 -5Z')+line('M58 33h33m-28 8h20m-21 15 21 1m-26 6h33'))+line('M33 52l9 -2m-6 -6 7 2m60 26 5 4',gold),
    tunnel: cut('M9 65l63 -30 78 19 -64 38Z',sage)+cut('M22 64l52 -23 60 14 -49 27Z',ink)+cut('M22 63l3 -40 53 -17 -4 35Z',gold)+line('M30 54l2 -26 39 -14 -2 23ZM43 25l-2 23m16 -27 -2 22')+line('M80 46l-7 27m20 -24 -8 27m-7 -24 13 3m-15 3 13 4m-15 2 12 4',gold,2),
    tower: disk(91,31,23,gold)+cut('M19 102l8 -33 15 -8 20 15 18 -9 35 9 19 -17 26 7v38Z',pine)+cut('M54 98l5 -55 -6 -3 29 -31 28 31 -7 3 5 55Z',sage)+cut('M66 65V47q14 -23 28 0v18Z',ink)+cut('M68 59q6 -4 6 -13 5 -7 11 0 0 9 7 13Z')+disk(80,62,2,gold)+line('M57 39h48M61 71h39m-39 7h12m9 7h18m-34 6h12M82 15l17 20'),
    duel: cut('M48 13l32 -7 33 7 -4 41q-2 19 -29 31 -29 -12 -31 -31Z',pine)+line('M54 17l26 -6 27 6 -4 35q-2 15 -23 27',sage)+repeat(2,i=>group(i?'translate(160 0) scale(-1 1)':'translate(0)',cut('M31 15l18 9 53 49 -6 6 -52 -51Z',i?gold:paper)+cut('M89 80l15 -17 4 4 -15 18Z')+cut('M99 79l5 -5 14 13 -6 6Z',sage)+line('M43 25l52 48'))),
    race: cut('M0 74q43 -21 80 -10t80 -10v50H0Z',pine)+cut('M5 104q18 -27 74 -37t53 -34q17 29 -42 44t-37 27Z',paper)+cut('M121 15q12 -5 27 1l-5 7 7 6q-14 -5 -29 0Z')+line('M120 13v34',gold,2)+group('translate(63 48) rotate(-12) scale(1.3)',crown)+line('M17 43l18 -4m-25 14 26 -6m-12 13 12 -3',gold),
    hill: mountain+cut('M14 104l45 -32 12 -29h27l15 32 34 29Z',sage)+cut('M52 104l19 -21h-6l14 -15h-5l10 -13 4 1 -5 12h6l-9 15h9l-15 21Z',paper)+cut('M70 15l8 5 7 -11 7 11 8 -5 -4 23 6 -4 -3 12H71l-4 -12 7 3Z')+line('M74 41h21m-16 -15 6 -7 6 7 -2 8H81Z'),
    relay: cut('M0 59l24 -9 17 -15 20 -3 5 4 -17 8 18 -3 8 -6 5 4 -13 15 -28 9 -21 15L0 85Z',sage)+cut('M60 58l39 -39 5 5 -39 40Z')+cut('M160 17l-24 12 -20 17 -21 3 -6 -3 17 -7 -15 2 -10 7 -5 -3 14 -16 26 -8 18 -13 26 -5Z',paper)+line('M8 64l26 -10 13 -10m50 -10 18 -7m18 9 16 -12M53 75l9 -6m44 -13 9 -4',pine),
    slip: water+cut('M11 74q13 -41 48 -31 11 5 17 1l-8 -13 12 9q-3 -28 15 -36 19 6 9 26l-4 -12q-11 4 -8 19l8 12q18 15 46 11 -17 24 -56 22 -48 0 -60 -11Z',paper)+cut('M103 19l13 5 -14 3Z')+disk(99,16,2,ink)+line('M30 60q14 -14 34 -7l21 11q-29 10 -50 -2m9 -5q12 -2 26 4m-15 5 14 1'),
    vault: cut('M-3 81l38 -17 20 10v30H0Zm163 -28l-36 -9 -16 15 -8 45h60Z',pine)+line('M34 71l10 4m68 -5 11 -14 20 3',sage)+cut('M46 50l-14 2 15 -11q8 -16 29 -15l10 -6 12 -14 3 3 -6 16 13 -11 3 2 -12 17 9 6 -3 5 -15 -2 -9 7 16 5 -3 4 -24 -4 -9 7 -27 4 -4 -3 20 -8Z',paper)+disk(96,34,2,ink)+line('M49 41q12 -13 26 -11M19 48l14 -8m-10 1 9 -5',sage),
    ram: cut('M119 12l41 -7v99h-41Z',sage)+line('M120 29h39m-39 19h39m-39 20h39m-39 18h39m-25 -71v14m12 1v18m-16 2v17m14 2v16')+cut('M10 66l73 -31q17 -13 25 0l6 12 -5 9 -12 -1 -7 10 -70 22Z',pine)+disk(89,44,14,gold)+line('M79 47q-4 -14 10 -14 13 0 10 13 -3 10 -12 6 -7 -4 -2 -10 4 -4 7 1',ink,2)+cut('M24 62l8 -3 9 20 -8 4Zm35 -15 7 -3 9 22 -7 2Z')+line('M114 34l5 -10m-3 35 7 7',gold,2),
    echo: mountain+cut('M-2 103l19 -45 26 -16 20 30 29 32Z',sage)+cut('M35 56l7 -7 9 15 -5 -3 -5 4Z',paper)+cut('M52 78q19 -8 29 -23l3 -16 8 -3 6 6 -2 16 6 23 -6 4 -9 -16 -8 16 -32 3Z',ink)+line('M104 38q10 6 8 17m-3 -25q19 9 14 29m-7 -37q27 14 19 42',gold,2),
    anchor: water+line('M8 26q21 17 37 1T80 22q18 10 2 24t6 20 24 -9',sage,3)+disk(81,22,10,gold)+disk(81,22,5,ink)+cut('M77 32h8v8h16v6H85v29q14 -2 21 -14l-7 1 16 -16 2 21 -6 -4q-8 20 -30 27 -23 -9 -30 -27l-6 4 1 -21 17 16 -8 -1q8 12 22 14V46H61v-6h16Z')+line('M81 49v29m-17 0 10 5'),
    escort: cut('M0 85l44 -14 43 4 40 -12 33 5v36H0Z',sage)+line('M30 87l-8 -64m106 56 6 -66',paper,2)+cut('M22 26l22 -6 -3 10 8 5 -24 6Zm111 -9 18 3 -7 6 5 5 -18 -1Z')+pawn(49,67,.85,pine)+pawn(113,62,.8,pine)+cut('M60 77l7 -10 5 -25h17l5 25 8 10v6H60Z',paper)+group('translate(80 37) scale(.79)',crown)+line('M65 77h30m-19 -28 -4 16'),
    ferryman: disk(37,26,16,gold)+water+cut('M12 61q16 11 50 10l60 -4q16 -1 26 -12 -11 27 -34 29l-64 2q-23 -3 -38 -25Z',pine)+cut('M59 69l9 -24 7 -17q9 -10 16 1l4 13 10 5 -2 5 -15 -4 7 22Z',paper)+cut('M78 36l7 -5 4 10 -10 2Z',ink)+line('M105 26l-17 67',gold,2.5)+line('M73 62l6 -15m-44 29q30 7 85 -1',sage),
    mirror: cut('M21 101q43 -26 43 -45l17 6q-3 16 -39 39Z',gold)+group('rotate(26 87 39)',cut('M61 39q0 -34 27 -34t27 34q0 33 -27 33T61 39Z')+cut('M67 38q0 -27 21 -27t21 27q0 27 -21 27T67 38Z',pine)+pawn(88,43,.6,sage)+line('M71 36l18 -19m5 2 -21 25m23 7 8 -8',paper))+line('M29 97l25 -21m60 -56 9 -6m-5 16 12 -2',sage),
    orbit: disk(79,50,29,gold)+cut('M54 53q23 -5 33 -29 9 1 15 9 -10 22 -44 36Z',sage)+line('M62 71q21 -1 39 -23m-47 -4q14 -5 22 -20')+group('rotate(-23 80 50)','<ellipse cx="80" cy="50" rx="63" ry="15" fill="none" stroke="#f6eac6" stroke-width="2"/>')+disk(31,72,8,sage)+disk(131,26,5,paper)+disk(125,69,3,gold),
    phoenix: cut('M48 94q-13 -14 -7 -31l11 12 -4 -23 21 22 -3 -24 22 22 14 -14 -4 20 18 -11q-6 21 -22 28Z',pine)+cut('M75 63Q45 60 20 16l23 16 -9 -19 27 24 -6 -19 21 24q0 -15 13 -17l12 5 -11 4 -3 15q19 -8 51 -40l-11 24 17 -9q-14 25 -49 39l12 -1 -23 13 -7 18 -4 -20 -14 10Z')+line('M32 28q18 24 38 28m-26 -28 27 23m24 4q20 -9 32 -25m-47 33 -2 9')+disk(87,29,1.5,ink),
    borrow: cut('M0 9l28 -6 30 15 28 3 19 10 -3 5 -19 -6 13 11 -4 3 -18 -11 11 13 -5 2 -18 -16 -14 -1 -13 8 -18 -8L0 30Z',paper)+line('M54 29l-4 36m23 -28 5 31m15 -24 12 24',gold)+pawn(78,73,1,gold)+line('M21 13l22 8 14 1M53 66q8 -7 15 1m20 1 16 2',sage),
    swap: cut('M0 87q31 -25 66 -15t94 -6v38H0Z',sage)+line('M26 89l94 -79M134 89L40 10',gold,3)+cut('M41 11q13 12 28 7t25 7L71 45q-12 -9 -22 -4t-26 -8Z',paper)+cut('M118 12q-14 14 -27 9t-23 9l21 18q13 -13 25 -8t24 -7Z',pine)+line('M40 18q11 12 26 6m52 -4q-11 10 -22 8m-17 5 8 7',gold)+pawn(42,76,.65,pine)+pawn(118,76,.65,paper)
  };
  const flecks=repeat(62,i=>disk(3+(i*73)%154,3+(i*i*13+i*17)%98,i%4===0?.8:.45,sage));
  const escape=s=>String(s).replace(/[&<>]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;'}[c]));
  return function cardFace(id){
    if(!Object.hasOwn(plates,id)) return '';
    const entry=cards[id];
    const [rank,name,rule]=entry || [null,id[0].toUpperCase()+id.slice(1),''];
    const number=String(Object.keys(plates).indexOf(id)+1).padStart(2,'0');
    return `<span class="cm-face rank-${rank}"><span class="cm-imprint"><span>${escape(ranks[rank]||'Proof')}</span><span>№ ${number}</span></span><svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 160 104" aria-hidden="true" focusable="false" stroke-linejoin="round" stroke-linecap="round"><rect width="160" height="104" fill="var(--plate,${ink})"/>${flecks}${plates[id]}</svg><span class="cm-title">${escape(name)}</span><span class="cm-rule">${escape(rule)}</span></span>`;
  };
})();
