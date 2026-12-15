/* ChaosMagic: turns a real card's rules text into reminders ("cues"), because nobody has the card in front of them.
   Each cue is { k, text } where k says when it matters:
     turn     "At the beginning of…" abilities and Saga chapters (opp: on opponents' turns, each: on every player's turn)
     trigger  "When / Whenever…"
     use      abilities you can activate (loyal: planeswalker abilities, once on each of your turns)
     always   static abilities
     enter    only mattered when it arrived */
(function (root) {
  'use strict';
  const COST_WORDS = /\b(sacrifice|discard|pay|exile|remove|tap|untap|return|put|reveal|mill)\b/i;
  const KEYWORD_USE = /^(equip|crew|reconfigure|saddle|fortify|level up|outlast)\b/i;

  function classify(line) {
    const bare = line.replace(/^[^—:.{]{1,40} — /, ''); // drop ability words: "Landfall — Whenever…"
    if (/^[IVX]+(, [IVX]+)* — /.test(line)) return { k: 'turn' }; // Saga chapters advance on your turn
    const at = bare.match(/^at the beginning of (?:the )?([^,]+),/i);
    if (at) {
      const cue = { k: 'turn' };
      if (/opponent|each other player/i.test(at[1])) cue.opp = true;
      else if (/\beach\b/i.test(at[1]) && !/\byour\b/i.test(at[1])) cue.each = true;
      return cue;
    }
    if (/^when\b.*?\benters( the battlefield)?,/i.test(bare) || /^as .*\benters\b/i.test(bare)) return { k: 'enter' };
    if (/^when(ever)?\b/i.test(bare)) return { k: 'trigger' };
    if (/^[^.:"]*\benters( the battlefield)? (tapped|with)\b/i.test(bare)) return { k: 'enter' };
    if (/^[+−–-]?(\d+|X): /.test(bare)) return { k: 'use', loyal: true };
    const cost = bare.match(/^([^.:"“]{1,160}): /);
    if ((cost && (cost[1].includes('{') || COST_WORDS.test(cost[1]))) || KEYWORD_USE.test(bare)) return { k: 'use' };
    return { k: 'always' };
  }

  function cuesFor(card) {
    const faces = String(card.name || '').split(' // ');
    const cues = [];
    String(card.text || '').split('\n').forEach((raw) => {
      let line = raw.trim();
      // Double-faced cards are stored as "Face name: rules text"
      const face = faces.length > 1 && faces.find((f) => line.startsWith(`${f}:`));
      if (face) line = line.slice(face.length + 1).trim();
      // Reminder text is noise here, unless it's the whole line (dual lands: "({T}: Add {G} or {U}.)")
      const short = line.replace(/\s*\([^)]*\)/g, '').trim();
      line = short || line.replace(/^\(|\)$/g, '');
      if (!line) return;
      if (line.startsWith('•') && cues.length) { cues[cues.length - 1].text += ` ${line}`; return; }
      // Say so when a rule belongs to the back (or second) face
      cues.push(Object.assign(classify(line), { text: face && face !== faces[0] ? `[${face}] ${line}` : line }));
    });
    return cues;
  }

  root.CMCues = { cuesFor };
  if (typeof module !== 'undefined' && module.exports) module.exports = root.CMCues;
})(typeof window !== 'undefined' ? window : globalThis);
