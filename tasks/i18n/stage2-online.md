# i18n stage 2 brief: group online

Read first: `tasks/i18n/stage2-common.md` (the shared rules; follow them exactly), `app/i18n/i18n.js` and `app/i18n/en.js`.

- **Files you may edit:** `app/screens/online.js`, `app/screens/title.js`, and your fragment `app/i18n/en-online.js`. Nothing else.
- **Key namespaces:** online., title.
- **Audits that must pass, with these counts:** node tests/audit/title.cjs (183), node tests/audit/online.cjs (4469; starts wrangler on a fixed port, takes several minutes: run it only once, at the end, alone); plus `node tests/audit/i18n.cjs`.
- **Done:** `node tasks/i18n/count.js --list <file>` shows nothing for each of your files (lines marked `i18n-ok` and White/Black data are skipped by the audit's scan, not by --list: list them in your report), English output unchanged.

Other writers edit other files at the same time. If an audit fails in a file you do not own, rerun it once a few minutes later; if it still fails, report it with the failing line instead of fixing it.

## Notes for this group
- online.js (~55): create/join/lobby screens, the error COPY table (copy(code) is also used by table.js for toasts: keep CM.screens.online.copy working, returning text in the current language), closed reasons, code panel, ready states, aria-labels. The COPY table is built at load: make it hold keys.
- The online screen keeps its DOM on a language switch (shell skips it); that is accepted. Its render() should use CM.t so the next render is right.
- title.js (~5): tagline, menu buttons Play / Collection / How to play, "Return to room {code}", version line, "Inspect {card}" aria-label, Fullscreen and Sound aria-labels. The language toggle (stage 1) is done; do not change it. The wordmark Chaosmate stays as it is.
- app/core/online.js message strings are log text (not shown): leave them.
