// Classic script loaded after ui.js. Its first render has already happened.
function home() {
  s = null;
  last = 0;
  app.innerHTML = `<section class="kingdom" aria-labelledby="kingdom-title">
    <div class="kingdom-mast"><span>♞ &nbsp; THE CHESS &amp; CARD CLUB</span><span>TABLETOP SERIES / 01</span></div>
    <div class="kingdom-menu">
      <small>◆ &nbsp; THE MOONLIT KINGDOM &nbsp; ◆</small>
      <h1 id="kingdom-title">Chaosmate</h1>
      <p>Chess, with a wild card.</p>
      <div class="kingdom-actions" role="group" aria-label="Game modes">
        <button class="kingdom-play" onclick="setup()"><span>Pass &amp; Play</span><small>2 PLAYERS &nbsp; ▸</small></button>
        <button disabled>Online <small>Coming later</small></button>
        <button disabled>Solo <small>Coming later</small></button>
      </div>
      <div class="kingdom-links" role="group" aria-label="Table settings and collection">
        <button onclick="rules()">Match rules</button><button onclick="edit()">Collection</button><button onclick="book()">Almanac</button>
      </div>
      <small class="kingdom-summary">${preset} · ${format} · ${size()} cards</small>
    </div>
    <div class="kingdom-colophon"><span>PLATE I</span> &nbsp; / &nbsp; The Rookery at moonrise</div>
  </section>`;
}

home();
