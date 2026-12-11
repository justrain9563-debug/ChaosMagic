/* ChaosMagic: shared helpers for phones joining the table (used by the main screen and by phones). */
window.CMNet = (function () {
  'use strict';
  const PREFIX = 'chaosmagic-v1-';
  const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // no 0/O or 1/I, so codes are easy to read out loud

  function makeCode() {
    let s = '';
    for (let i = 0; i < 5; i++) s += ALPHABET[Math.floor(Math.random() * ALPHABET.length)];
    return s;
  }

  function norm(name) {
    return String(name || '').toLowerCase().normalize('NFKD').replace(/[^a-z0-9]/g, '');
  }

  function distance(a, b) {
    const dp = Array.from({ length: a.length + 1 }, (_, i) => [i]);
    for (let j = 1; j <= b.length; j++) dp[0][j] = j;
    for (let i = 1; i <= a.length; i++) {
      for (let j = 1; j <= b.length; j++) {
        dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      }
    }
    return dp[a.length][b.length];
  }

  // "Same or close to the same" name: exact, one is the start of the other ("Jus" / "Justin"),
  // or a typo or two apart ("Justn" / "Justin").
  function sameName(a, b) {
    const x = norm(a);
    const y = norm(b);
    if (!x || !y) return false;
    if (x === y) return true;
    if (Math.min(x.length, y.length) >= 3 && (x.startsWith(y) || y.startsWith(x))) return true;
    const longest = Math.max(x.length, y.length);
    if (longest < 4) return false;
    return distance(x, y) <= (longest >= 8 ? 2 : 1);
  }

  // Best match for a name in a list: exact first, then close matches
  function bestMatch(name, list, key) {
    const k = key || ((v) => v);
    return list.find((item) => norm(k(item)) === norm(name)) || list.find((item) => sameName(k(item), name)) || null;
  }

  return { PREFIX, makeCode, sameName, bestMatch, norm };
})();
