# Deck import and export

Approved December 17, 2026. The tutorial is live, and the physical-phone playtest is deferred at the user's request.

## Collection flow

Add **Share deck** to the active deck panel in Collection. It opens one dialog with **Export** and **Import**. Use the selected White or Black draft, or **Your deck** when entering from Solo Setup.

- **Export** shows the deck code in a selectable text field and offers **Copy code**. Keep manual copy available if clipboard access fails.
- **Import** lets the player paste a code and choose **Preview**. Show the destination draft, its current preset and deck size, and the incoming card list with counts and localized names. Show the number of filled slots, including when the draft needs more cards before it can be played.
- **Replace deck** saves the previewed list to the named draft. Cancel leaves the current draft intact. If the destination, its rules, or its contents change while the preview is open, refresh the preview before accepting another confirmation. If saving fails, keep the previous draft and show an error.

The same flow works in both languages. No server, account, or room is required to share a code.

## Version 1 code

Use a short text code with a version prefix and a comma-separated list of the game's stable card IDs. For example, `CM1:boots,watch` describes a two-card draft. Repeat an ID for each copy. Preserve the list order on import and export. Copy the prefix in uppercase and accept either case on import. Accept surrounding whitespace from chat or email, and cap input at 1,024 characters before parsing. An empty list is a valid draft and uses the same replacement confirmation.

The destination's current preset and deck size determine what fits. The code carries the cards only, so it can be used across languages and any compatible settings. Validate the entire list with Collection's existing size, preset, copy, and rarity rules. Recognize legal unfinished drafts, and keep Setup's existing full-deck requirement.

Reject an unsupported version, malformed code, unknown ID, or deck that breaks a rule. Identify the offending card and rule when applicable, and show the destination limit when the list is too large. The player can correct the code or switch to compatible settings in Setup and try again. An import never changes match settings, trims a deck, or fills empty slots.

## Build acceptance

- Round-trip full, unfinished, and empty drafts with exact card IDs, order, and copy counts. Copy and paste a code between English and Traditional Chinese. Exercise manual copy when the clipboard is unavailable.
- Preview a valid import, cancel, then confirm. Verify persistence after reload and verify that the other seat's draft and match preferences are intact. Cover **Your deck** when launching Collection from Solo Setup.
- Reject unknown IDs and versions, malformed and oversized input, preset restrictions, excess copies, exceeded rarity quotas, and excess deck size. Verify that cancellation, stale previews, and failed saves preserve the saved draft.
- Check the dialog and feedback with keyboard, desktop pointer, and emulated phone touch at 390 px. Verify the local file and HTTP entries. Import Traditional Chinese strings through the sheet tool, then run strict i18n, the i18n DOM and Collection audits, and the existing deck and Setup regressions.
