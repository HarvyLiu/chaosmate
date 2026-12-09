// Classic script loaded after ui.js. Its first render has already happened.
function home() {
  s = null;
  last = 0;
  app.innerHTML = `<section class="kingdom" aria-labelledby="kingdom-title">
    <div class="kingdom-mast"><span>MOONLIT KINGDOM</span></div>
    <div class="kingdom-menu">
      <h1 id="kingdom-title">Chaosmate</h1>
      <p>Chess, with a wild card.</p>
      <div class="kingdom-actions" role="group" aria-label="Game modes">
        <button class="kingdom-play" onclick="setup()"><span>Pass &amp; Play</span><small>2 PLAYERS &nbsp; ▸</small></button>
      </div>
      <div class="kingdom-links" role="group" aria-label="Table settings and collection">
        <button onclick="rules()">Match rules</button><button onclick="edit()">Collection</button><button onclick="book()">Almanac</button>
      </div>
      <small class="kingdom-summary">${preset} · ${format} · ${size()} cards</small>
    </div>
    <section class="sample-hand" aria-label="Inspect a card from the game">${['boots','mask','duel'].map(k=>`<button class="sample" aria-label="Inspect ${cards[k][1]}" onclick="inspectCard('${k}')">${cardFace(k)}</button>`).join('')}</section>
    <div class="kingdom-colophon">Online &amp; solo modes in development</div>
  </section>`;
}

home();
