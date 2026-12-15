/* ChaosMagic: everything that can happen when a wild card turns out to be a creature.
   The creature never stays on the battlefield. It attacks, fights, helps or changes things, then it's gone.

   To add one: { id, tone, icon, title, make(x) } plus, if needed,
     tone    'bad' (it attacks), 'good' (it helps) or 'weird'
     weight  how often it comes up within its tone (default 2)
     level   lowest chaos level where it can appear
     need    what the card or table must have: 'size' (a fixed power/toughness), 'hit' (power 1+), 'abilities', 'type' (a creature type),
             'mv' (a known mana value), 'versus' (not co-op), 'crowd' (3+ players still in)
     maxP    skip it for creatures with more power than this
   make(x) returns { text } plus, if needed,
     board   text for the Board State; having it makes the effect timed. rounds: overrides how long.
     onEnd   what to undo when the timer ends.        note    one judge's note
     life    [{ ids: 'all' | [player ids], n }]: life changes the app applies itself (only for things nobody can choose or prevent)
     hold    'all' | [player ids]: those players' chosen creature carries the card, so it's tracked on their seat and phone
     holdNote  what that creature gets                cues    false: don't remind people about the card's own rules text
     boss    hit points for a raid boss               endHit  damage everyone takes if the timer runs out
   x has: name, p, q, size, text, type, mv, rounds, cur (current player), players (still in), any(n) (n random players), d(n), coop, all ("each player") */
