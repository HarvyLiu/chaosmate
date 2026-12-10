'use strict';
// CM.config: where the online server lives (design docs/design/online.md section 6).
// server() -> ws base ('ws://host:port' or 'wss://host'), http() -> the matching http(s) base; both
// without a trailing slash, or null when no server is configured.
// Production reads <meta name="cm-server" content="wss://..."> and ignores ?server= (a shared
// ?server=wss://evil link would hand an attacker the deck, RNG and result). Only on localhost,
// 127.0.0.1 and file:// pages does ?server= apply (tests); there the default is ws://127.0.0.1:8787.
window.CM = window.CM || {};
(function () {
  const LOCAL_DEFAULT = 'ws://127.0.0.1:8787';
  function clean(value) {
    if (typeof value !== 'string' || !value.trim()) return null;
    try {
      const url = new URL(value.trim());
      if (url.protocol !== 'ws:' && url.protocol !== 'wss:') return null;
      if (url.username || url.password || url.search || url.hash) return null;
      return (url.origin.replace(/^http/, 'ws') + url.pathname).replace(/\/+$/, '');
    } catch { return null; }
  }
  function local() {
    const {protocol, hostname} = location;
    return protocol === 'file:' || hostname === 'localhost' || hostname === '127.0.0.1';
  }
  function server() {
    if (local()) {
      let param = null;
      try { param = new URLSearchParams(location.search).get('server'); } catch {}
      return clean(param) || LOCAL_DEFAULT;
    }
    const meta = document.querySelector('meta[name="cm-server"]');
    return clean(meta && meta.getAttribute('content'));
  }
  function http() {
    const ws = server();
    return ws ? ws.replace(/^ws/, 'http') : null;
  }
  CM.config = {server, http, local};
})();
