'use strict';
// English UI strings (docs/design/i18n.md). Card names, rules and rank names are NOT here: CM.t reads them from
// game.js (card.<id>.name, card.<id>.text, rank.<n>). Keys are dotted, placeholders named ({sq}, {movedPiece});
// a var ending in Piece, PieceLabel, Card, Seat or Army holds an id (see app/i18n/i18n.js). Plurals: key.one and
// key.other. Every template is a whole sentence: never join fragments in code. Non-ASCII as \u escapes.
CM.i18n.add('en', {
  // Language toggle: the names of the languages are written in their own language and never translated.
  'lang.toggle': '\u8a9e\u8a00 / Language',
  'lang.name.en': 'English',
  'lang.name.zh-TW': '\u4e2d\u6587',
  'lang.short.en': 'EN',
  'lang.short.zh-TW': '\u4e2d',
  'menu.language': 'Language',

  // Nouns rendered from ids (CM.seatName, CM.armyName, CM.pieceName, CM.pieceLabel).
  'seat.White': 'White',
  'seat.Black': 'Black',
  'army.White': 'White army',
  'army.Black': 'Black army',
  'piece.p': 'pawn', 'piece.n': 'knight', 'piece.b': 'bishop', 'piece.r': 'rook', 'piece.q': 'queen', 'piece.k': 'king',
  'piece.d': 'Dragon', 'piece.*': 'piece',
  'piece.p.label': 'Pawn', 'piece.n.label': 'Knight', 'piece.b.label': 'Bishop', 'piece.r.label': 'Rook',
  'piece.q.label': 'Queen', 'piece.k.label': 'King', 'piece.d.label': 'Dragon', 'piece.*.label': 'Any piece',

  // Results (CM.moments.describe renders CM.i18n.parseResult). how: mid-sentence; lead: starts a line.
  'result.wins': '{winnerSeat} wins',
  'result.draw': 'Draw',
  'result.over': 'Game over',
  'result.how.checkmate': 'by checkmate',
  'result.how.time': 'on time',
  'result.how.resignation': 'by resignation',
  'result.how.abandoned': 'by abandonment',
  'result.how.stalemate': 'by stalemate',
  'result.how.other': 'by {how}',
  'result.lead.checkmate': 'By checkmate',
  'result.lead.time': 'On time',
  'result.lead.resignation': 'By resignation',
  'result.lead.abandoned': 'By abandonment',
  'result.lead.stalemate': 'By stalemate',
  'result.lead.other': 'By {how}',
  'result.commanding': 'commanding the {commandArmy}',

  // Network fallback when an error code has no copy of its own (the server's English message is never shown).
  'net.problem': 'Connection problem'
});
