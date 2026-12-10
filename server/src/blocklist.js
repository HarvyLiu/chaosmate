// Words a room code must never spell or contain. Stored ROT13 so the list reads as noise;
// decode with rot13() below. Only words of 4-6 letters from the code alphabet (A-Z without I and O)
// can ever appear in a code, so words containing I or O are left out on purpose.
const ROT13 = [
  'SHPX', 'SHXX', 'CUHX', 'PHAG', 'XHAG', 'GJNG', 'FYHG', 'NANY', 'NAHF', 'CHFFL',
  'JNAX', 'PENC', 'GHEQ', 'NEFR', 'ENCR', 'FRKL', 'SNTF', 'FCNM', 'SRPX', 'QNZA'
];

export const rot13 = word => word.replace(/[A-Z]/g, c => String.fromCharCode((c.charCodeAt(0) - 52) % 26 + 65));

export const BLOCKED = Object.freeze(ROT13.map(rot13));

// True if the code contains any blocked word (covers 5 and 6 letter codes too).
export function blocked(code) {
  const up = String(code).toUpperCase();
  return BLOCKED.some(word => up.includes(word));
}
