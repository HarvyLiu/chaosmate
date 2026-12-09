// Classic script: use the same deck keys, catalog and player state as the match.
const binder = (() => {
  const limits = {Bullet:[3,2,2,1,1,1], Blitz:[5,4,3,2,1,2], Rapid:[7,5,4,3,2,2]};
  let rarity = -1;

  function quotas() {
    const q = limits[format].slice();
    if (preset === 'Quiet Table') {
      q.fill(0, 3);
      if (format === 'Rapid') [q[0], q[1]] = [8, 6];
    } else if (preset === 'House Rules') {
      q[5] = Math.min(q[5], pool().filter(id => cards[id][0] === 5).length);
    }
    return q;
  }
  const copies = (list,id) => list.filter(k => k === id).length;
  const used = (list,r) => list.filter(k => cards[k][0] === r).length;
  function reason(list,id) {
    if (!pool().includes(id)) return 'Outside preset';
    if (copies(list,id) >= cap(id)) return 'Copy limit';
    const r = cards[id][0];
    if (used(list,r) >= quotas()[r]) return `${ranks[r]} limit`;
    return list.length >= size() ? 'Deck full' : '';
  }
  function valid(list) {
    if (!Array.isArray(list) || list.length > size()) return false;
    const prefix = [];
    for (const id of list) {
      if (reason(prefix,id)) return false;
      prefix.push(id);
    }
    return true; // An unfinished deck is a valid saved draft; setup checks its size.
  }
  function starter() {
    const list = [], ids = pool();
    // Alternate ranks and exhaust unique faces before filling with second copies.
    const groups = ranks.map((_,r) => ids.filter(id => cards[id][0] === r));
    const order = [];
    for (let i=0; groups.some(g => i < g.length); i++) {
      for (const g of groups) if (g[i]) order.push(g[i]);
    }
    for (let pass=0; pass < Math.max(...ids.map(cap)); pass++) {
      for (const id of order) if (!reason(list,id)) list.push(id);
      if (list.length === size()) return list;
    }
    throw new Error(`Insufficient legal cards for ${preset} / ${format}`);
  }

  function tray(list) {
    const rows = [...new Set(list)].map(id => `<li><span>${cards[id][1]} ×${copies(list,id)}</span>
      <button id="binder-minus-${id}" aria-label="Remove one ${cards[id][1]}" onclick="change('${id}',-1)">−</button></li>`);
    return `<aside class="binder-tray" aria-label="Selected deck"><small>SELECTED DECK</small>
      <h3>${owner} · ${list.length} / ${size()}</h3>
      <p>${list.length === size() ? 'Ready to play. Remove one to make room.' : `${size()-list.length} open slots. Choose from the collection.`}</p>
      <h4>Rank limits · used / max</h4><dl>${quotas().map((q,r) => `<div><dt>${ranks[r]}</dt><dd>${used(list,r)} / ${q}</dd></div>`).join('')}</dl>
      ${preset === 'Quiet Table' && format === 'Rapid' ? '<p>Quiet Rapid raises Normal to 8 and Rare to 6 to fill all 18 slots.</p>' : ''}
      <details class="binder-roster"><summary>Deck list (${list.length})</summary><ul>${rows.join('') || '<li>No cards selected.</li>'}</ul></details>
      <button id="binder-reset" onclick="resetDeck()">Restore starter deck</button></aside>`;
  }
  function render(editing) {
    const list = deck(owner), ids = (editing ? pool() : Object.keys(cards)).filter(id => rarity < 0 || cards[id][0] === rarity);
    const tiles = ids.map(id => {
      const blocked = reason(list,id), n = copies(list,id);
      return `<div class="binder-tile"><button class="inspect-tile" aria-label="Inspect ${cards[id][1]}" onclick="inspectCard('${id}','${editing?'deck':'book'}')">${cardFace(id)}</button>${editing ? `<button id="binder-plus-${id}" aria-label="Add one ${cards[id][1]}${blocked ? ': '+blocked : ''}" ${blocked ? 'disabled' : ''} onclick="change('${id}',1)">${blocked || '+ Add card'} · ${n}/${cap(id)}</button>` : ''}</div>`;
    }).join('');
    const focusId = document.activeElement?.id;
    const expanded = content.querySelector('.binder-roster')?.open ?? !window.matchMedia('(max-width: 680px)').matches;
    modal(editing ? 'My decks' : 'Card almanac', `<div class="binder"><div class="binder-tools">
      ${editing ? `<label>Deck owner<select id="binder-owner"><option>White</option><option>Black</option></select></label>` : ''}
      <label>Rarity<select id="binder-rarity"><option value="-1">All ranks</option>${ranks.map((r,i) => `<option value="${i}">${r}</option>`).join('')}</select></label>
      <small>${editing ? `${preset} / ${format}` : 'COMPLETE COLLECTION'} · ${ids.length} FACES</small></div>
      <div class="binder-layout">${editing ? tray(list) : ''}<section class="binder-gallery" aria-label="Card collection">${tiles || '<p>No cards of this rank in this preset.</p>'}</section></div></div>`);
    if (editing) {
      content.querySelector('.binder-roster').open = expanded;
      $('binder-owner').value = owner;
      $('binder-owner').onchange = e => { owner = e.target.value; edit(); };
    }
    $('binder-rarity').value = rarity;
    $('binder-rarity').onchange = e => { rarity = Number(e.target.value); render(editing); };
    if (focusId?.startsWith('binder-')) {
      const previous = $(focusId);
      (previous && !previous.disabled ? previous : $('binder-rarity')).focus({preventScroll:true});
    }
  }
  return {quotas, reason, valid, starter, render};
})();

function deck(who) {
  const draft = saved[key(who)];
  return binder.valid(draft) ? draft.slice() : binder.starter();
}
function change(id,delta) {
  const list = deck(owner);
  if (delta === 1 && !binder.reason(list,id)) list.push(id);
  else if (delta === -1 && list.includes(id)) list.splice(list.indexOf(id),1);
  else return;
  saved[key(owner)] = list;
  store(); edit();
}
function resetDeck() { delete saved[key(owner)]; store(); edit(); }
function edit() { binder.render(true); }
function book() { binder.render(false); }

function inspectCard(id,from='title') {
  const scroll=panel.scrollTop;
  modal(cards[id][1],`<div class="card-inspection">${cardFace(id)}</div><button id="inspect-back">${from==='title'?'Back to title':'Back to collection'}</button>`);
  panel.scrollTop=0;
  const back=$('inspect-back');back.onclick=()=>{if(from==='title'){panel.close();return;}binder.render(from==='deck');panel.scrollTop=scroll;content.querySelector(`[aria-label="Inspect ${cards[id][1]}"]`)?.focus({preventScroll:true});};back.focus({preventScroll:true});
}
