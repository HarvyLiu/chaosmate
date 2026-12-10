# Chaosmate

Open `index.html` in a modern browser (double-click works; no build step, no external assets).

## Serve locally (optional)

```powershell
python -m http.server 8000 --bind 127.0.0.1
```

Visit http://127.0.0.1:8000/. Ctrl+C stops the server.

## Checks

```powershell
node --test tests/engine.cjs          # engine rules (19 tests)
node tests/audit/smoke.cjs            # UI smoke (e4 e5 through the UI) + tests/flow.html, headless Chrome
node tests/audit/smoke.cjs --reduced  # same with prefers-reduced-motion
node tests/audit/title.cjs            # also: table, hand, moments, collection (layout, hover, privacy, motion)
```

Screen audits write screenshots to `%TEMP%\opencode\v3\`. Their frame checks measure main-thread work per frame (`page.jank`); raw rAF gaps in headless Chrome are logged only, because headless GPU presentation can stall on its own.

`tests/flow.html` also runs on its own: open it in a browser (file or served) and read `PASS n checks` / `FAIL …`.
Headless one-liner:

```powershell
& "C:\Program Files\Google\Chrome\Application\chrome.exe" --headless=new --allow-file-access-from-files --virtual-time-budget=10000 --dump-dom "file:///$((Resolve-Path tests/flow.html).Path -replace '\\','/')"
```

`tests/audit/cdp.cjs` is the shared Chrome DevTools harness for screen audits (Node ≥ 22, no npm packages).