(function (root) {
  'use strict';
  const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, n));
  const s = (n) => (n === 1 ? '' : 's');
  const names = (ps) => ps.map((p) => p.name).join(' and ');
  const abilities = (x) => (x.text ? `\nAbilities: ${x.text}` : '');
  const PICK_NOTE = 'Put a die or a token on the chosen creature so everyone can see which one it is. No creature? You miss out.';
  const COPY = 'This creature is a copy of the card: its name, size and abilities.';

  const LIST = [
    /* ------------------------------------------------------------- it attacks */
    { id: 'attack', tone: 'bad', weight: 5, icon: '⚔️', title: 'ChaosMagic — Attack!', need: ['hit'], make: (x) => ({
      text: `${x.name} attacks every player right now as a ${x.p}/${x.q}! Block it with any of your untapped creatures, or take ${x.p} damage. After combat it vanishes.`,
      note: 'Every player faces their own copy. Its keywords count, so a flyer can only be blocked by flying or reach. Tapped creatures can\'t block.' }) },
    { id: 'fight', tone: 'bad', weight: 5, icon: '🥊', title: 'Fight Night!', need: ['hit'], make: (x) => ({
      text: `Right now, each player picks a creature they control to fight a ${x.p}/${x.q} copy of ${x.name}. If yours kills it and survives, draw a card. No creature to send? Take ${x.p} damage. Then the copies vanish.`,
      note: 'Fighting: each creature deals damage equal to its power to the other. Everyone fights their own copy at the same time.' }) },
    { id: 'direct_hit', tone: 'bad', weight: 3, icon: '💥', title: 'Direct Hit!', need: ['hit'], maxP: 6, make: (x) => ({
      text: `${x.name} slams into the table and deals ${x.p} damage to ${x.all}. Life totals are already updated.`, life: [{ ids: 'all', n: -x.p }] }) },
    { id: 'kingslayer', tone: 'bad', icon: '👑', title: 'Kingslayer', need: ['hit', 'versus'], maxP: 10, make: (x) => {
      const top = Math.max(...x.players.map((p) => p.life));
      const hit = x.players.filter((p) => p.life === top);
      return { text: `${x.name} goes after whoever has the most life. That's ${names(hit)}, who take${hit.length > 1 ? '' : 's'} ${x.p} damage. Life totals are already updated.`, life: [{ ids: hit.map((p) => p.id), n: -x.p }] };
    } },
    { id: 'hunt', tone: 'bad', weight: 3, icon: '🎯', title: 'The Hunt', need: ['hit', 'versus'], make: (x) => {
      const [v] = x.any(1);
      return { text: `${x.name} is hunting ${v.name}. ${v.name} must sacrifice a creature or take ${x.p} damage. Any other player may step in and take the ${x.p} damage instead. Whoever does draws two cards.` };
    } },
    { id: 'rampage', tone: 'bad', level: 2, icon: '🌋', title: 'Rampage', need: ['hit'], maxP: 5, make: (x) => ({
      text: `${x.name} tramples the whole battlefield and deals ${x.p} damage to every creature. Then it wanders off.` }) },
    { id: 'feeding_time', tone: 'bad', icon: '🍖', title: 'Feeding Time', make: (x) => ({
      text: `${x.name} is hungry. Each player sacrifices a creature or loses ${clamp(x.p, 2, 5)} life.` }) },
    { id: 'let_them_fight', tone: 'bad', icon: '🐲', title: 'Let Them Fight', need: ['hit', 'versus'], make: (x) => {
      const [a, b] = x.any(2);
      return { text: `${x.name} picks a fight between ${a.name} and ${b.name}. They each choose a creature they control, and those creatures fight. If your creature dies, you take ${x.p} damage too.`, note: 'If one of them has no creature, they take the damage instead.' };
    } },
    { id: 'roar', tone: 'bad', icon: '😱', title: 'Terrifying Roar', need: ['hit'], make: (x) => ({
      text: `${x.name} roars. For ${x.rounds} rounds, creatures with power less than ${Math.max(2, x.p)} can't block.`,
      board: `Creatures with power less than ${Math.max(2, x.p)} can't block.`, onEnd: 'Every creature can block again.', cues: false }) },
    { id: 'frenzy', tone: 'bad', icon: '🩸', title: 'Blood Frenzy', make: (x) => ({
      text: `${x.name} drives everything wild. For 1 round, every creature attacks on its controller's turn if it can.`,
      board: 'Every creature must attack on its controller\'s turn if it can.', rounds: 1, onEnd: 'Creatures can stay home again.', cues: false }) },
    { id: 'raid_boss', tone: 'bad', weight: 3, level: 2, icon: '🐉', title: 'Raid Boss', need: ['hit'], make: (x) => {
      const hp = 5 * x.players.length + 2 * Math.min(x.p, 10);
      const hit = Math.min(x.p + 2, 10);
      const rule = `On your turn, your creatures may attack it instead of a player, and anything that damages a creature or player can hit it. It never blocks. Whoever lands the last hit draws three cards.`;
      return { text: `${x.name} is a raid boss with ${hp} HP! ${rule} If it's still alive when the timer ends, it deals ${hit} damage to ${x.all}.`,
        board: `${rule} If it's still alive when this ends, it deals ${hit} damage to ${x.all}.`, boss: hp, endHit: hit,
        onEnd: `The boss survived! It deals ${hit} damage to ${x.all}. Life totals are already updated.`, cues: false, note: 'Tap the boss on the main screen to count down its HP.' };
    } },
    { id: 'roulette', tone: 'bad', weight: 3, icon: '🎰', title: 'Monster Roulette', need: ['hit', 'versus'], maxP: 10, make: (x) => {
      const [v] = x.any(1);
      return { text: `${x.name} spins around with its eyes closed and charges… ${v.name}! They take ${x.p} damage. Life totals are already updated.`, life: [{ ids: [v.id], n: -x.p }] };
    } },
    { id: 'sticky_claws', tone: 'bad', icon: '🧤', title: 'Sticky Claws', make: (x) => ({
      text: `${x.name} raids everyone's pockets. Each player discards a card at random, then whoever discarded the card with the highest mana value draws two cards. Ties all draw.` }) },
    { id: 'land_muncher', tone: 'bad', level: 2, icon: '🕳️', title: 'Land Muncher', make: (x) => ({
      text: `${x.name} chews up the scenery. Each player returns a land they control to their hand.` }) },
    { id: 'kidnapped', tone: 'bad', level: 2, icon: '🪤', title: 'Kidnapped!', need: ['versus'], make: (x) => {
      const [v] = x.any(1);
      return { text: `${x.name} grabs ${v.name}'s creature with the highest power and runs. Exile it. In ${x.rounds} rounds it comes back with two +1/+1 counters and a story to tell.`,
        board: `${x.name} is holding ${v.name}'s creature in exile.`, onEnd: `${v.name}'s creature returns to the battlefield with two +1/+1 counters on it.`, cues: false, note: 'Tied for highest power? Its controller picks. No creature? It leaves empty-handed.' };
    } },

    /* ---------------------------------------------------------------- it helps */
    { id: 'land_gift', tone: 'good', icon: '🌱', title: 'Nature\'s Gift', make: (x) => ({
      text: `Flowers grow wherever ${x.name} steps. Each player may put a land card from their hand onto the battlefield. Anyone who doesn't draws a card.` }) },
    { id: 'evolution', tone: 'good', level: 2, icon: '🦋', title: 'Evolution', make: (x) => ({
      text: `${x.name} shows the way. Each player may sacrifice a creature to search their library for a creature card with mana value exactly 1 higher, put it onto the battlefield and shuffle.` }) },
    { id: 'bounty', tone: 'good', icon: '🤠', title: 'Bounty Board', need: ['versus'], make: (x) => {
      const [v] = x.any(1);
      return { text: `${x.name} puts a price on ${v.name}'s head. For ${x.rounds} rounds, whoever deals combat damage to ${v.name} creates two Treasures, once each turn. ${v.name} draws two cards now to prepare.`,
        board: `Whoever deals combat damage to ${v.name} creates two Treasures, once each turn.`, onEnd: `The bounty on ${v.name} is closed.`, cues: false };
    } },
    { id: 'healing', tone: 'good', icon: '💚', title: 'Healing Aura', need: ['size'], make: (x) => {
      const n = Math.min(x.q, 10);
      return { text: `${x.name} watches over ${x.coop ? 'the team' : 'the table'}. ${x.coop ? 'Your team' : 'Each player'} gains ${n} life. Life totals are already updated.`, life: [{ ids: 'all', n }] };
    } },
    { id: 'hoard', tone: 'good', weight: 3, icon: '💰', title: 'Treasure Hoard', make: (x) => {
      const n = clamp(x.p, 1, 3);
      return { text: `${x.name} left its hoard unguarded. Each player creates ${n} Treasure token${s(n)}.` };
    } },
    { id: 'training', tone: 'good', weight: 3, icon: '🏋️', title: 'Training Montage', make: (x) => {
      const n = clamp(x.p, 1, 4);
      return { text: `${x.name} trains one creature for each player. Put ${n} +1/+1 counter${s(n)} on a creature you control. These stay.` };
    } },
    { id: 'wisdom', tone: 'good', icon: '📜', title: 'Ancient Wisdom', make: (x) => {
      const n = clamp(x.p, 2, 6);
      return { text: `${x.name} shares what it knows. Each player looks at the top ${n} cards of their library, puts one into their hand and the rest on the bottom in any order.` };
    } },
    { id: 'recruit', tone: 'good', weight: 1, icon: '📯', title: 'Open Recruitment', need: ['mv'], make: (x) => ({
      text: `${x.name} is recruiting. Each player may search their library for a creature card with mana value ${Math.max(1, x.mv)} or less, show it, put it into their hand and shuffle.` }) },
    { id: 'rise_again', tone: 'good', icon: '⚰️', title: 'Rise Again', need: ['mv'], make: (x) => ({
      text: `${x.name} calls the dead. Each player may return a creature card with mana value ${Math.max(1, x.mv)} or less from their graveyard to the battlefield.` }) },
    { id: 'bodyguard', tone: 'good', icon: '🛡️', title: 'Bodyguard', make: (x) => {
      const n = clamp(x.q, 1, 3);
      return { text: `${x.name} guards everyone for ${x.rounds} rounds. The first time each player would take damage each turn, prevent ${n} of it.`,
        board: `The first time each player would take damage each turn, prevent ${n} of it.`, onEnd: 'The bodyguard is off duty.', cues: false };
    } },
    { id: 'battle_cry', tone: 'good', icon: '📣', title: 'Battle Cry', make: (x) => ({
      text: `${x.name} rallies the troops. For ${x.rounds} rounds, all creatures get +1/+1 and have haste.`,
      board: 'All creatures get +1/+1 and have haste.', onEnd: 'Creatures lose the +1/+1 and haste.', cues: false }) },
    { id: 'tribe', tone: 'good', icon: '🐾', title: 'Call of the Pack', need: ['type'], make: (x) => ({
      text: `${x.name} calls its own kind. Each player may choose a creature they control to become a ${x.type} as well. For ${x.rounds} rounds, every ${x.type} gets +2/+2.`,
      board: `Every ${x.type} gets +2/+2, including the creature each player chose to become one.`, onEnd: `The chosen creatures aren't a ${x.type} any more, and the +2/+2 is gone.`, cues: false, note: PICK_NOTE }) },
    { id: 'underdog', tone: 'good', icon: '🐕', title: 'Underdog\'s Champion', need: ['versus'], make: (x) => {
      const low = Math.min(...x.players.map((p) => p.life));
      const [v] = x.players.filter((p) => p.life === low);
      return { text: `${x.name} sides with the underdog. ${v.name} has the least life, so one creature they control becomes a copy of ${x.name} for ${x.rounds} rounds.`, board: `${v.name}'s chosen creature is a copy of ${x.name}.`,
        onEnd: `${v.name}'s creature turns back into itself.`, hold: [v.id], holdNote: COPY, note: PICK_NOTE };
    } },

    /* ------------------------------------------------------------ it gets weird */
    { id: 'grant', tone: 'weird', weight: 3, icon: '🧬', title: 'Borrowed Power', need: ['abilities'], make: (x) => ({
      text: `Starting with ${x.cur}, each player chooses target creature they control. For ${x.rounds} rounds, it has all the abilities of ${x.name}. Its power and toughness don't change.${abilities(x)}`,
      board: `Each player's chosen creature has all the abilities of ${x.name}.${abilities(x)}`, onEnd: `The chosen creatures lose the abilities of ${x.name}.`,
      hold: 'all', holdNote: 'The chosen creature has these abilities. Its own power and toughness don\'t change.', note: PICK_NOTE }) },
    { id: 'all', tone: 'weird', weight: 3, icon: '🧪', title: 'Mass Mutation', need: ['abilities'], make: (x) => ({
      text: `For ${x.rounds} rounds, every creature on the battlefield has all the abilities of ${x.name}. Power and toughness don't change.${abilities(x)}`,
      board: `Every creature has all the abilities of ${x.name}. Power and toughness don't change.${abilities(x)}`, onEnd: `Creatures lose the abilities of ${x.name}.` }) },
    { id: 'mirror', tone: 'weird', weight: 3, icon: '🪞', title: 'Funhouse Mirror', need: ['size'], make: (x) => ({
      text: `Starting with ${x.cur}, each player chooses target creature, anyone's, and puts counters on it until it's ${x.p}/${x.q}, the size of ${x.name}. Use plus counters to make it bigger and minus counters to make it smaller. In ${x.rounds} rounds, those counters come off.`,
      board: `Each player's chosen creature is ${x.p}/${x.q}, the size of ${x.name}, because of the counters on it. When this ends, take those counters off.`,
      onEnd: `Take the ${x.name} counters off. Those creatures go back to their normal size.`, cues: false,
      note: 'Match power and toughness separately if they need different amounts. Use dice that look different from your other counters, because these come off when the timer ends.' }) },
    { id: 'shapeshift', tone: 'weird', weight: 3, icon: '🎭', title: 'Shapeshift', make: (x) => ({
      text: `Starting with ${x.cur}, each player chooses a creature they control. For ${x.rounds} rounds, it becomes a copy of ${x.name}.`, board: `Each player's chosen creature is a copy of ${x.name}.`,
      onEnd: 'The chosen creatures turn back into themselves.', hold: 'all', holdNote: COPY, note: PICK_NOTE }) },
    { id: 'clone_army', tone: 'weird', level: 2, icon: '👥', title: 'One Size Fits All', need: ['size'], make: (x) => ({
      text: `For ${x.rounds} rounds, every creature has base power and toughness ${x.p}/${x.q}, just like ${x.name}. Counters and bonuses still add on top.`,
      board: `Every creature has base power and toughness ${x.p}/${x.q}. Counters and bonuses still add on top.`, onEnd: 'Creatures go back to their normal size.', cues: false }) },
    { id: 'favorite', tone: 'weird', icon: '💘', title: 'It Picked a Favorite', need: ['versus'], make: (x) => {
      const [v] = x.any(1);
      return { text: `${x.name} likes ${v.name} best. One creature ${v.name} controls becomes a copy of ${x.name} for ${x.rounds} rounds. Everyone else draws a card to get over it.`, board: `${v.name}'s chosen creature is a copy of ${x.name}.`,
        onEnd: `${v.name}'s creature turns back into itself.`, hold: [v.id], holdNote: COPY, note: PICK_NOTE };
    } },
    { id: 'friend_or_foe', tone: 'weird', weight: 3, icon: '🪙', title: 'Friend or Foe?', need: ['hit'], make: (x) => ({
      text: `Nobody knows whose side ${x.name} is on. Each player flips a coin. Heads: gain ${x.p} life. Tails: take ${x.p} damage.` }) },
    { id: 'tame_it', tone: 'weird', weight: 3, icon: '🎲', title: 'Tame the Beast', need: ['hit', 'versus'], make: (x) => {
      const rolls = x.players.map((p) => ({ p, r: x.d(20) }));
      const hi = Math.max(...rolls.map((r) => r.r));
      const lo = Math.min(...rolls.map((r) => r.r));
      const all = rolls.map((r) => `${r.p.name} ${r.r}`).join(', ');
      if (hi === lo) return { text: `Everyone tried to tame ${x.name} and rolled a ${hi}. It's impressed. Each player draws a card.` };
      const won = rolls.filter((r) => r.r === hi).map((r) => r.p);
      const lost = rolls.filter((r) => r.r === lo).map((r) => r.p);
      const n = clamp(x.p, 1, 5);
      return { text: `Everyone tries to tame ${x.name}. The app rolled a d20 for each player: ${all}. ${names(won)} tamed it and put${won.length > 1 ? '' : 's'} ${n} +1/+1 counter${s(n)} on a creature they control. ${names(lost)} got bitten for ${n} damage, which is already applied.`,
        life: [{ ids: lost.map((p) => p.id), n: -n }] };
    } },
    { id: 'bargain', tone: 'weird', weight: 3, icon: '🤝', title: 'Deal With the Beast', need: ['hit'], maxP: 8, make: (x) => ({
      text: `${x.name} offers a deal. On three, everyone shows thumbs up or thumbs down. Thumbs up: take ${x.p} damage and draw two cards. Thumbs down: nothing happens. If everyone says yes, it's flattered and deals no damage.` }) },
    { id: 'auction', tone: 'weird', icon: '🔨', title: 'Monster Auction', need: ['hit', 'versus'], make: (x) => ({
      text: `${x.name}'s strength is up for auction. Starting with ${x.cur}, players bid life out loud until nobody goes higher. The winner pays that life and puts ${Math.min(x.p, 8)} +1/+1 counter${s(Math.min(x.p, 8))} on a creature they control.` }) },
    { id: 'migration', tone: 'weird', level: 2, icon: '🦬', title: 'The Great Migration', need: ['versus'], make: (x) => ({
      text: `${x.name} leads the herd. Each player chooses a creature they control and gives it to the player on their left for ${x.rounds} rounds. It has haste.`,
      board: 'The creature each player gave to their left is still over there. It has haste.', onEnd: 'Give every borrowed creature back to its owner.', cues: false, note: 'Keep the borrowed creature turned a little sideways so nobody forgets whose it is.' }) },
    { id: 'best_roar', tone: 'weird', weight: 3, icon: '🗣️', title: 'Best Impression', need: ['versus'], make: (x) => ({
      text: `Starting with ${x.cur}, each player does their best impression of ${x.name}. On three, everyone points at their favorite (not themselves). Most votes draws two cards. Anyone who refuses loses 3 life.` }) },
    { id: 'rps', tone: 'weird', icon: '✊', title: 'Rock, Paper, Claws', need: ['versus'], make: (x) => {
      const [a, b] = x.any(2);
      const n = clamp(x.p, 2, 6);
      return { text: `${x.name} demands entertainment. ${a.name} and ${b.name} play rock, paper, scissors, best of three. The winner draws two cards. The loser takes ${n} damage.` };
    } },
    { id: 'switcheroo', tone: 'weird', icon: '🙃', title: 'Switcheroo', make: (x) => ({
      text: `${x.name} turns everything upside down. For ${x.rounds} rounds, switch every creature's power and toughness.`,
      board: 'Every creature\'s power and toughness are switched.', onEnd: 'Power and toughness switch back to normal.', cues: false, note: 'Creatures with 0 power die right away, because their toughness becomes 0.' }) },
    { id: 'ghosts', tone: 'weird', level: 3, icon: '👻', title: 'Ghost Walk', make: (x) => ({
      text: `${x.name} turns everyone into ghosts. For 1 round, creatures can't be blocked.`, board: 'Creatures can\'t be blocked.', rounds: 1, onEnd: 'Creatures are solid again and can be blocked.', cues: false }) },
    { id: 'wheel', tone: 'weird', level: 3, icon: '🎡', title: 'Wheel of Misfortune', make: (x) => {
      const n = clamp(x.p, 3, 7);
      return { text: `${x.name} eats everyone's homework. Each player discards their hand, then draws ${n} cards.` };
    } },
    { id: 'nap_time', tone: 'weird', icon: '😴', title: 'Nap Time', make: (x) => ({
      text: `${x.name} falls asleep in the middle of the battlefield and nobody wants to wake it. For 1 round, creatures can't attack.`,
      board: 'Creatures can\'t attack.', rounds: 1, onEnd: 'It woke up. Creatures can attack again.', cues: false }) },
  ];

  /* Twists: sometimes the creature isn't quite itself. before(x) changes the creature, after(r, x) changes what happened.
     Every twist works with every effect, so each new one multiplies the variety. */
  const TWISTS = [
    { id: 'giant', icon: '🦣', name: 'Giant', tag: 'Double its usual size', ok: (x) => x.size && x.p > 0 && x.p <= 8, before: (x) => { x.p *= 2; x.q *= 2; } },
    { id: 'tiny', icon: '🐜', name: 'Pocket-Sized', tag: 'It shrank to a 1/1', ok: (x) => x.size && x.p > 1, before: (x) => { x.p = 1; x.q = 1; } },
    { id: 'enraged', icon: '😡', name: 'Enraged', tag: '+3 power', ok: (x) => x.size, before: (x) => { x.p += 3; } },
    { id: 'golden', icon: '🪙', name: 'Golden', tag: 'It drops Treasure', after: (r) => { r.text += '\n🪙 Golden: each player also creates a Treasure token.'; } },
    { id: 'cursed', icon: '🕯️', name: 'Cursed', tag: 'It leaves a curse', after: (r, x) => { r.text += `\n🕯️ Cursed: ${x.coop ? 'your team' : 'each player'} also loses 2 life, already applied.`; r.life = (r.life || []).concat({ ids: 'all', n: -2 }); } },
    { id: 'blessed', icon: '😇', name: 'Blessed', tag: 'It leaves a blessing', after: (r) => { r.text += '\n😇 Blessed: each player also draws a card.'; } },
    { id: 'fan', icon: '😻', name: 'Starstruck', tag: 'It has a favorite', ok: (x) => !x.coop && x.players.length > 2, after: (r, x) => { r.text += `\n😻 Starstruck: it's a huge fan of ${x.any(1)[0].name}, who also draws two cards.`; } },
    { id: 'double', icon: '✌️', name: 'Double Feature', tag: 'Two things happen', double: true },
  ];
  function chooseTwist(x, force) {
    const pool = TWISTS.filter((t) => !t.ok || t.ok(x));
    if (force) return pool.find((t) => t.id === force) || null;
    return Math.random() < 0.15 + x.level * 0.07 ? pool[Math.floor(Math.random() * pool.length)] : null; // 22% at level 1, 50% at level 5
  }
  // A second effect for Double Feature: only one-time effects, so there's never a second timer to track
  function chooseExtra(x, recent) {
    for (let i = 0; i < 30; i++) {
      const e = choose(x, recent);
      const r = e.make(x);
      if (!r.board && !recent.includes(e.id)) return Object.assign(r, { id: e.id, icon: e.icon, title: e.title });
    }
    return null;
  }

  function fits(e, x) {
    const has = { size: x.size, hit: x.size && x.p > 0, abilities: x.abilities, type: !!x.type, mv: typeof x.mv === 'number', versus: !x.coop && x.players.length > 1, crowd: x.players.length > 2 };
    return (e.need || []).every((n) => has[n]) && x.level >= (e.level || 1) && !(e.maxP && x.p > e.maxP);
  }
  function weighted(list, weight) {
    let r = Math.random() * list.reduce((n, v) => n + weight(v), 0);
    return list.find((v) => (r -= weight(v)) < 0) || list[list.length - 1];
  }
  // Tone first, then an effect: so it's a fair mix of good, bad and weird, with more attacks at higher chaos levels
  function choose(x, recent, force) {
    const pool = LIST.filter((e) => fits(e, x));
    const forced = force && pool.find((e) => e.id === force);
    if (forced) return forced;
    const fresh = pool.filter((e) => !(recent || []).includes(e.id));
    const use = fresh.length ? fresh : pool;
    const tones = ['bad', 'good', 'weird'].filter((t) => use.some((e) => e.tone === t));
    const tone = weighted(tones, (t) => (t === 'bad' ? 3 + x.level : 5));
    return weighted(use.filter((e) => e.tone === tone), (e) => e.weight || 2);
  }

  root.CMCreatures = { LIST, TWISTS, choose, chooseTwist, chooseExtra };
  if (typeof module !== 'undefined' && module.exports) module.exports = root.CMCreatures;
})(typeof window !== 'undefined' ? window : globalThis);
