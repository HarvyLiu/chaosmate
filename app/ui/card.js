'use strict';
// CM.card(id, {variant:'full'|'compact'|'mini'}) → HTML string; CM.cardBack() → HTML string.
// Every variant has the same markup so a screen can switch variant by class without rebuilding:
// .cm-card.cm-card--{variant}.rarity-{name} > __band(__gem, __rank, [__die], __no), __art(svg), __name, __rule.
// World cards carry __die, their number as a die face (docs/design/chaos-activation.md). CM.worldDie(n) → SVG string.
// Size is driven by the CSS custom property --card-w (inherited; default 160px), ratio 5:7.
// Art comes from the cardFace() plates in card-art.js.
(function () {
  const RARITY = ['normal', 'rare', 'epic', 'mythic', 'legendary', 'chaos', 'jester'];
  const VARIANTS = ['full', 'compact', 'mini'];
  const esc = s => String(s).replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
  const plates = new Map();
  function plate(id) {
    if (!plates.has(id)) {
      const face = cardFace(id);
      const svg = (face.match(/<svg[\s\S]*<\/svg>/) || [''])[0];
      const no = (face.match(/\u2116 (\d+)/) || ['', ''])[1];
      plates.set(id, {svg, no});
    }
    return plates.get(id);
  }
  function card(id, options) {
    if (!Object.prototype.hasOwnProperty.call(cards, id)) return '';
    const variant = VARIANTS.includes(options && options.variant) ? options.variant : 'full';
    const rank = cards[id][0], name = CM.cardName(id), rule = CM.cardText(id);
    const {svg, no} = plate(id), world = worldNo(id);
    const die = world ? `<span class="cm-card__die" role="img" aria-label="${esc(CM.t('cardui.world', {n: world}))}">${worldDie(world)}</span>` : '';
    return `<span class="cm-card cm-card--${variant} rarity-${RARITY[rank]}" data-card="${esc(id)}" data-rank="${rank}">` +
      `<span class="cm-card__band"><span class="cm-card__gem" aria-hidden="true"></span><span class="cm-card__rank">${esc(CM.rankName(rank))}</span>${die}<span class="cm-card__no" aria-hidden="true">\u2116 ${no}</span></span>` +
      `<span class="cm-card__art">${svg}</span>` +
      `<span class="cm-card__name">${esc(name)}</span>` +
      `<span class="cm-card__rule">${esc(rule)}</span></span>`;
  }
  // A die face showing n (1-6) pips; a numeral past six. Colours come from CSS (.cm-die rect / circle).
  const PIPS = {1: [4], 2: [0, 8], 3: [0, 4, 8], 4: [0, 2, 6, 8], 5: [0, 2, 4, 6, 8], 6: [0, 2, 3, 5, 6, 8]};
  function worldDie(n) {
    const face = PIPS[n] ? PIPS[n].map(k => `<circle cx="${6 + 6 * (k % 3)}" cy="${6 + 6 * Math.floor(k / 3)}" r="2.3"/>`).join('')
      : `<text x="12" y="16.5" text-anchor="middle" font-size="12" font-weight="800">${Number(n)}</text>`; // i18n-ok: SVG numeral, not prose
    return `<svg class="cm-die" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><rect x="1.5" y="1.5" width="21" height="21" rx="5"/>${face}</svg>`;
  }
  // Original card back: felt with a gold lattice and a knight medallion.
  const KNIGHT = '<path d="m20 41 5-8 9-6-8 2-6 5-8-6 5-10 9-7 2-9 6 7 8-3c9 10 9 22 2 37H20Z"/><path d="M22 41h20l1 5 7 4v5H14v-5l7-4Z"/>';
  function cardBack() {
    return '<span class="cm-card cm-card--back" aria-hidden="true"><span class="cm-card__lattice"></span>' +
      '<span class="cm-card__emblem"><svg viewBox="0 0 64 64" focusable="false"><circle cx="32" cy="32" r="29" fill="#0b2019" stroke="#f4c14f" stroke-width="2.5"/>' +
      '<circle cx="32" cy="32" r="24.5" fill="none" stroke="#c8902a" stroke-width="1" stroke-dasharray="2 3"/>' +
      `<g transform="translate(9.6 9.4) scale(.7)" fill="#f4c14f" stroke="#0b2019" stroke-width="2.4" stroke-linejoin="round">${KNIGHT}</g>` +
      '<circle cx="29.2" cy="23.4" r="1.6" fill="#0b2019"/></svg></span></span>';
  }
  CM.card = card;
  CM.cardBack = cardBack;
  CM.worldDie = worldDie;
  CM.esc = esc;
  CM.rarity = rank => RARITY[rank];
})();
