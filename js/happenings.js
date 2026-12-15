/* ChaosMagic: the big showpieces. Roll events, the d100 "insane" table, weather, time bombs, kaiju battles and boss rages.
   This file is content only. js/app.js runs it and js/stage.js animates it.
   Everything here is also added to EVENTS, so it shows up in the event browser and can be switched off. */
(function (root) {
  'use strict';
  const CM = root.CM;
  const { rand, pick } = CM;
  const names = (ps) => ps.map((i) => i.name).join(' and ');
  const are = (list, one, many) => (list.length > 1 ? many : one);

  /* ------------------------------------------------------------------ rolls
     bands   [[up to this roll, what happens, life change the app applies], …]
     rank    (items, x) => [{ id, text }]: for rolls that compare players. items have id, name, v (the number)
     setup   (x) => { text, bands, who, data }: for anything decided when the event appears. who: player ids (default: everyone)
     A d20 that breaks into a d100 uses the INSANE table instead of the bands. In a ranked roll it counts as its number AND goes insane.
     x: life(id, n), players, others(id), fire(n), crown(id), timed(custom, rounds), any(n) */
  const ROLLS = [
    { id: 'damage', icon: '🩸', name: 'Roll for Damage', color: 'R', art: '!Critical Hit', text: 'Incoming! Everyone rolls a d20 to see how badly it hurts.',
      bands: [[1, 'takes 10 damage', -10], [7, 'takes 5 damage', -5], [13, 'takes 2 damage', -2], [19, 'dodges it'], [20, 'dodges it and deals 10 damage to any player']] },
    { id: 'loot', icon: '💰', name: 'Roll for Loot', color: 'R', art: '!Treasure Chest', text: 'A chest appears. Everyone rolls a d20 and grabs what they can.',
      bands: [[1, 'finds a mimic: sacrifices an artifact or takes 5 damage'], [9, 'gets 1 Treasure'], [16, 'gets 2 Treasures'], [19, 'gets 3 Treasures'], [20, 'gets 5 Treasures']] },
    { id: 'cards', icon: '📚', name: 'Roll for Cards', color: 'U', art: '!Contact Other Plane', text: 'Knowledge has a price. Everyone rolls a d20.',
      bands: [[1, 'discards two cards'], [6, 'gets nothing'], [13, 'draws a card'], [19, 'draws two cards'], [20, 'draws four cards']] },
    { id: 'creatures', icon: '🐻', name: 'Roll for Your Creatures', color: 'G', art: '!Druid of the Emerald Grove', text: 'Your creatures are counting on you. Everyone rolls a d20.',
      bands: [[1, 'sacrifices their biggest creature'], [7, 'taps all their creatures'], [13, 'puts a +1/+1 counter on one creature'], [19, 'puts a +1/+1 counter on each of their creatures'], [20, 'puts three +1/+1 counters on each of their creatures']] },
    { id: 'life', icon: '💚', name: 'Roll for Life', color: 'W', art: '!Healer\'s Hawk', text: 'A healer is passing through. Everyone rolls a d20.',
      bands: [[1, 'trips over the healer and loses 5 life', -5], [10, 'gains 3 life', 3], [19, 'gains 8 life', 8], [20, 'gains 20 life', 20]] },
    { id: 'lands', icon: '⛰️', name: 'Roll for Land', color: 'G', art: '!Recruitment Officer', text: 'The map is changing. Everyone rolls a d20.',
      bands: [[1, 'sacrifices a land'], [8, 'gets nothing'], [19, 'searches for a basic land and puts it onto the battlefield tapped'], [20, 'searches for any three lands and puts them onto the battlefield']] },
    { id: 'save', icon: '🐉', name: 'Saving Throw!', color: 'R', art: '!Dragon\'s Fire', text: 'A dragon breathes on the whole table. Everyone rolls a d20 to save.',
      setup: () => {
        const dc = rand(8, 15);
        return { text: `${pick(['A dragon breathes fire on the table', 'A wizard fumbles a fireball', 'The floor is suddenly lava', 'Someone opened the cursed book'])}! Everyone rolls a d20. Beat a ${dc - 1} to save yourself.`,
          bands: [[1, 'takes 12 damage', -12], [dc - 1, 'takes 6 damage', -6], [19, 'saves'], [20, 'saves in style and draws two cards']] };
      } },
    { id: 'stealth', icon: '🥷', name: 'Stealth Check', color: 'B', art: '!Thieves\' Tools', text: 'Everyone tries to sneak past. Everyone rolls a d20.',
      bands: [[1, 'steps on a twig: shows their hand to everyone'], [11, 'gets spotted'], [19, 'creates a Treasure unseen'], [20, 'takes a random card from any player\'s hand']] },
    { id: 'crown', icon: '👑', name: 'Roll for the Crown', color: 'W', art: '!Adult Gold Dragon', text: 'Everyone rolls a d20. The highest roll becomes the monarch and draws two cards. The lowest bows and loses 3 life.',
      rank: (items, x) => {
        const [hi, lo] = ends(items);
        if (!lo.length) return [{ text: 'A perfect tie. Nobody gets the crown, and everyone draws a card.' }];
        const king = pick(hi);
        x.crown(king.id);
        lo.forEach((i) => x.life(i.id, -3));
        return [{ id: king.id, text: 'becomes the monarch and draws two cards' }].concat(lo.map((i) => ({ id: i.id, text: 'bows and loses 3 life' })));
      } },
    { id: 'death', icon: '💀', name: 'Death Roll', color: 'B', art: '!Power Word Kill', text: 'Everyone rolls a d20. The lowest roll loses life equal to the gap between the highest and the lowest.',
      rank: (items, x) => {
        const [hi, lo] = ends(items);
        if (!lo.length) return [{ text: 'Everyone tied. Death shrugs and leaves.' }];
        const gap = Math.min(25, hi[0].v - lo[0].v);
        lo.forEach((i) => x.life(i.id, -gap));
        return lo.map((i) => ({ id: i.id, text: `loses ${gap} life` }));
      } },
    { id: 'closest', icon: '🎯', name: 'Closest to the Number', color: 'U', art: '!Arcane Investigator', text: 'The app picks a secret number. Everyone rolls a d20, and the closest wins.',
      setup: () => { const n = rand(1, 20); return { text: `The magic number is ${n}. Everyone rolls a d20. The closest draws three cards. The farthest takes 4 damage.`, data: { n } }; },
      rank: (items, x, data) => {
        const far = items.map((i) => Object.assign({}, i, { v: -Math.abs(i.v - data.n) }));
        const [best, worst] = ends(far);
        if (!worst.length) return [{ text: 'Everyone is equally close. Everyone draws a card.' }];
        worst.forEach((i) => x.life(i.id, -4));
        return best.map((i) => ({ id: i.id, text: 'is closest and draws three cards' })).concat(worst.map((i) => ({ id: i.id, text: 'is farthest and takes 4 damage' })));
      } },
    { id: 'low', icon: '🐌', name: 'Low Roller', color: 'C', art: '!Brazen Dwarf', text: 'Opposite day! Everyone rolls a d20, and the LOWEST roll draws three cards. The highest discards one.',
      rank: (items) => {
        const [hi, lo] = ends(items);
        if (!lo.length) return [{ text: 'All tied. Nothing happens, beautifully.' }];
        return lo.map((i) => ({ id: i.id, text: 'wins by losing and draws three cards' })).concat(hi.map((i) => ({ id: i.id, text: 'rolled too well and discards a card' })));
      } },
    { id: 'group', icon: '🤝', name: 'Group Check', color: 'M', art: '!Pixie Guide', text: 'For once, work together. Everyone rolls a d20. If the average is 11 or more, everyone draws two cards. If not, everyone takes 4 damage.',
      rank: (items, x) => {
        const avg = items.reduce((n, i) => n + i.v, 0) / items.length;
        const ok = avg >= 11;
        if (!ok) items.forEach((i) => x.life(i.id, -4));
        return [{ text: `The average is ${avg.toFixed(1)}. ${ok ? 'You did it! Everyone draws two cards.' : 'Teamwork failed. Everyone takes 4 damage.'}` }];
      } },
    { id: 'duel', icon: '🤺', name: 'Dice Duel', color: 'R', art: '!Delina, Wild Mage', text: 'Two players roll a d20 against each other. The loser takes the difference as damage, and the winner draws a card.',
      setup: (x) => { const [a, b] = x.any(2); return { text: `${a.name} and ${b.name} roll against each other. The loser takes the difference as damage. The winner draws a card.`, who: [a.id, b.id] }; },
      rank: (items, x) => {
        const [hi, lo] = ends(items);
        if (!lo.length) return [{ text: 'A tie! Both bow, and both draw a card.' }];
        const gap = Math.min(25, hi[0].v - lo[0].v);
        x.life(lo[0].id, -gap);
        return [{ id: hi[0].id, text: 'wins the duel and draws a card' }, { id: lo[0].id, text: `takes ${gap} damage` }];
      } },
    { id: 'hotseat', icon: '🔥', name: 'The Hot Seat', color: 'M', art: '!The Deck of Many Things', text: 'One random player rolls a single d20 with everything on the line.',
      setup: (x) => { const [a] = x.any(1); return { text: `${a.name} is in the hot seat. One d20. Everything on the line.`, who: [a.id] }; },
      bands: [[1, 'loses 15 life', -15], [6, 'loses 5 life', -5], [12, 'draws a card'], [17, 'draws three cards'], [19, 'destroys any permanent and draws three cards'], [20, 'takes an extra turn after this one']] },
    { id: 'chaos', icon: '🌀', name: 'Roll for Chaos', color: 'M', art: '!Chaos Channeler', text: 'One random player rolls a d20 to decide how much chaos hits the table.',
      setup: (x) => { const [a] = x.any(1); return { text: `${a.name} rolls for the table. 1 to 10: one chaos event. 11 to 19: two. A 20: three.`, who: [a.id] }; },
      rank: (items, x) => { const v = items[0].v; const n = v >= 20 ? 3 : v > 10 ? 2 : 1; x.fire(n); return [{ id: items[0].id, text: `unleashes ${n} chaos event${n > 1 ? 's' : ''}` }]; } },
    { id: 'turn', icon: '⏳', name: 'Roll for Time', color: 'U', level: 3, art: '!Wand of Wonder', text: 'Everyone rolls a d20. If the highest roll is 17 or more, that player takes an extra turn after this one. Anyone who rolls a 1 skips their next draw.',
      rank: (items) => {
        const [hi] = ends(items);
        const out = items.filter((i) => i.v === 1).map((i) => ({ id: i.id, text: 'skips their next draw' }));
        if (hi[0].v < 17) return out.concat({ text: 'Nobody rolled high enough. Time marches on.' });
        return [hi.length > 1 ? { text: `${names(hi)} tied, so time splits: they each draw two cards instead.` } : { id: hi[0].id, text: 'takes an extra turn after this one' }].concat(out);
      } },
  ];
  // [everyone with the highest, everyone with the lowest]; the second is empty when all are tied
  function ends(items) {
    const hi = Math.max(...items.map((i) => i.v));
    const lo = Math.min(...items.map((i) => i.v));
    return [items.filter((i) => i.v === hi), hi === lo ? [] : items.filter((i) => i.v === lo)];
  }

  /* --------------------------------------------- the d100 table: [up to, title, text, act(x, player)]
     Only reached when a d20 breaks apart in a roll event, so it's allowed to be ridiculous. */
  const half = (n) => Math.floor(n / 2);
  const INSANE = [
    [1, 'Total Collapse', () => 'Reality folds. Every player loses half their life.', (x) => x.players.forEach((p) => x.life(p.id, -half(p.life)))],
    [10, 'Black Hole', () => 'Destroy all creatures and artifacts.'],
    [20, 'Everything Must Go', () => 'Each player passes their whole hand to the player on their left.'],
    [30, 'Time Warp', (p) => `${p.name} takes an extra turn after this one.`],
    [41, 'Jackpot', (p) => `${p.name} creates ten Treasure tokens.`],
    [42, 'The Answer to Everything', () => 'Each player draws until they have seven cards in hand.'],
    [50, 'Dragon Storm', (p) => `${p.name} creates three 5/5 red Dragon tokens with flying.`],
    [60, 'Library Heist', (p) => `${p.name} searches their library for any three cards, puts them into their hand and shuffles.`],
    [68, 'Life Explosion', (p) => `${p.name}'s life total doubles.`, (x, p) => x.life(p.id, Math.max(0, p.life))],
    [69, 'Nice.', () => 'Everyone high-fives and draws two cards.'],
    [79, 'Meteor Strike', (p) => `Everyone except ${p.name} takes 10 damage.`, (x, p) => x.others(p.id).forEach((o) => x.life(o.id, -10))],
    [89, 'Chaos Storm', () => 'Three chaos events hit, one after another.', (x) => x.fire(3)],
    [96, 'Ascension', (p) => `For 2 rounds, ${p.name}'s creatures get +5/+5 and have trample and indestructible.`,
      (x, p) => x.timed({ name: `Ascended: ${p.name}`, icon: '🌟', art: 'god', color: 'W', subtype: 'Blessing', text: `${p.name}'s creatures get +5/+5 and have trample and indestructible.`, onEnd: `${p.name}'s creatures are mortal again.` }, 2)],
    [99, 'Life Heist', (p) => `${p.name} swaps life totals with the player who has the most life. Already the leader? They gain 20 life.`, (x, p) => {
      const top = x.players.reduce((a, b) => (b.life > a.life ? b : a));
      if (top.id === p.id || top.life === p.life) { x.life(p.id, 20); return; }
      const d = top.life - p.life;
      x.life(p.id, d);
      x.life(top.id, -d);
    }],
    [100, 'NATURAL 100', (p) => `The dice kneel. Every opponent loses half their life, and ${p.name} draws seven cards.`, (x, p) => x.others(p.id).forEach((o) => x.life(o.id, -half(o.life)))],
  ];
  const insaneFor = (v) => { const r = INSANE.find((e) => v <= e[0]); return { title: r[1], text: r[2], act: r[3] }; };

  /* ---------------------------------------------------------------- weather
     One at a time: a new one replaces the old. kind picks the animation in js/stage.js and the colors in css/style.css. */
  const WEATHER = [
    { kind: 'storm', icon: '⛈️', name: 'Thunderstorm', color: 'U', art: '!Lightning Storm', text: 'Whenever a player casts their second spell in a turn, lightning hits them for 3 damage.', end: 'The thunder rolls away.' },
    { kind: 'fog', icon: '🌫️', name: 'Thick Fog', color: 'G', art: '!Fog', text: 'Nobody can see what they\'re hitting. Combat damage dealt to players is cut in half, rounded down.', end: 'The fog lifts. Combat damage is back to normal.' },
    { kind: 'blood', icon: '🌕', name: 'Blood Moon Rising', color: 'R', art: '!Blood Moon', text: 'All creatures get +2/+0. Whenever a creature dies, its controller loses 1 life.', end: 'The moon fades. Creatures lose the +2/+0.' },
    { kind: 'snow', icon: '❄️', name: 'Blizzard', color: 'U', art: '!Blizzard', text: 'Creatures enter tapped, and nothing has haste.', end: 'The snow melts. Creatures enter normally again.' },
    { kind: 'heat', icon: '🔥', name: 'Heat Wave', color: 'R', art: '!Heat Wave', text: 'At the beginning of each player\'s upkeep, they take 1 damage. The first spell each player casts on their turn costs {1} less.', end: 'It finally cools down.' },
    { kind: 'aurora', icon: '🌌', name: 'Northern Lights', color: 'G', art: '!Aurora Eidolon', text: 'At the beginning of each player\'s upkeep, they scry 2.', end: 'The lights fade.' },
    { kind: 'meteor', icon: '☄️', name: 'Meteor Shower', color: 'R', art: '!Meteor Shower', level: 2, text: 'At the end of each player\'s turn, they flip a coin. Tails: a meteor deals 2 damage to them. Heads: they create a Treasure.', end: 'The sky is clear again.' },
    { kind: 'tornado', icon: '🌪️', name: 'Tornado', color: 'G', art: '!Tornado', level: 2, text: 'At the beginning of each player\'s upkeep, they return a nonland permanent they control to its owner\'s hand. If they do, they draw a card.', end: 'The wind dies down.' },
    { kind: 'rainbow', icon: '🌈', name: 'Double Rainbow', color: 'M', art: '!Rainbow Vale', text: 'Lands tap for mana of any color. Whenever a player casts a spell that\'s two or more colors, they gain 2 life.', end: 'The rainbow is gone. Lands make their normal colors.' },
    { kind: 'eclipse', icon: '🌑', name: 'Eclipse', color: 'B', art: '!Midnight Reaper', text: 'It\'s too dark to fly: creatures lose flying. Creature spells cost {1} less.', end: 'The sun is back. Flyers can fly again.' },
  ];

  /* ------------------------------------------------- time bombs: nobody knows what's inside until it goes off
     go(x) returns the text. x is the same helper object rolls get. */
  const BOMBS = [
    { go: (x) => { const n = rand(4, 8); x.players.forEach((p) => x.life(p.id, -n)); return `Plain old explosives. Everyone takes ${n} damage.`; } },
    { go: (x) => { x.fire(2); return 'It was full of chaos! Two events burst out, one after another.'; } },
    { go: (x) => { x.fire(1, 'roll'); return 'It was full of dice! Everybody get ready to roll.'; } },
    { go: (x) => { x.fire(1, 'weather'); return 'It blew a hole in the sky. The weather is changing.'; } },
    { go: () => 'It was a piñata. Each player creates two Treasures and draws a card.' },
    { go: () => 'A shockwave! Each player sacrifices a creature with the lowest power they control.' },
    { go: (x) => { const [v] = x.any(1); x.life(v.id, -10); return `It was addressed to ${v.name}, who takes 10 damage. Everyone else draws a card for the emotional support.`; } },
    { go: () => 'Confetti. That\'s it. Everyone claps. Each player gains a little dignity.' },
    { go: () => 'It was an EMP. Tap all artifacts and lands.' },
  ];

  /* -------------------------------------------- raid bosses change at half HP. act(x, s): s is the boss's status */
  const RAGES = [
    { title: 'Tail Swipe', text: 'It lashes out and deals 4 damage to each player right now.', act: (x) => x.all(-4) },
    { title: 'Second Wind', text: 'It catches its breath and heals 8 HP.', act: (x, s) => { s.boss.hp = Math.min(s.boss.max, s.boss.hp + 8); } },
    { title: 'Burning Scales', text: 'From now on, each creature that attacks it takes 2 damage.', stays: true },
    { title: 'Terrifying Presence', text: 'From now on, only creatures with power 3 or more can attack it.', stays: true },
    { title: 'Berserk', text: 'If it survives, it hits for 5 more damage. But whoever lands the last hit also gets three Treasures.', stays: true, act: (x, s) => {
      s.endHit += 5;
      const more = (t) => t.replace(/deals \d+ damage/g, `deals ${s.endHit} damage`);
      s.custom.text = more(s.custom.text);
      s.custom.onEnd = more(s.custom.onEnd);
    } },
  ];

  /* ----------------------------------------------------------- put them all in the event pool */
  ROLLS.forEach((r) => {
    const table = (r.bands || []).map((b, i) => `${i ? r.bands[i - 1][0] + 1 : 1}${b[0] > (i ? r.bands[i - 1][0] + 1 : 1) ? ` to ${b[0]}` : ''}: ${b[1]}`).join('. ');
    CM.EVENTS.push({ id: `roll_${r.id}`, when: ['turn'], minLevel: r.level || 1, notIn: ['horde'], icon: r.icon, name: r.name, art: r.art, action: 'roll', roll: r.id, text: r.text, browse: table });
  });
  WEATHER.forEach((w) => CM.EVENTS.push({ id: `weather_${w.kind}`, when: ['turn'], minLevel: w.level || 1, weight: 0.5, icon: w.icon, name: w.name, art: w.art, action: 'weather', wx: w.kind, text: w.text }));
  CM.EVENTS.push({ id: 'time_bomb', when: ['turn'], minLevel: 1, weight: 3, notIn: ['horde'], icon: '💣', name: 'Tick, Tick, Tick…', art: '!Goblin Grenade', action: 'bomb',
    text: 'A bomb lands in the middle of the table. Nobody knows what\'s inside, only that it goes off when its timer runs out. Feeling brave? Cut a wire on its card.' });
  CM.EVENTS.push({ id: 'kaiju', when: ['turn'], minLevel: 1, weight: 3, notIn: ['horde'], icon: '🦖', name: 'Kaiju Battle!', art: '!Savage Twister', action: 'kaiju',
    text: 'Two giant creatures are about to fight on this screen. Pick a side and bet your life on it!' });

  root.CMHappenings = { ROLLS, INSANE, insaneFor, WEATHER, BOMBS, RAGES };
})(window);
