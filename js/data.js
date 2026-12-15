/* ChaosMagic — content data: levels, roles, statuses, events, and the chaos card generator.
   Everything here is plain data + small helpers so new chaos is easy to add. */
window.CM = (function () {
  'use strict';

  const rand = (min, max) => Math.floor(Math.random() * (max - min + 1)) + min;
  const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
  const shuffle = (arr) => {
    const a = arr.slice();
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  };

  /* ---------------------------------------------------------------- LEVELS
     eventChance: chance of a chaos event at the start of each turn.
     chaosCardChance: chance the active player is gifted a chaos card each turn.
     startEvents: how many game-start events are rolled.
     bonusRounds: added to every status duration.
     eventSecs: Autopilot real-time seconds between chaos events.
     wildSecs: real-time seconds between Scryfall wild cards. wildHidden: hide the countdown. wildCap: Scryfall filter. */
  const LEVELS = [
    { level: 1, name: 'Spark',      tagline: 'A little weird. Mostly Magic.',      startEvents: 1, eventChance: 0.15, chaosCardChance: 0.05, bonusRounds: 0, nameGameSecs: 15, eventSecs: [420, 720], wildSecs: [480, 900], wildHidden: false, wildCap: 'mv<=3' },
    { level: 2, name: 'Flicker',    tagline: 'Reality starts to bend.',            startEvents: 1, eventChance: 0.25, chaosCardChance: 0.10, bonusRounds: 0, nameGameSecs: 12, eventSecs: [300, 540], wildSecs: [360, 720], wildHidden: false, wildCap: 'mv<=4' },
    { level: 3, name: 'Storm',      tagline: 'Roles, rules and regret.',           startEvents: 2, eventChance: 0.40, chaosCardChance: 0.15, bonusRounds: 0, nameGameSecs: 10, eventSecs: [210, 420], wildSecs: [240, 540], wildHidden: false, wildCap: 'mv<=6' },
    { level: 4, name: 'Maelstrom',  tagline: 'The table is no longer safe.',       startEvents: 3, eventChance: 0.55, chaosCardChance: 0.20, bonusRounds: 1, nameGameSecs: 8, eventSecs: [150, 300], wildSecs: [180, 360], wildHidden: true, wildCap: '' },
    { level: 5, name: 'Pure Chaos', tagline: 'Abandon all strategy.',              startEvents: 4, eventChance: 0.75, chaosCardChance: 0.30, bonusRounds: 1, nameGameSecs: 6, eventSecs: [90, 200], wildSecs: [90, 240], wildHidden: true, wildCap: '' },
  ];

  /* ----------------------------------------------------------------- MODES
     Adding a mode = adding an entry here (plus any mode-only events below, tagged with `modes`).
     roles: 'classes' (everyone gets a class at the start, all game, max one Tank) | 'siege' (exactly one Tank) | unset (no roles)
     statuses: statuses that apply all game. startEvents: event ids that always fire at game start.
     ms / hue: the mode's Mana-font symbol and accent color.
     coop: players share one life pool and fight a Horde deck that takes a turn every round. */
  const MODES = [
    { id: 'chaos', name: 'Chaos Free-for-All', icon: '🌀', ms: 'ms-chaos', hue: 'gold',
      tagline: 'Everyone for themselves. Random events, random effects, random everything.' },
    { id: 'siege', name: 'Tank Siege', icon: '🏰', ms: 'ms-artifact', hue: 'w', roles: 'siege',
      tagline: 'One random player becomes the Tank with 100 life. Everyone else teams up against them.' },
    { id: 'classes', name: 'Class Wars', icon: '🎭', ms: 'ms-planeswalker', hue: 'b', roles: 'classes', startEvents: ['class_assign'],
      tagline: 'Everyone starts with a class (Tank, Assassin, Cleric or Warrior) and keeps its powers all game. Chaos still happens around you.' },
    { id: 'regular', name: 'Regular Magic', icon: '🃏', ms: 'ms-c', hue: 'u', plain: true,
      tagline: 'Just a normal game. No events, no chaos. Life, poison, commander damage, turns, dice and the full-screen table view.' },
    { id: 'horde', name: 'Goblin Horde (Co-op)', icon: '👺', ms: 'ms-r', hue: 'r', coop: true,
      tagline: 'Everyone vs. a deck full of goblins. One shared life pool. The Horde flips cards every round.' },
  ];
  /* ----------------------------------------------------------------- ROLES
     life: null means "use the table's starting life". At most one Tank per game. */
  const ROLES = {
    tank:     { name: 'Tank',     icon: '🛡️', life: 100, gain: 30, unique: true,
                text: 'Your creatures have trample and first strike and get +5/+5. Every other player is on one team against you.' },
    assassin: { name: 'Assassin', icon: '🗡️', gain: -10,
                text: 'All damage dealt by sources you control is doubled.' },
    cleric:   { name: 'Cleric',   icon: '✨', gain: 0,
                text: 'Whenever a creature enters under your control or you cast a spell, gain 1 life.' },
    warrior:  { name: 'Warrior',  icon: '⚔️', gain: -5,
                text: 'All of your creatures have lifelink.' },
  };
  /* -------------------------------------------------------------- STATUSES
     Table-wide effects. rounds: [min, max] duration in rounds, or null for "all game". */
  const STATUSES = {
    smother_tide:   { name: 'Smother Tide',      icon: '🌊', rounds: [3, 5],
                      text: 'Every player controls an indestructible Smothering Tithe: whenever an opponent draws a card, that player may pay {2}. If they don\'t, you create a Treasure token. It can\'t be destroyed while this lasts.' },
    ten_billion:    { name: 'Ten Billion',       icon: '💎', rounds: [1, 2],
                      text: 'Every player\'s life total is 10,000,000,000. When this ends, life totals snap back to what they were before.' },
    tripler:        { name: 'Tripler',           icon: '✖️', rounds: [1, 3],
                      text: 'All effects of cards played are tripled: damage, life gain, card draw, tokens, counters, mana. If it has a number, triple it.' },
    unbreakable:    { name: 'Unbreakable',       icon: '🛡️', rounds: [2, 4],
                      text: 'All creatures have indestructible.' },
    painful_draws:  { name: 'Painful Knowledge', icon: '🩸', rounds: [2, 4],
                      text: 'Whenever a player draws a card, they take 1 damage.' },
    dice_upkeep:    { name: 'Gambler\'s Upkeep', icon: '🎲', rounds: [2, 3],
                      text: 'At the start of each turn, the active player rolls a d6, draws that many cards and takes that much damage. The app rolls it for you.' },
    two_card_hand:  { name: 'Two-Card Hand',     icon: '✌️', rounds: [2, 3],
                      text: 'Maximum hand size is 2, even during your turn. Whenever you have more than 2 cards in hand, discard down to 2 immediately.' },
    overgrowth:     { name: 'Overgrowth',        icon: '🌿', rounds: [2, 3],
                      text: 'All creatures get +2/+2.' },
    withering:      { name: 'Withering',         icon: '🥀', rounds: [1, 2],
                      text: 'All creatures get -1/-1.' },
    hush:           { name: 'Hush',              icon: '🤫', rounds: [1, 1],
                      text: 'No one can cast instants or activate abilities during another player\'s turn.' },
    echo_chamber:   { name: 'Echo Chamber',      icon: '📣', rounds: [1, 1],
                      text: 'Whenever a player casts an instant or sorcery spell, they copy it. They may choose new targets for the copy.' },
    reverse_order:  { name: 'Reverse!',          icon: '🔃', rounds: [1, 2],
                      text: 'Turn order is reversed. The app passes turns the other way while this lasts. Attack and "player on your left" effects go the other way too.' },
    mana_burn:      { name: 'Mana Burn',         icon: '🔥', rounds: [2, 3],
                      text: 'Old-school rules: whenever mana empties from your mana pool unused, you lose 1 life for each mana lost.' },
    all_haste:      { name: 'Adrenaline',        icon: '💨', rounds: [1, 3],
                      text: 'All creatures have haste.' },
    legends_free:   { name: 'Clone Wars',        icon: '👯', rounds: [2, 3],
                      text: 'The legend rule doesn\'t apply. Control as many copies of a legend as you like.' },
    open_book:      { name: 'Open Book',         icon: '📖', rounds: [2, 3],
                      text: 'Every player plays with the top card of their library revealed.' },
    shared_joy:     { name: 'Shared Joy',        icon: '🤝', rounds: [2, 3],
                      text: 'Whenever a player gains life, each other player gains that much life too.' },
    bloodlust:      { name: 'Bloodlust',         icon: '🩸', rounds: [1, 2],
                      text: 'All creatures attack each combat if able.' },
    copycat:        { name: 'Copycat',           icon: '🪞', rounds: [1, 2],
                      text: 'Whenever a player casts their first spell each turn, the player to their left may copy it. They may choose new targets.' },
    lead_times:     { name: 'Lead Times',        icon: '⏳', rounds: [3, 5],
                      text: 'Once each turn, each player may exile a card from their hand face up. At the beginning of your upkeep, put a time counter on each card you exiled this way. You may cast those cards from exile. They cost {1} less to cast for each time counter on them.' },
    // ---- mode statuses
    cursed_idol:    { name: 'The Cursed Idol',   icon: '🗿', rounds: [2, 4],
                      onEnd: 'The curse detonates! Whoever holds The Cursed Idol loses 5 life. Then the Idol crumbles to dust.',
                      text: 'One player controls The Cursed Idol. It can\'t be destroyed, sacrificed or exiled. Its controller loses 1 life each upkeep. Deal combat damage to a player to pass it to them. When this card\'s timer runs out, the curse detonates: whoever holds it loses 5 life.' },
    shared_yards:   { name: 'One Big Graveyard', icon: '🪦', rounds: [3, 5],
                      text: 'All graveyards count as one shared graveyard. Any player may cast an instant or sorcery from any graveyard by paying its mana cost plus {2}. Exile it afterward.' },
    // ---- table-wide effects
    truce:          { name: 'Sudden Truce',      icon: '🕊️', rounds: [1, 1],
                      text: 'Nobody can attack.' },
    tax_holiday:    { name: 'Commander Tax Holiday', icon: '🏖️', rounds: [1, 2],
                      text: 'Commander tax is 0. Cast your commander from the command zone for its normal cost, no matter how many times it has died.' },
    mana_flood:     { name: 'Mana Flood',        icon: '🌊', rounds: [1, 2],
                      text: 'Each player may play an additional land on each of their turns.' },
    mana_drought:   { name: 'Mana Drought',      icon: '🏜️', rounds: [1, 1],
                      text: 'Nobody can play lands.' },
    group_hug:      { name: 'Group Hug Hour',    icon: '🫂', rounds: [2, 3],
                      text: 'Whenever any player gains life, every player gains 1 life.' },
    silence:        { name: 'Silence!',          icon: '🤐', rounds: [1, 1],
                      text: 'No talking except to say card names, "go" and "pass". Every slip-up costs 1 life. The table is the judge.' },
    topsy_turvy:    { name: 'Topsy-Turvy',       icon: '🙃', rounds: [1, 2],
                      text: 'Each creature\'s power and toughness are switched.' },
    all_commanders: { name: 'Everyone\'s a Commander', icon: '👑', rounds: [2, 3],
                      text: 'Combat damage from every creature counts as commander damage from that creature. 21 from one creature knocks you out.' },
    clockwise:      { name: 'Clockwise Only',    icon: '🔁', rounds: [1, 2],
                      text: 'Each player can only attack the player on their left.' },
    gravity_well:   { name: 'Gravity Well',      icon: '🪨', rounds: [1, 2],
                      text: 'Creatures lose flying and can\'t gain flying.' },
    big_brain:      { name: 'All Is Revealed',   icon: '👁️', rounds: [1, 2],
                      text: 'Every player plays with their hand revealed.' },
    second_breakfast: { name: 'Second Breakfast', icon: '🥞', rounds: [1, 1],
                      text: 'Each player has two upkeep steps on each of their turns. "At the beginning of your upkeep" triggers twice.' },
    shapeshifter:   { name: 'Shapeshifter',      icon: '🦎', rounds: [2, 3],
                      text: 'All creatures are every creature type. Tribal synergies go wild.' },
    colorblind:     { name: 'Colorblind',        icon: '🌈', rounds: [2, 3],
                      text: 'All spells and permanents are all five colors.' },
    bargain:        { name: 'Bargain Bin',       icon: '🏷️', rounds: [1, 2],
                      text: 'The first spell each player casts each turn costs {2} less.' },
    thorns:         { name: 'Thorns',            icon: '🌵', rounds: [1, 2],
                      text: 'Whenever a creature deals combat damage to a player, that creature\'s controller takes 1 damage.' },
    zombie_apoc:    { name: 'Zombie Apocalypse', icon: '🧟', rounds: [1, 2],
                      text: 'Whenever a nontoken creature dies, its controller creates a 2/2 black Zombie creature token.' },
    peace_treaty:   { name: 'Peace Treaty',      icon: '📜', rounds: [1, 1],
                      text: 'Players can\'t target permanents or spells they don\'t control.' },
    bullies_lose:   { name: 'Bullies Lose',      icon: '🧸', rounds: [1, 2], minPlayers: 3,
                      text: 'Creatures can\'t attack the player with the lowest life total.' },
    fog_of_war:     { name: 'Fog of War',        icon: '🌫️', rounds: [1, 2],
                      text: 'All creatures have menace.' },
    hydra_heads:    { name: 'Hydra Heads',       icon: '🐍', rounds: [1, 2],
                      text: 'Whenever a creature dies, its controller creates two 1/1 green Snake creature tokens.' },
    jefferys_island: { name: 'Jeffery\'s Island', icon: '🏝️', rounds: [2, 3],
                      text: 'Any player may play a land at any time, even on someone else\'s turn. Do it sneakily: if another player calls you out while you do it, you sacrifice that land and another land.' },
    times_up:       { name: 'Time\'s Up',         icon: '⏱️', rounds: [1, 2],
                      text: 'Everyone has only 60 seconds for their turn. Someone counts it down out loud. When time runs out, the turn ends right there.' },
    swampland:      { name: 'Get Out of My Swamp', icon: '🐸', rounds: [3, 5],
                      text: 'All lands are Islands and Swamps in addition to their other types.' },
    alpha_wolf:     { name: 'Alpha Wolf',        icon: '🐺', rounds: [3, 4], minPlayers: 3,
                      text: 'Once each round, the Alpha Wolf may take control of one other player\'s turn and make their decisions. The pack bites back: if that player has a creature that can attack, at least one must attack the Alpha Wolf. The Wolf can\'t take the same player\'s turn two rounds in a row. Ends if only two players are left.' },
  };

  /* ---------------------------------------------------------------- EVENTS
     when: 'start' (rolled once when the game begins) and/or 'turn' (random during play).
     status: applies that table-wide status. action: special handling in app.js.
     modes: only in these modes. notIn: never in these modes.
     Placeholders: {player} {player2} (random players), {active}, {d4} {d6} {d20}. */
  const EVENTS = [
    // ---- Classes: only in the Class Wars mode, where this fires once at the start and lasts all game
    { id: 'class_assign', when: ['start'], minLevel: 1, modes: ['classes'], icon: '🎭', name: 'Choose Your Class', action: 'classes',
      text: 'Everyone gets a class.' },

    // ---- Used to be modes: now they're events and Board State cards
    { id: 'cmdr_swap_start', when: ['start', 'turn'], minLevel: 2, notIn: ['horde'], icon: '🔁', name: 'Commander Shuffle',
      text: 'Everyone passes their commander (wherever it is: command zone, battlefield, anywhere) to the player on their left. That card is now your commander. Color identity rules are off for this game. Commander damage already dealt stays put.' },
    { id: 'swamp_status', when: ['start', 'turn'], minLevel: 1, notIn: ['horde'], icon: '🐸', name: 'Get Out of My Swamp!', status: 'swampland',
      text: 'All lands are Islands and Swamps in addition to their other types. Islandwalk and swampwalk just got very good.' },
    { id: 'swamp_flood', when: ['turn'], minLevel: 1, requires: 'swampland', icon: '🌧️', name: 'Swamp Flood',
      text: 'Everyone searches their library for a basic land card, puts it onto the battlefield untapped, then shuffles.' },
    { id: 'bog_toll', when: ['turn'], minLevel: 2, requires: 'swampland', icon: '🪙', name: 'Bog Toll',
      text: 'Each player loses 1 life for every 3 lands they control. It\'s their swamp; you have to pay the toll.' },
    { id: 'ogre_tantrum', when: ['turn'], minLevel: 3, notIn: ['horde'], icon: '👹', name: 'Ogre Tantrum',
      text: '{player} yells "GET OUT OF MY SWAMP!" and chooses another player. That player sacrifices a land.' },
    // ---- Mode: Goblin Horde (co-op)
    { id: 'horde_frenzy', when: ['turn'], minLevel: 1, modes: ['horde'], icon: '👺', name: 'Goblin Frenzy', action: 'horde_extra',
      text: 'The Horde gets excited: it reveals {d4} extra cards on its next turn.' },
    { id: 'horde_reinforce', when: ['turn'], minLevel: 1, modes: ['horde'], icon: '🛡️', name: 'Reinforcements', action: 'life_all', amount: 5,
      text: 'Reinforcements arrive. The team gains 5 life. (Applied.)' },
    { id: 'horde_fuse', when: ['turn'], minLevel: 2, modes: ['horde'], icon: '🧨', name: 'Short Fuse',
      text: 'Every creature the Horde controls deals 1 damage to the team. Count them and adjust the shared life.' },
    { id: 'horde_trip', when: ['turn'], minLevel: 2, modes: ['horde'], icon: '🤸', name: 'Goblin Pileup', action: 'horde_mill',
      text: 'The goblins trip over each other. Mill {d6} cards from the Horde deck. (Applied.)' },
    { id: 'horde_boss', when: ['turn'], minLevel: 4, modes: ['horde'], icon: '👑', name: 'Goblin Warboss',
      text: 'The Horde creates a 5/5 red Goblin token with haste and trample. It attacks immediately.' },

    // Game-start setups
    { id: 'land_tapped',  when: ['start'], minLevel: 1, icon: '🏔️', name: 'Free Real Estate',
      text: 'Everyone searches their library for a basic land card, puts it onto the battlefield tapped, then shuffles.' },
    { id: 'start_tithe', notIn: ['horde'],  when: ['start'], minLevel: 2, icon: '💰', name: 'Tithes for All',
      text: 'Everyone starts the game with a Smothering Tithe on the battlefield. Grab a proxy.' },
    { id: 'two_card_start', when: ['start'], minLevel: 4, icon: '✌️', name: 'Two-Card Start', status: 'two_card_hand',
      text: 'Everyone shuffles their hand into their library and draws 2. Maximum hand size is 2, even during your turn.' },

    // Start or mid-game
    { id: 'cascade7',     when: ['start', 'turn'], minLevel: 3, icon: '🌀', name: 'Grand Cascade',
      text: 'Everyone cascades for 7: exile cards from the top of your library until you exile a nonland card with mana value less than 7. You may cast it without paying its mana cost. Put the rest on the bottom in a random order.' },
    { id: 'pick_number',  when: ['start', 'turn'], minLevel: 3, icon: '🔢', name: 'Pick a Number', action: 'pick_number',
      autoText: 'Everyone hides a hand behind their back and holds up some fingers. On three, reveal! Draw that many cards and lose that much life.',
      text: 'Everyone secretly picks a number, then reveals at the same time. Draw that many cards and take that much damage.' },
    { id: 'name_showdown', when: ['start', 'turn'], minLevel: 1, icon: '🗣️', name: 'Name-a-Card Showdown', action: 'name_game',
      autoText: 'Starting with {player} and going in turn order, everyone names a real Magic card. Count to 5 out loud for each person. No repeats. Last one standing searches their library for any card.',
      text: 'In turn order, everyone names a real Magic card. No repeats, no stalling. Whoever names the most wins and tutors for any card in their deck.' },
    { id: 'alpha_vote', notIn: ['horde'],   when: ['start', 'turn'], minLevel: 3, icon: '🐺', name: 'Choose the Alpha Wolf', action: 'alpha_vote', autoStatus: 'alpha_wolf',
      autoText: 'On three, everyone points at another player. Most fingers becomes the Alpha Wolf (ties: roll off). Once each round, the Alpha Wolf may take control of one other player\'s turn. But the pack bites back: that player must attack the Alpha Wolf with at least one creature if they can, and the Wolf can\'t pick the same player two rounds in a row.',
      text: 'Everyone votes for an Alpha Wolf. Once each round, the Alpha Wolf may take control of one other player\'s turn. But that player must attack the Alpha Wolf with at least one creature if they can, and the Wolf can\'t pick the same player two rounds in a row.' },

    // Status events (text comes from the status)
    { id: 'ev_smother', notIn: ['horde'],   when: ['start', 'turn'], minLevel: 1, status: 'smother_tide' },
    { id: 'ev_unbreak',   when: ['start', 'turn'], minLevel: 1, status: 'unbreakable' },
    { id: 'ev_overgrow',  when: ['turn'],          minLevel: 2, status: 'overgrowth' },
    { id: 'ev_ten_b',     when: ['start', 'turn'], minLevel: 2, status: 'ten_billion' },
    { id: 'ev_painful',   when: ['start', 'turn'], minLevel: 2, status: 'painful_draws' },
    { id: 'ev_hush',      when: ['turn'],          minLevel: 2, status: 'hush' },
    { id: 'ev_tripler',   when: ['start', 'turn'], minLevel: 3, status: 'tripler' },
    { id: 'ev_dice',      when: ['start', 'turn'], minLevel: 3, status: 'dice_upkeep' },
    { id: 'ev_twocard',   when: ['turn'],          minLevel: 4, status: 'two_card_hand' },
    { id: 'ev_wither',    when: ['turn'],          minLevel: 4, status: 'withering' },
    { id: 'ev_echo',      when: ['turn'],          minLevel: 5, status: 'echo_chamber' },

    // New statuses
    { id: 'ev_leadtimes', when: ['start', 'turn'], minLevel: 1, status: 'lead_times' },
    { id: 'ev_reverse',   when: ['turn'],          minLevel: 2, status: 'reverse_order' },
    { id: 'ev_manaburn',  when: ['start', 'turn'], minLevel: 2, status: 'mana_burn' },
    { id: 'ev_haste',     when: ['turn'],          minLevel: 1, status: 'all_haste' },
    { id: 'ev_legends',   when: ['start', 'turn'], minLevel: 2, status: 'legends_free' },
    { id: 'ev_openbook',  when: ['start', 'turn'], minLevel: 1, status: 'open_book' },
    { id: 'ev_sharedjoy', when: ['turn'],          minLevel: 2, notIn: ['horde'], status: 'shared_joy' },
    { id: 'ev_bloodlust', when: ['turn'],          minLevel: 3, status: 'bloodlust' },
    { id: 'ev_copycat',   when: ['turn'],          minLevel: 4, status: 'copycat' },
    // ---- Mode: Planar Chaos
    { id: 'planeswalk', when: ['start', 'turn'], minLevel: 1, weight: 2, icon: '🌌', name: 'Planeswalk!', action: 'planeswalk',
      text: 'The table shifts to a new plane.' },
    // ---- Mode: Hot Potato
    { id: 'idol_intro', when: ['start', 'turn'], minLevel: 2, notIn: ['horde'], icon: '🗿', name: 'The Cursed Idol', action: 'idol_intro', status: 'cursed_idol',
      text: '{player} gets The Cursed Idol. Proxy it in front of them. Pass it on by dealing combat damage to another player. When its timer runs out, the curse detonates and whoever holds it loses 5 life.' },
    { id: 'idol_hop', when: ['turn'], minLevel: 1, requires: 'cursed_idol', icon: '🥔', name: 'Hot Potato!',
      text: 'The Cursed Idol jumps to the player on its holder\'s left. No take-backs.' },
    { id: 'idol_double', when: ['turn'], minLevel: 3, requires: 'cursed_idol', icon: '🔥', name: 'Overheating',
      text: 'The Cursed Idol\'s holder loses 2 life and draws 2 cards. Hot hands, hot cards.' },
    // ---- Mode: Two-Headed Chaos
    { id: 'team_shuffle', when: ['start', 'turn'], minLevel: 2, notIn: ['horde'], icon: '👥', name: 'Team-Up!', action: 'teams',
      text: 'Teams are reshuffled.' },
    { id: 'team_betrayal', when: ['turn'], minLevel: 3, requires: 'teams', icon: '🔪', name: 'Et Tu?',
      text: 'Until the end of this round, teammates can attack each other. Damage dealt to a teammate this way is doubled.' },
    { id: 'team_gift', when: ['turn'], minLevel: 1, requires: 'teams', icon: '🤝', name: 'Teamwork',
      text: 'Each player gives their teammate a card from their hand. Then each team creates a 3/3 green Beast token under the control of the player with less life.' },
    // ---- Mode: Graveyard Party
    { id: 'yard_intro', when: ['start', 'turn'], minLevel: 2, icon: '🪦', name: 'Graveyard Party', status: 'shared_yards',
      text: 'All graveyards are one big shared graveyard. Any player may cast an instant or sorcery from any graveyard by paying its cost plus {2}. Exile it afterward. Everyone mills 4 to get the party started.' },
    { id: 'necro_rave', when: ['turn'], minLevel: 2, icon: '💀', name: 'Necro Rave',
      text: 'Everyone returns a creature card from any graveyard to the battlefield under their control. It has haste.' },
    { id: 'yard_swap', when: ['turn'], minLevel: 2, requires: 'shared_yards', icon: '🔄', name: 'Grave Robbers',
      text: 'Everyone swaps graveyards with the player on their left.' },
    { id: 'mill_party', when: ['turn'], minLevel: 1, requires: 'shared_yards', icon: '🎉', name: 'Mill Party',
      text: 'Everyone mills 5 cards. More guests for the party.' },
    { id: 'last_dance', when: ['turn'], minLevel: 3, icon: '🕺', name: 'Last Dance',
      text: 'Every creature card in every graveyard gains "You may cast this from a graveyard." until the end of this round. When a creature cast this way would leave the battlefield, exile it instead.' },

    { id: 'start_engines', when: ['start'], minLevel: 1, icon: '🏁', name: 'Start Your Engines!', cardRef: 'Muraganda Raceway', tokens: true,
      text: 'Everyone starts the game with a token copy of Muraganda Raceway on the battlefield. Start your engines! (If you have no speed, it starts at 1. It increases once on each of your turns when an opponent loses life. Max speed is 4.)' },
    { id: 'black_lotus', when: ['start', 'turn'], minLevel: 2, icon: '🪷', name: 'Black Lotus Special', cardRef: 'Black Lotus', tokens: true,
      text: 'Everyone gets a token copy of Black Lotus. Keep it next to your hand. You may cast it any time you could cast an instant. ({T}, Sacrifice it: Add three mana of any one color.)' },
    { id: 'surprise_counter', when: ['turn'], minLevel: 1, icon: '🚫', name: 'Counterspell!',
      text: 'If a spell was JUST cast and is still on the stack right now, it\'s countered. If nothing is on the stack, the counterspell fizzles and nothing happens. Too slow? The table votes on whether it got caught.' },
    { id: 'table_vote', when: ['turn'], minLevel: 1, icon: '🗳️', name: 'Democracy Hour',
      text: 'The table votes on one thing to change right now: destroy a permanent, give someone 5 life, or make someone draw 2. Majority wins. {player} breaks ties.' },
    { id: 'phone_friend', when: ['turn'], minLevel: 1, icon: '📞', name: 'Phone a Friend',
      text: '{player} calls someone who isn\'t playing, on speaker. If that person names a real Magic card, {player} gets it for free: search your library for it and put it into your hand, or grab a proxy if you don\'t have it. The table votes on whether the card is real.' },
    { id: 'search_history', when: ['turn'], minLevel: 2, icon: '🔍', name: 'Search History', cardRef: 'Vampiric Tutor',
      text: 'Everyone may cast a free Vampiric Tutor: search your library for a card, then shuffle and put that card on top, and lose 2 life. The catch: to cast it, you must read out the last ten things you searched on your phone. Anyone who doesn\'t want to share just skips it.' },
    { id: 'wedding_ring', when: ['turn'], minLevel: 2, notIn: ['horde'], icon: '💍', name: 'Wedding Ring', cardRef: 'Wedding Ring',
      customStatus: { name: '{player} 💍 {player2}', rounds: [2, 3], color: 'W', subtype: 'Bond',
        text: '{player} and {player2} are bound by the Wedding Ring. Whenever one of them draws a card, the other draws a card too. Creatures they control have lifelink. Whenever either of them gains life, the other gains that much too.',
        onEnd: 'The honeymoon is over. {player} and {player2} are single again.' },
      text: '{player} and {player2} are bound by the Wedding Ring! Whenever one of them draws a card, the other draws too. Their creatures have lifelink, and whenever either gains life, the other gains that much too.' },
    { id: 'tap_it', when: ['turn'], minLevel: 1, weight: 3, icon: '📱', name: 'Tap It! Cast It! Pass It!', action: 'tap_it',
      text: 'Phones out! Scan the code to join. Your phone shouts commands: tap it, cast it, discard it, pass it, hold priority. Do them as fast as you can. One wrong move and you\'re out. Longest chain wins: the winner draws 2 cards and gets a Chaos Card. The lowest score loses 3 life.' },
    { id: 'devil_fruit', when: ['turn'], minLevel: 2, notIn: ['horde'], icon: '🍇', name: 'Devil Fruit', autoStatus: null,
      customStatus: { name: '{player}\'s Devil Fruit', rounds: [3, 5], color: 'M', subtype: 'Curse',
        text: 'Creatures {player} controls have {keyword}. But the sea hates Devil Fruit: every water creature (Merfolk, Fish, Crab, Octopus, Kraken, Leviathan, Serpent, Squid, Whale, Shark, Turtle, Jellyfish) has deathtouch against creatures with Devil Fruit. 🗳️ Is it a water creature? The table votes.',
        onEnd: 'The Devil Fruit\'s power fades from {player}\'s creatures.' },
      text: '{player} ate a Devil Fruit! Creatures {player} controls gain {keyword}. But every water creature has deathtouch against Devil Fruit creatures. Never trust the ocean.' },
    { id: 'god_king', when: ['start', 'turn'], minLevel: 4, notIn: ['horde'], icon: '👑', name: 'The God-King', action: 'god_king',
      text: '{player} becomes the God-King for the rest of the game. Once each round, the God-King may declare a new house rule (it replaces their last one). And from now on, every time chaos strikes, the God-King chooses which of three events happens.' },
    // ---- Your ideas
    { id: 'brain_damage', when: ['turn'], minLevel: 2, icon: '🧠', name: 'Brain Damage',
      text: '{player} chooses any creature on the battlefield. It\'s brain dead: it loses all abilities and can\'t attack, but it can still block. Put a die on it as a reminder. It stays brain dead until it leaves the battlefield.' },
    { id: 'candy_baby', when: ['turn'], minLevel: 3, notIn: ['horde'], icon: '🍭', name: 'Like Taking Candy from a Baby',
      customStatus: { rounds: [1, 1], text: 'Once during each of their turns, each player may gain control of a nonland permanent another player controls. Everything taken goes back to its owner when this ends.', onEnd: 'Give back everything you took.' },
      text: 'For one full trip around the table, each player may steal one nonland permanent on their turn. Everything goes back when the round ends.' },
    { id: 'ev_jeffery', when: ['start', 'turn'], minLevel: 2, status: 'jefferys_island' },
    { id: 'small_loan', when: ['start', 'turn'], minLevel: 3, icon: '💰', name: 'A Small Loan of a Million Dollars',
      customStatus: { name: '{player}\'s Small Loan', text: '{player} is paying back a loan: at the beginning of their upkeep, they put a land they control into their graveyard. Clear this once they\'ve paid back 10 lands.' },
      text: '{player} takes out a small loan! They search their library for up to ten land cards, put them onto the battlefield tapped, then shuffle. To pay it back, at the beginning of each of their upkeeps they put a land they control into their graveyard, until they\'ve paid back 10.' },
    { id: 'adoption', when: ['turn'], minLevel: 2, notIn: ['horde'], icon: '🍼', name: 'Adoption Day',
      text: 'Everyone draws a card and reveals it. Each creature drawn this way is put up for adoption: everyone (the owner too) bids mana out loud, and the highest bidder pays that much and puts it onto the battlefield under their control. Ties: roll off. If nobody bids, the owner keeps it in hand.' },

    // ---- From the ideas list
    { id: 'bounty', when: ['turn'], minLevel: 1, notIn: ['horde'], icon: '🎯', name: 'Bounty Board',
      customStatus: { name: 'Bounty on {player}', rounds: [2, 3], text: '{player} is Most Wanted. Whoever deals the last point of damage that knocks them out draws 3 cards and gains 5 life.' },
      text: '{player} is Most Wanted! Whoever knocks them out collects the bounty: draw 3 cards and gain 5 life.' },
    { id: 'mirror_match', when: ['turn'], minLevel: 3, notIn: ['horde'], icon: '🪞', name: 'Mirror Match',
      text: 'Everyone swaps hands with the player sitting across from them. If someone has nobody across from them, they swap with {player}.' },
    { id: 'gift_exchange', when: ['turn'], minLevel: 2, notIn: ['horde'], icon: '🎁', name: 'Gift Exchange',
      text: 'Each player chooses a nonland permanent they control and gives control of it to an opponent of their choice. Choose secretly, then reveal and swap at the same time.' },
    { id: 'ev_truce', when: ['turn'], minLevel: 1, status: 'truce', icon: '🕊️', name: 'Sudden Truce',
      text: 'Nobody can attack until the end of the next round. Everyone draws 2 cards to celebrate.' },
    { id: 'kingmaker', when: ['turn'], minLevel: 3, notIn: ['horde'], icon: '🤴', name: 'Kingmaker',
      text: 'The player with the lowest life total chooses another player. That player skips their next turn.' },
    { id: 'lottery', when: ['turn'], minLevel: 2, icon: '🎰', name: 'The Lottery',
      text: 'Everyone rolls a d20. The highest roll searches their library for any card, puts it into their hand, then shuffles. Reroll ties.' },
    { id: 'card_roulette', when: ['turn'], minLevel: 2, icon: '🎡', name: 'Card Roulette',
      text: 'Everyone shuffles their hand into their library, then draws that many cards plus one.' },
    { id: 'ev_taxholiday', when: ['turn'], minLevel: 1, status: 'tax_holiday' },
    { id: 'wrong_commander', when: ['turn'], minLevel: 3, notIn: ['horde'], icon: '🎭', name: 'Wrong Commander',
      text: 'Each player may cast the commander of the player on their left once, without paying its mana cost, as a copy that is a token. It\'s theirs until it leaves the battlefield.' },
    { id: 'ev_flood', when: ['turn'], minLevel: 1, status: 'mana_flood' },
    { id: 'ev_drought', when: ['turn'], minLevel: 3, status: 'mana_drought' },
    { id: 'mulligan_bomb', when: ['turn'], minLevel: 4, icon: '💣', name: 'Mulligan Bomb',
      text: 'Everyone shuffles their hand into their library and draws 7, then puts 3 of those cards on the bottom.' },
    { id: 'chaos_draft', when: ['start', 'turn'], minLevel: 2, icon: '🧺', name: 'Chaos Draft', action: 'chaos_draft',
      text: 'The multiverse offers up these cards. Starting with {player} and going in turn order, each player drafts one into their hand. Proxy it. Cards nobody takes are lost.' },
    { id: 'floor_lava', when: ['turn'], minLevel: 3, icon: '🌋', name: 'The Floor Is Lava',
      text: 'The player (or players) who control the most lands sacrifice two of them.' },
    { id: 'ev_grouphug', when: ['turn'], minLevel: 1, notIn: ['horde'], status: 'group_hug' },
    { id: 'ev_silence', when: ['turn'], minLevel: 2, status: 'silence' },
    { id: 'ev_topsy', when: ['turn'], minLevel: 3, status: 'topsy_turvy' },
    { id: 'ev_allcmdr', when: ['turn'], minLevel: 4, notIn: ['horde'], status: 'all_commanders' },
    { id: 'ev_clockwise', when: ['turn'], minLevel: 2, notIn: ['horde'], status: 'clockwise' },
    { id: 'ev_gravity', when: ['turn'], minLevel: 2, status: 'gravity_well' },
    { id: 'ev_bigbrain', when: ['start', 'turn'], minLevel: 1, status: 'big_brain', icon: '👁️', name: 'All Is Revealed', text: 'All players play with their hands revealed.' },
    { id: 'ev_breakfast', when: ['turn'], minLevel: 3, status: 'second_breakfast' },
    { id: 'stretch', when: ['turn'], minLevel: 1, icon: '🧘', name: 'Stretch Break',
      text: 'Everyone stands up, stretches and grabs some water. Whoever sits back down last loses 1 life. Whoever sits first draws a card.' },
    { id: 'hype_man', when: ['turn'], minLevel: 1, icon: '🎤', name: 'Hype Man',
      text: '{player} narrates the next combat like a sports announcer. If the table approves of the performance, {player} draws a card.' },
    { id: 'accent_round', when: ['turn'], minLevel: 2, icon: '🗣️', name: 'Accent Round',
      customStatus: { name: '{accent} Accents', rounds: [1, 1], text: 'Everyone must talk like a {accent}. Every slip-up costs 1 life.' },
      text: 'Everyone must talk like a {accent} until the end of the next round. Every slip-up costs 1 life.' },

    // ---- Table politics: talk it out, vote, make deals. Every one cuts both ways.
    { id: 'threat_assessment', when: ['turn'], minLevel: 1, notIn: ['horde'], icon: '🚨', name: 'Threat Assessment',
      text: 'Starting with {player}, everyone gets 30 seconds to explain why they are NOT the threat. Then, on three, everyone points at the biggest threat. Most fingers loses 5 life but draws 2 cards. Ties: everyone tied does it.' },
    { id: 'scapegoat', when: ['turn'], minLevel: 2, notIn: ['horde'], icon: '🐐', name: 'Scapegoat',
      customStatus: { name: 'The Scapegoat', color: 'B', subtype: 'Curse',
        text: 'The next chaos event that hurts players (life loss, damage, sacrifice, discard) hits only the Scapegoat, as if they were every player. Then the Scapegoat chooses who the chaos event after that one hits. Clear this card once both have happened.' },
      text: 'On three, everyone points at one player. Most fingers becomes the Scapegoat (ties: roll off). The next chaos event that hurts players hits ONLY the Scapegoat, as if they were every player. In return, the Scapegoat chooses who the chaos event after that one hits.' },
    { id: 'public_enemy', when: ['turn'], minLevel: 2, notIn: ['horde'], icon: '🎯', name: 'Public Enemy',
      customStatus: { name: 'Public Enemy', rounds: [1, 1], color: 'R', subtype: 'Title',
        text: 'The player the table voted as winning can\'t be attacked and can\'t attack. They play with their hand revealed.', onEnd: 'The Public Enemy is just a regular enemy again.' },
      text: 'The table votes on who\'s winning right now. Until the end of the next round, that player can\'t be attacked, but they can\'t attack either, and they play with their hand revealed.' },
    { id: 'underdog_election', when: ['turn'], minLevel: 1, notIn: ['horde'], icon: '🗳️', name: 'Underdog Election',
      text: 'The table votes for who\'s losing. That player gains 10 life and draws a card. If the underdog goes on to win the game, everyone who voted for them gets to say "I made that happen" for the rest of the night.' },
    { id: 'binding_contract', when: ['turn'], minLevel: 2, notIn: ['horde'], icon: '📜', name: 'Binding Contract',
      customStatus: { name: 'Contract: {player} & {player2}', rounds: [3, 4], color: 'W', subtype: 'Pact',
        text: '{player} and {player2} made a deal in front of the table. Whoever breaks it loses 10 life and discards their hand. 🗳️ The table decides if it was broken.', onEnd: 'The contract between {player} and {player2} has expired.' },
      text: '{player} and {player2} have 60 seconds to make any deal out loud: no attacking each other, splitting a kill, trading a card, anything. The table witnesses it. Whoever breaks the contract loses 10 life and discards their hand. No deal in 60 seconds? Both lose 3 life.' },
    { id: 'nap', when: ['turn'], minLevel: 1, notIn: ['horde'], icon: '🤝', name: 'Non-Aggression Pact',
      customStatus: { name: 'Non-Aggression Pact', rounds: [2, 3], color: 'W', subtype: 'Pact',
        text: 'Pact members can\'t attack each other or target each other\'s permanents. Whenever a member loses life, every other member loses 1 life too.', onEnd: 'The pact dissolves. Fair game again.' },
      text: 'Anyone who wants to join the Non-Aggression Pact raises their hand now. Members can\'t attack each other or target each other\'s stuff. But they share the pain: whenever a member loses life, every other member loses 1 life too.' },
    { id: 'protection_racket', when: ['turn'], minLevel: 2, notIn: ['horde'], icon: '🕴️', name: 'Protection Racket',
      customStatus: { name: 'Protection Racket', rounds: [2, 3], color: 'B', subtype: 'Pact',
        text: 'Any player may sell protection to another. The buyer pays 5 life and the protector gains it. A protector can\'t attack their client and must block for them whenever they can.', onEnd: 'The racket shuts down. Everyone is on their own.' },
      text: 'Any player may sell protection to another player. If the buyer agrees, they pay 5 life and the protector gains 5. From then on the protector can\'t attack their client, and must block for them whenever they can.' },
    { id: 'loan_shark', when: ['turn'], minLevel: 2, notIn: ['horde'], icon: '🦈', name: 'The Loan Shark',
      customStatus: { name: 'The Loan Shark', color: 'B', subtype: 'Debt',
        text: 'Borrowers drew 2 cards. At the start of each round, every borrower who hasn\'t paid loses 3 life and their lender gains 3. Pay off a loan any time by discarding 2 cards. Clear this card when every loan is paid.' },
      text: 'The Loan Shark is open for business. Any player may take a loan: draw 2 cards now. The table votes on who the lender is. At the start of every round, each unpaid borrower loses 3 life and the lender gains 3. Pay it off any time by discarding 2 cards.' },
    { id: 'promise_ring', when: ['turn'], minLevel: 1, notIn: ['horde'], icon: '🤞', name: 'Promise Ring',
      customStatus: { name: 'Promise Ring', color: 'W', subtype: 'Oath',
        text: 'Everyone made a promise to the table. Break it and your commander costs {2} more for the rest of the game. 🗳️ The table decides if a promise was broken.' },
      text: 'Going around the table, every player makes one promise out loud ("I won\'t attack {player} next turn"). Anyone who breaks their promise has their commander cost {2} more for the rest of the game. The table decides if a promise was broken.' },
    { id: 'secret_ballot', when: ['turn'], minLevel: 2, notIn: ['horde'], icon: '🗳️', name: 'Secret Ballot', action: 'ballot',
      text: 'Secret vote! Everyone closes their eyes except {player}, who counts. On three, everyone points at one player. The player with the most votes takes 3 damage for each vote, and everyone who voted for them takes 1 damage. Ties: everyone tied takes it.' },
    { id: 'traitor', when: ['turn'], minLevel: 3, notIn: ['horde'], icon: '🕵️', name: 'Traitor Among Us', action: 'traitor',
      customStatus: { name: 'A Traitor Walks Among Us', rounds: [1, 1], color: 'B', subtype: 'Secret',
        text: 'One player is secretly the Traitor. If the Traitor deals the most damage to players this round, they reveal themselves and gain 15 life. When this ends, the table votes on who the Traitor is: if they\'re caught, they lose 15 life. If the table is wrong, whoever got the most votes loses 5 life.',
        onEnd: 'Time to vote: who was the Traitor? Caught: they lose 15 life. Wrong guess: whoever got the most votes loses 5.' },
      text: 'Everyone closes their eyes and puts a fist on the table. {player} keeps their eyes open and taps one person on the shoulder: that\'s the Traitor. ({player} can\'t be the Traitor and doesn\'t vote later.) If the Traitor deals the most damage this round, they gain 15 life. If the table catches them at the end of the round, they lose 15.' },
    { id: 'whisper_network', when: ['turn'], minLevel: 2, notIn: ['horde'], icon: '🤫', name: 'Whisper Network', action: 'whisper',
      text: 'Everyone secretly writes down (or types in their phone\'s notes) the name of one other player, then everyone reveals at once. Any two players who picked each other become allies for 2 rounds: they can\'t attack each other and each draws a card. Picked someone who didn\'t pick you back? Lose 2 life.' },
    { id: 'character_witness', when: ['turn'], minLevel: 1, notIn: ['horde'], icon: '⚖️', name: 'Character Witness',
      text: '{player2} accuses {player} of being the threat! {player} picks a Character Witness, who gets 30 seconds to defend them. Then the table votes. Believe the witness: {player} gains 3 life and {player2} loses 5 for the false accusation. Don\'t believe them: the witness loses 5 life for lying.' },
    { id: 'spy_game', when: ['turn'], minLevel: 1, notIn: ['horde'], icon: '🔎', name: 'Spy Game',
      text: 'Everyone looks at one random card from the hand of the player on their left. You may tell the table what you saw. But if you do, the player you spied on gets to choose you as the target of their next attack or spell.' },
    { id: 'puppet_master', when: ['turn'], minLevel: 3, notIn: ['horde'], icon: '🎭', name: 'Puppet Master',
      customStatus: { name: 'The Puppet Master', rounds: [1, 1], color: 'U', subtype: 'Title',
        text: 'The Puppet Master decides which player each player attacks. Players still choose which of their creatures attack. The Puppet Master can\'t attack at all.', onEnd: 'The strings are cut. Everyone picks their own fights again.' },
      text: 'The table votes for a Puppet Master. Until the end of the next round, the Puppet Master decides who everyone attacks (players still pick which creatures attack). But the Puppet Master can\'t attack at all.' },
    { id: 'throne_room', when: ['turn'], minLevel: 2, notIn: ['horde'], icon: '👑', name: 'Throne Room',
      customStatus: { name: 'Throne Room', rounds: [2, 3], color: 'W', subtype: 'Title',
        text: 'The player with the highest life total is the King (check again at the start of each round). The King draws an extra card on each of their turns. Creatures attacking the King get +1/+0.', onEnd: 'The throne is empty. Long live nobody.' },
      text: 'The player with the most life is crowned King. The King draws an extra card on each of their turns. But every creature attacking the King gets +1/+0. Heavy is the head.' },
    { id: 'royal_decree', when: ['turn'], minLevel: 2, notIn: ['horde'], icon: '📯', name: 'Royal Decree',
      text: '{player} makes up one new house rule, out loud. The table votes on it. If it passes, it lasts until the end of the next round. If it fails, {player} loses 5 life for wasting everyone\'s time.' },
    { id: 'abdication', when: ['turn'], minLevel: 1, notIn: ['horde'], icon: '🫅', name: 'Abdication',
      text: 'Any player may give away the Monarch, the Initiative, a Chaos Card, or a role or buff they have to another player. Each giver gains 5 life. Until the end of the round, creatures attacking a player who received something get +1/+0.' },
    { id: 'tribunal', when: ['turn'], minLevel: 2, notIn: ['horde'], icon: '🧑‍⚖️', name: 'Tribunal',
      text: '{player} puts one permanent on trial for being too strong. The table argues for 60 seconds, then votes. Guilty: it\'s exiled, and its controller draws 2 cards. Not guilty: {player} loses 3 life for wasting the court\'s time.' },
    { id: 'martyr', when: ['turn'], minLevel: 2, notIn: ['horde'], icon: '🕯️', name: "Martyr's Choice",
      text: 'Will anyone sacrifice themselves for the table? One player may volunteer to lose 10 life. If someone does, each of their opponents sacrifices a creature. If nobody volunteers within 15 seconds, every player loses 3 life.' },
    { id: 'sanctions', when: ['turn'], minLevel: 2, notIn: ['horde'], icon: '🚫', name: 'Sanctions',
      customStatus: { name: 'Sanctions', rounds: [1, 1], color: 'U', subtype: 'Curse',
        text: 'The sanctioned player can\'t cast spells with mana value 5 or more. Nobody else can target them or their permanents.', onEnd: 'Sanctions are lifted.' },
      text: 'The table votes one player under Sanctions. Until the end of the next round, they can\'t cast spells with mana value 5 or more, but nobody else can target them or their permanents either.' },
    { id: 'common_enemy', when: ['turn'], minLevel: 3, notIn: ['horde'], icon: '☠️', name: 'Common Enemy',
      customStatus: { name: 'The Common Enemy', rounds: [1, 1], color: 'R', subtype: 'Curse',
        text: 'Damage dealt to the Common Enemy is doubled. Whenever a creature attacks them, they gain 1 life.', onEnd: 'The Common Enemy is just another player again.' },
      text: 'The whole table must agree on a Common Enemy within 60 seconds (everyone except them must agree). If you do, damage dealt to them is doubled until the end of the next round, but they gain 1 life whenever a creature attacks them. Can\'t agree? Everyone loses 2 life.' },
    { id: 'mutiny', when: ['turn'], minLevel: 3, notIn: ['horde'], icon: '🏴‍☠️', name: 'Mutiny',
      text: 'Check: does the player with the most life have more than the two lowest-life players combined? If so, those two are Mutineers: for 2 rounds they can\'t attack each other and win together if they take down the leader. If the leader survives the 2 rounds, each Mutineer loses 5 life. If not, the leader just loses 3 life for looking suspicious.' },
    { id: 'peace_summit', when: ['turn'], minLevel: 2, notIn: ['horde'], icon: '🕊️', name: 'Peace Summit',
      customStatus: { name: 'Peace Summit', color: 'W', subtype: 'Treaty',
        text: 'Nobody can attack until every player agrees to one deal proposed out loud. At the start of each turn with no deal, every player loses 2 life. Clear this card when the deal is made.' },
      text: 'Peace Summit! Nobody can attack until every player agrees to a single deal proposed out loud. Anyone can propose. At the start of each turn without a deal, every player loses 2 life.' },
    { id: 'blame_game', when: ['turn'], minLevel: 1, notIn: ['horde'], icon: '👉', name: 'The Blame Game',
      text: 'On three, everyone points at the player who made the worst play of the game so far. Most fingers loses 5 life, but the next spell they cast costs {0}.' },

    // ---- Board shakers
    { id: 'nuclear_fallout', when: ['turn'], minLevel: 4, icon: '☢️', name: 'Nuclear Fallout',
      text: 'All creatures get -5/-5 until end of turn.' },
    { id: 'the_purge', when: ['turn'], minLevel: 3, icon: '🔪', name: 'The Purge',
      text: 'Each player sacrifices three permanents of their choice.' },
    { id: 'gay_frogs', when: ['turn'], minLevel: 1, icon: '🐸', name: 'Turning the Frogs Gay',
      customStatus: { name: 'Something in the Water', rounds: [1, 1], color: 'G', subtype: 'Effect',
        text: 'Every creature is a Frog in addition to its other types. 🏳️‍🌈', onEnd: 'The water is safe to drink again. Probably.' },
      text: 'Something got into the water. Until the end of the next round, every creature is a Frog in addition to its other types. 🏳️‍🌈 Then everyone gives the most colorful card in their hand (the one with the most colors) to the player whose board has the most colors. Ties: the table votes.' },

    // ---- Your cards, round 2 (flavor: the italic quote shown under the text)
    { id: 'nicotine', when: ['turn'], minLevel: 2, icon: '🚬', name: 'Nicotine Addiction', flavor: 'I can quit whenever I want.',
      customStatus: { rounds: [2, 3], color: 'B', subtype: 'Curse', onEnd: 'Everyone quits cold turkey. For now.' },
      text: 'During each player\'s upkeep, they must pay {1} or lose 2 life.' },
    { id: 'steroids', when: ['turn'], minLevel: 1, icon: '💉', name: 'Steroid Abuse', flavor: 'Completely natural, bro.',
      text: 'Each player may put five +1/+1 counters on a creature they control. At its controller\'s next upkeep, it loses those counters and gets five -1/-1 counters.' },
    { id: 'restraining_order', when: ['turn'], minLevel: 2, notIn: ['horde'], icon: '🚔', name: 'Restraining Order', flavor: 'You need to stay 500 feet away.',
      customStatus: { name: 'Restraining Order', color: 'W', subtype: 'Order',
        text: '{player} chose two creatures controlled by different players. Neither can attack the other creature\'s controller, and they can\'t block each other. Clear this card when either one leaves the battlefield.' },
      text: '{player} chooses two creatures controlled by different players. For the rest of the game, neither can attack the other one\'s controller, and they can\'t block each other.' },
    { id: 'catfished', when: ['turn'], minLevel: 2, icon: '🐟', name: 'Getting Catfished', flavor: 'You looked different in your pictures.',
      text: '{player} chooses a creature. It loses all abilities and becomes a 0/1 Fish. Put a die on it as a reminder. It stays a Fish until it leaves the battlefield.' },
    { id: 'marriage', when: ['turn'], minLevel: 1, icon: '💒', name: 'Marriage', flavor: 'Till death do us part.',
      text: 'Each player chooses two creatures they control, if they can, and marries them. Whenever one becomes tapped, tap the other. If one dies, sacrifice the other. Marriages last until death.' },
    { id: 'brain_rot', when: ['turn'], minLevel: 2, icon: '🫠', name: 'Brain Rot', flavor: 'What the sigma?',
      text: 'Each player mills ten cards.' },
    { id: 'diabetes', when: ['turn'], minLevel: 2, icon: '🍩', name: 'Type 2 Diabetes', flavor: 'Diet starts Monday.',
      text: 'Each player sacrifices all their Food tokens and loses 3 life for each one sacrificed.' },
    { id: 'discord_mod', when: ['turn'], minLevel: 2, notIn: ['horde'], icon: '🔇', name: 'The Discord Moderator', flavor: 'You\'ve been muted for disrespecting staff.',
      text: '{player} is the moderator and chooses another player. That player can\'t cast spells during their next turn.' },
    { id: 'amish', when: ['turn'], minLevel: 4, icon: '🛞', name: 'The Amish', flavor: 'We never needed them anyway.',
      text: 'Destroy all artifacts and Vehicles.' },
    { id: 'peanut_allergy', when: ['turn'], minLevel: 1, icon: '🥜', name: 'Peanut Allergy', flavor: 'Wait, was that cooked in peanut oil?',
      text: '{player} chooses a creature. It\'s allergic: any creature that deals damage to it (in combat, by fighting, anything) has deathtouch against it. Put a peanut, or a die, on it as a reminder. It stays allergic until it leaves the battlefield.' },

    // ---- Round 3: real-life pain, internet brain, big swings
    { id: 'student_loans', when: ['turn'], minLevel: 2, icon: '🎓', name: 'Student Loans', flavor: 'It\'s an investment in my future.',
      customStatus: { name: 'Student Loans', rounds: [3, 3], color: 'U', subtype: 'Debt', text: 'Everyone who took a loan loses 2 life at the beginning of each of their upkeeps.', onEnd: 'Loans forgiven. Somehow.' },
      text: 'Each player may take out a student loan: draw 3 cards now. For the next 3 rounds, everyone who took one loses 2 life at the beginning of each of their upkeeps.' },
    { id: 'monday_morning', when: ['turn'], minLevel: 3, icon: '☕', name: 'Monday Morning', flavor: 'Five more minutes.',
      text: 'Each player skips their next untap step. Whatever is tapped stays tapped.' },
    { id: 'gym_membership', when: ['turn'], minLevel: 1, icon: '🏋️', name: 'Gym Membership', flavor: 'I\'ll go tomorrow.',
      text: 'Each player pays {2} for their gym membership. Anyone who doesn\'t (or can\'t) puts a -1/-1 counter on each creature they control.' },
    { id: 'group_project', when: ['turn'], minLevel: 2, minPlayers: 3, icon: '📝', name: 'Group Project', flavor: 'I\'ll put your name on it.',
      customStatus: { name: 'Group Project: {player} & {player2}', rounds: [1, 1], color: 'W', subtype: 'Bond',
        text: '{player} and {player2} each chose a creature. Each gets +X/+X, where X is the other one\'s power. Whenever one is dealt damage, the other is dealt that much damage too.', onEnd: 'The project is turned in. Nobody reads it.' },
      text: '{player} and {player2} each choose a creature they control. Until the end of the next round, each gets +X/+X where X is the other creature\'s power. But whenever one is dealt damage, the other is dealt that much too.' },
    { id: 'daylight_saving', when: ['turn'], minLevel: 2, icon: '🕰️', name: 'Daylight Saving Time', flavor: 'Did the clocks change?',
      customStatus: { name: 'Daylight Saving Time', rounds: [1, 1], color: 'W', subtype: 'Effect', text: 'Each turn has two upkeep steps and no end step. "At the beginning of the end step" never happens.', onEnd: 'The clocks are back to normal.' },
      text: 'For one round, every turn has two upkeep steps and no end step. Upkeep triggers happen twice. End step triggers don\'t happen at all.' },
    { id: 'reply_all', when: ['turn'], minLevel: 2, minPlayers: 3, icon: '📧', name: 'Reply All', flavor: 'Please remove me from this thread.',
      customStatus: { name: 'Reply All', rounds: [1, 1], color: 'U', subtype: 'Effect', text: 'Whenever a player draws a card, every other player draws a card too. (Cards drawn this way don\'t trigger it again.)', onEnd: 'Someone finally unsubscribed.' },
      text: 'For one round, whenever a player draws a card, every other player draws a card too. Cards drawn this way don\'t set it off again.' },
    { id: 'ratiod', when: ['turn'], minLevel: 1, minPlayers: 3, icon: '📉', name: 'Ratio\'d', flavor: 'Ratio + L + fell off.',
      text: '{player} gets one sentence to roast the table. If the table agrees it was a good one, {player} draws 2 cards. If not, {player} gets ratio\'d and loses 3 life.' },
    { id: 'rickroll', when: ['turn'], minLevel: 1, icon: '🕺', name: 'Rickroll', flavor: 'Never gonna let you down.',
      text: '{player} reveals their hand to the table. Never gonna give it up: until {player}\'s next turn, nobody can make them discard or take cards from their hand.' },
    { id: 'main_character', when: ['turn'], minLevel: 2, icon: '🌟', name: 'Main Character Syndrome', flavor: 'It\'s literally my story.',
      customStatus: { name: '{player} Is the Main Character', rounds: [2, 2], color: 'R', subtype: 'Curse', text: '{player}\'s commander gets +3/+3 and must attack each combat if able.', onEnd: '{player} is a side character again.' },
      text: 'For 2 rounds, {player}\'s commander gets +3/+3 and must attack each combat if able. It\'s their story now.' },
    { id: 'npc', when: ['turn'], minLevel: 1, icon: '🤖', name: 'NPC Behavior', flavor: 'Hello, traveler.',
      customStatus: { name: '{player} Is an NPC', rounds: [1, 1], color: 'C', subtype: 'Curse', text: '{player} can only say "Yes", "No" and "Go". Any other word costs them 1 life.', onEnd: '{player} has been given free will again.' },
      text: 'For one round, {player} can only say "Yes", "No" and "Go". Every other word costs them 1 life. The table keeps count.' },
    { id: 'gaslighting', when: ['turn'], minLevel: 3, minPlayers: 3, icon: '🕯️', name: 'Gaslighting', flavor: 'That never happened.',
      text: '{player} chooses two other players and swaps their life totals. Either of them may object: if the table votes that it never happened, the swap is undone and {player} loses 5 life instead.' },
    { id: 'touch_grass', when: ['turn'], minLevel: 1, icon: '🌱', name: 'Touch Grass', flavor: 'Go outside.',
      text: 'Everyone stands up and stays up for 10 seconds. The last player to stand up sacrifices a land. The first player to stand up may put a basic land from their hand onto the battlefield.' },
    { id: 'market_crash', when: ['turn'], minLevel: 2, icon: '📉', name: 'Stock Market Crash', flavor: 'Buy the dip.',
      text: 'Each player sacrifices all their Treasure tokens and loses 1 life for each one sacrificed.' },
    { id: 'midlife_crisis', when: ['turn'], minLevel: 2, icon: '🏎️', name: 'Mid-Life Crisis', flavor: 'Bought a convertible.',
      text: 'The player whose commander was printed first (oldest card; the table checks) sacrifices a creature, then creates a 3/3 colorless Vehicle artifact token named Convertible with "Crew 1" and haste.' },
    { id: 'inflation', when: ['turn'], minLevel: 2, icon: '💸', name: 'Inflation', flavor: 'Everything\'s more expensive.',
      customStatus: { name: 'Inflation', rounds: [1, 1], color: 'C', subtype: 'Effect', text: 'Every spell costs {1} more. Every creature gets +1/+1.', onEnd: 'Prices go back down. Wages don\'t.' },
      text: 'For one round, every spell costs {1} more to cast, but every creature gets +1/+1.' },
    { id: 'identity_theft', when: ['turn'], minLevel: 3, notIn: ['horde'], icon: '🪪', name: 'Identity Theft', flavor: 'I\'m the real one.',
      text: '{player} creates a token that\'s a copy of {player2}\'s commander. If that token ever attacks {player2}, they recognize it: exile it after combat.' },
    { id: 'pyramid_scheme', when: ['turn'], minLevel: 2, minPlayers: 3, notIn: ['horde'], icon: '🔺', name: 'Pyramid Scheme', flavor: 'It\'s not a pyramid, it\'s a triangle.',
      text: '{player} starts a pyramid scheme and recruits another player, who pays {player} 3 life. That player recruits someone who hasn\'t joined yet, who pays them 3 life, and so on. The last player recruited gets nothing.' },
    { id: 'florida_man', when: ['turn'], minLevel: 2, icon: '🐊', name: 'Florida Man', flavor: 'Local man does something.',
      text: 'The creature with the highest power on the battlefield (ties: {player} picks) gains haste and trample until end of turn and attacks this turn if able. Roll a die to pick which opponent of its controller it attacks.' },
    { id: 'cancel_culture', when: ['turn'], minLevel: 2, minPlayers: 3, icon: '🚫', name: 'Cancel Culture', flavor: 'Comeback tour.',
      customStatus: { name: 'Canceled', rounds: [1, 1], color: 'W', subtype: 'Exile', text: 'One permanent was canceled and exiled. When this ends, it returns to the battlefield under its owner\'s control. If it\'s a creature, it gets a +1/+1 counter.', onEnd: 'The comeback tour starts: the canceled permanent returns to the battlefield. If it\'s a creature, it gets a +1/+1 counter.' },
      text: 'The table votes for one nonland permanent to cancel. Exile it. At the end of the next round it returns to the battlefield under its owner\'s control, and if it\'s a creature it gets a +1/+1 counter.' },
    { id: 'return_monke', when: ['turn'], minLevel: 3, icon: '🦍', name: 'Return to Monke', flavor: 'Reject humanity.',
      customStatus: { name: 'Return to Monke', rounds: [1, 1], color: 'G', subtype: 'Effect', text: 'Every creature is a 3/3 green Ape with no abilities.', onEnd: 'Everyone evolves back. Disappointing.' },
      text: 'Until the end of the next round, every creature is a 3/3 green Ape with no abilities.' },

    { id: 'bass_boosted', when: ['turn'], minLevel: 2, icon: '🔊', name: 'Bass Boosted', flavor: 'If you can still hear your thoughts, it ain\'t loud enough.',
      text: '{player} chooses a creature. It gains trample until end of turn. Whenever it attacks this turn, it deals 2 damage to every other creature on the battlefield.' },

    // ---- Even more chaos
    { id: 'musical_chairs', when: ['turn'], minLevel: 5, notIn: ['horde'], icon: '🪑', name: 'Musical Chairs',
      text: 'Everyone stands up and moves one seat to the left. You now ARE that player: their board, hand, library, graveyard, life total and commander. Good luck.' },
    { id: 'garage_sale', when: ['turn'], minLevel: 3, notIn: ['horde'], icon: '🏚️', name: 'Garage Sale',
      text: 'Each player who can puts an artifact or enchantment they control into the middle of the table. Shuffle them face down and deal them back out at random. You control what you get.' },
    { id: 'tax_collector', when: ['turn'], minLevel: 1, icon: '🧾', name: 'Tax Collector',
      text: 'Every player with more than 5 cards in hand discards down to 5.' },
    { id: 'monster_mash', when: ['turn'], minLevel: 1, icon: '🦖', name: 'Monster Mash',
      text: 'Every player creates a 3/3 green Beast creature token.' },
    { id: 'ev_zombies', when: ['turn'], minLevel: 2, status: 'zombie_apoc' },
    { id: 'earthquake', when: ['turn'], minLevel: 3, icon: '🫨', name: 'Earthquake',
      text: 'Every creature without flying takes 2 damage. Every player takes 2 damage.' },
    { id: 'treasure_rain', when: ['turn'], minLevel: 1, icon: '🪙', name: 'Treasure Rain',
      text: 'Every player creates a Treasure token.' },
    { id: 'copy_machine', when: ['turn'], minLevel: 3, icon: '🖨️', name: 'Copy Machine',
      text: 'Every player creates a token that\'s a copy of a creature they control.' },
    { id: 'polymorph_party', when: ['turn'], minLevel: 4, icon: '🐸', name: 'Polymorph Party',
      text: 'Each player exiles a creature they control (if they have one), then reveals cards from the top of their library until they reveal a creature card. They put it onto the battlefield and shuffle the rest back in.' },
    { id: 'ev_bullies', when: ['turn'], minLevel: 2, notIn: ['horde'], status: 'bullies_lose' },
    { id: 'underdog', when: ['turn'], minLevel: 1, notIn: ['horde'], icon: '🐶', name: 'Underdog Bonus',
      text: 'The player (or players) with the lowest life total draw 2 cards and gain 5 life.' },
    { id: 'leader_tax', when: ['turn'], minLevel: 2, notIn: ['horde'], icon: '🏆', name: 'Leader Tax',
      text: 'The player (or players) with the highest life total lose 5 life.' },
    { id: 'spotlight', when: ['turn'], minLevel: 2, icon: '🔦', name: 'Spotlight',
      text: 'On {player}\'s next turn, they get an additional combat phase after their first one.' },
    { id: 'ev_shapeshift', when: ['turn'], minLevel: 2, status: 'shapeshifter' },
    { id: 'ev_colorblind', when: ['turn'], minLevel: 2, status: 'colorblind' },
    { id: 'ev_bargain', when: ['turn'], minLevel: 1, status: 'bargain' },
    { id: 'ev_thorns', when: ['turn'], minLevel: 3, status: 'thorns' },
    { id: 'bargain_bin', when: ['turn'], minLevel: 1, icon: '🛒', name: 'Clearance Sale',
      text: 'Each player may discard any number of cards, then draws that many.' },
    { id: 'swap_meet', when: ['turn'], minLevel: 3, notIn: ['horde'], icon: '🔃', name: 'Swap Meet',
      text: 'Each player gives control of their lowest mana value nonland permanent to the player on their right.' },
    { id: 'duel', when: ['turn'], minLevel: 2, notIn: ['horde'], icon: '🤺', name: 'Duel!',
      text: '{player} and {player2} each reveal the top card of their library. Higher mana value wins: the winner draws 2 cards, the loser loses 3 life. Revealed cards go to the bottom.' },
    { id: 'pass_it_on', when: ['turn'], minLevel: 2, notIn: ['horde'], icon: '👉', name: 'Pass It On',
      text: 'Everyone chooses a card from their hand and gives it to the player on their right.' },
    { id: 'ev_fog', when: ['turn'], minLevel: 2, status: 'fog_of_war' },
    { id: 'free_mana', when: ['turn'], minLevel: 1, icon: '💎', name: 'Ritual of Plenty',
      text: 'Everyone adds {C}{C}{C} right now. It empties normally, so use it or lose it.' },
    { id: 'ev_peace', when: ['turn'], minLevel: 2, notIn: ['horde'], status: 'peace_treaty' },
    { id: 'avalanche', when: ['turn'], minLevel: 4, icon: '🏔️', name: 'Avalanche',
      text: 'Each player sacrifices the creature with the greatest power among creatures they control. They choose between ties.' },
    { id: 'chain_lightning', when: ['turn'], minLevel: 3, notIn: ['horde'], icon: '⚡', name: 'Chain Lightning',
      text: '{player} takes 3 damage, then the player on their left takes 3, and so on, all the way around the table back to {player}.' },
    { id: 'ev_hydra', when: ['turn'], minLevel: 3, status: 'hydra_heads' },
    { id: 'stack_overflow', when: ['turn'], minLevel: 5, icon: '📚', name: 'Stack Overflow',
      text: 'Everyone reveals the top card of their library. If it\'s a nonland card, they may cast it without paying its mana cost. Otherwise, put it into their hand.' },
    { id: 'blood_moon_rising', when: ['turn'], minLevel: 4, icon: '🌕', name: 'Mountain Day',
      customStatus: { rounds: [1, 1], text: 'Nonbasic lands are Mountains.' },
      text: 'Until the end of the next round, nonbasic lands are Mountains.' },
    { id: 'confession', when: ['turn'], minLevel: 1, icon: '🙊', name: 'Confession Time',
      text: '{player} must reveal one card from their hand to the table and tell everyone their plan for it.' },
    { id: 'ev_timesup', when: ['start', 'turn'], minLevel: 2, status: 'times_up' },
    { id: 'red_button', when: ['turn'], minLevel: 4, icon: '🔴', name: 'The Big Red Button',
      text: '{player} chooses: either every player sacrifices a creature, or every player discards a card. Choose quickly. Everyone is watching.' },
    { id: 'rewind', when: ['turn'], minLevel: 4, icon: '⏪', name: 'Rewind',
      text: 'Each player returns the last nonland permanent they played to their hand, if it\'s still on the battlefield.' },
    // Mid-game only
    { id: 'mana_surge',   when: ['turn'], minLevel: 1, icon: '⚡', name: 'Mana Surge',
      text: 'Everyone untaps all lands they control.' },
    { id: 'generosity',   when: ['turn'], minLevel: 1, icon: '💚', name: 'Generosity', action: 'life_all', amount: 5,
      text: 'Every player gains 5 life. (Applied.)' },
    { id: 'everyone_draws', when: ['turn'], minLevel: 1, icon: '📚', name: 'Study Hall',
      text: 'Every player draws a card.' },
    { id: 'gift_one',     when: ['turn'], minLevel: 1, icon: '🃏', name: 'Chaos Gift', action: 'gift_one',
      text: '{player} receives a Chaos Card.' },
    { id: 'tax_day',      when: ['turn'], minLevel: 2, icon: '💸', name: 'Tax Day', action: 'life_all', amount: -3,
      text: 'Every player loses 3 life. (Applied.)' },
    { id: 'mill_storm',   when: ['turn'], minLevel: 2, icon: '🌪️', name: 'Mill Storm',
      text: 'Every player mills {d4} cards.' },
    { id: 'grave_party',  when: ['turn'], minLevel: 2, icon: '🪦', name: 'Grave Party',
      text: 'Every player returns a creature card from their graveyard to their hand.' },
    { id: 'land_rps', when: ['turn'], minLevel: 2, icon: '✊', name: 'Rock Paper Lands',
      text: 'Everyone picks up their lands and secretly chooses one. On three, everyone reveals at once. Matching lands do nothing. A land beaten by any other revealed land is exiled. Then everyone puts the rest of their lands back exactly as they were.\nWho wins: {W} beats {U}{B} · {U} beats {B}{R} · {B} beats {R}{G} · {R} beats {G}{W} · {G} beats {W}{U}\nA nonbasic land counts as one color of mana it can make (your choice). Colorless lands lose to everything.' },
    { id: 'grave_raid',   when: ['turn'], minLevel: 3, icon: '⚰️', name: 'Grave Raid',
      text: 'Everyone returns one permanent card from any graveyard to the battlefield under their control.' },
    { id: 'reshuffle',    when: ['turn'], minLevel: 3, icon: '🔄', name: 'Reshuffle',
      text: 'Every player shuffles their hand into their library, then draws that many cards.' },
    { id: 'gift_all',     when: ['turn'], minLevel: 3, icon: '🎁', name: 'Chaos Rain', action: 'gift_all',
      text: 'Every player receives a Chaos Card.' },
    { id: 'life_swap', notIn: ['horde'],    when: ['turn'], minLevel: 4, icon: '🔀', name: 'Soul Swap', action: 'life_swap',
      text: '{player} and {player2} swap life totals. (Applied.)' },
    { id: 'rotation', notIn: ['horde'],     when: ['turn'], minLevel: 4, icon: '↪️', name: 'Rotation',
      text: 'Each player gives control of a creature they control (their choice) to the player on their left.' },
    { id: 'wipe_roulette', when: ['turn'], minLevel: 4, icon: '☠️', name: 'Board Wipe Roulette', action: 'wipe_roulette',
      text: 'The app rolled a d6: {d6}.' },
    { id: 'hand_pass', notIn: ['horde'],    when: ['turn'], minLevel: 5, icon: '🫴', name: 'Pass the Hand',
      text: 'Every player passes their entire hand to the player on their left.' },
    { id: 'extra_turn',   when: ['turn'], minLevel: 5, icon: '⏩', name: 'Double Time',
      text: '{player} takes an extra turn after this one.' },
  ];

  /* ------------------------------------------------------------ EFFECT_LOOK
     How each effect looks as a ChaosMagic card on the Board State:
     [frame color W/U/B/R/G/M(multi)/C, Scryfall art tag for its picture, ChaosMagic subtype] */
  const EFFECT_LOOK = {
    smother_tide: ['U', 'ocean', 'Effect'], ten_billion: ['W', 'gem', 'Blessing'], tripler: ['R', 'explosion', 'Effect'],
    unbreakable: ['W', 'shield', 'Effect'], painful_draws: ['B', 'blood', 'Curse'], dice_upkeep: ['R', 'dice', 'Gamble'],
    two_card_hand: ['U', 'hand', 'Restriction'], overgrowth: ['G', 'forest', 'Effect'], withering: ['B', 'decay', 'Curse'],
    hush: ['W', 'monk', 'Restriction'], echo_chamber: ['U', 'echo', 'Effect'], reverse_order: ['U', 'time', 'Effect'],
    mana_burn: ['R', 'fire', 'Rule'], all_haste: ['R', 'lightning', 'Effect'], legends_free: ['M', 'twins', 'Rule'],
    open_book: ['U', 'book', 'Effect'], shared_joy: ['W', 'celebration', 'Blessing'], bloodlust: ['R', 'battle', 'Frenzy'],
    copycat: ['U', 'mirror', 'Effect'], lead_times: ['U', 'clock', 'Effect'], cursed_idol: ['B', 'statue', 'Curse'],
    shared_yards: ['B', 'graveyard', 'Rule'], truce: ['W', 'dove', 'Pact'], tax_holiday: ['G', 'beach', 'Blessing'],
    mana_flood: ['U', 'waterfall', 'Effect'], mana_drought: ['R', 'desert', 'Curse'], group_hug: ['W', 'angel', 'Blessing'],
    silence: ['W', 'monk', 'Restriction'], topsy_turvy: ['M', 'chaos', 'Effect'], all_commanders: ['M', 'crown', 'Rule'],
    clockwise: ['C', 'clockwork', 'Restriction'], gravity_well: ['C', 'rock', 'Restriction'], big_brain: ['U', 'eye', 'Effect'],
    second_breakfast: ['G', 'food', 'Blessing'], shapeshifter: ['G', 'shapeshifter', 'Effect'], colorblind: ['M', 'rainbow', 'Effect'],
    bargain: ['C', 'market', 'Blessing'], thorns: ['G', 'thorns', 'Curse'], zombie_apoc: ['B', 'zombie', 'Outbreak'],
    peace_treaty: ['W', 'scroll', 'Pact'], bullies_lose: ['W', 'child', 'Rule'], fog_of_war: ['U', 'fog', 'Effect'],
    hydra_heads: ['G', 'hydra', 'Effect'], jefferys_island: ['U', 'island', 'Effect'], swampland: ['B', 'swamp', 'Rule'],
    alpha_wolf: ['G', 'wolf', 'Title'], times_up: ['R', 'clock', 'Restriction'],
  };
  // Art themes for event alerts, by event id (anything missing falls back to a status look or a generic theme)
  /* Events that need a crowd: votes, pacts, alliances and "who's the threat" break down one-on-one
     (two players could just agree never to attack each other). They only roll with 3+ players still in,
     and their Board State effects end when the game gets down to two. */
  const CROWD_ONLY = ['alpha_vote', 'team_shuffle', 'table_vote', 'threat_assessment', 'scapegoat', 'public_enemy', 'underdog_election',
    'binding_contract', 'nap', 'protection_racket', 'loan_shark', 'promise_ring', 'secret_ballot', 'traitor', 'whisper_network',
    'character_witness', 'puppet_master', 'royal_decree', 'tribunal', 'sanctions', 'common_enemy', 'mutiny', 'peace_summit', 'blame_game'];
  EVENTS.forEach((e) => { if (CROWD_ONLY.includes(e.id)) e.minPlayers = 3; });

  const EVENT_ART = {
    bass_boosted: '!Thunderous Wrath', student_loans: '!Pop Quiz', monday_morning: '!Sleep', gym_membership: '!Training Grounds', group_project: '!Tandem Lookout', daylight_saving: '!The Celestus',
    reply_all: '!Howling Mine', ratiod: '!Insult // Injury', rickroll: '!Never // Return', main_character: '!Champion of the Parish', npc: '!Mindless Automaton',
    gaslighting: "!Illusionist's Gambit", touch_grass: '!Rampant Growth', market_crash: '!Crash', midlife_crisis: "!Smuggler's Copter", inflation: '!Sphere of Resistance',
    identity_theft: '!Phantasmal Image', pyramid_scheme: '!Pyramid of the Pantheon', florida_man: '!Goblin Guide', cancel_culture: '!Oblivion Ring', return_monke: '!Pongify',
    nicotine: '!Smokestack', steroids: '!Become Immense', restraining_order: '!Arrest', catfished: '!Callous Deceiver', marriage: '!Wedding Announcement',
    brain_rot: '!Mind Rot', diabetes: '!Gluttonous Troll', discord_mod: '!Silence', amish: '!Shatterstorm', peanut_allergy: '!Deadly Allure',
    // A leading "!" means "the art of this exact card" (fetched from Scryfall and credited to its artist)
    threat_assessment: "!Council's Judgment", scapegoat: '!Goatnapper', public_enemy: '!Wanted Scoundrels', underdog_election: "!Brago's Representative",
    binding_contract: '!Demonic Pact', nap: '!Pact of Negation', protection_racket: '!Propaganda', loan_shark: '!Debt to the Deathless',
    promise_ring: '!Vow of Duty', secret_ballot: '!Expropriate', traitor: '!Act of Treason', whisper_network: '!Secret Rendezvous',
    character_witness: '!Benevolent Bodyguard', spy_game: '!Spy Network', puppet_master: '!Puppeteer Clique', throne_room: '!Queen Marchesa',
    royal_decree: '!Decree of Justice', abdication: '!Crown of Doom', tribunal: '!Supreme Verdict', martyr: "!Martyr's Bond",
    sanctions: '!Embargo', common_enemy: '!Kardur, Doomscourge', mutiny: '!Mutiny', peace_summit: '!Peace Talks', blame_game: '!Torment of Hailfire',
    nuclear_fallout: '!Toxic Deluge', the_purge: '!Pox', gay_frogs: '!Turn to Frog',
    land_tapped: 'mountain', start_tithe: 'treasure', cascade7: 'portal', pick_number: 'dice', name_showdown: 'library',
    devil_fruit: 'fruit', god_king: 'god', tap_it: 'lightning', wedding_ring: 'wedding', search_history: 'vampire', phone_friend: 'messenger', surprise_counter: 'counterspell', table_vote: 'crowd', alpha_vote: 'wolf', mana_surge: 'lightning', generosity: 'angel', everyone_draws: 'library', gift_one: 'gift',
    tax_day: 'coin', mill_storm: 'storm', grave_party: 'graveyard', grave_raid: 'zombie', reshuffle: 'portal', gift_all: 'gift',
    life_swap: 'soul', rotation: 'whirlwind', wipe_roulette: 'skull', hand_pass: 'hand', extra_turn: 'time', land_rps: 'landscape',
    planeswalk: 'portal', idol_intro: 'statue', idol_boom: 'explosion', idol_hop: 'fire', team_shuffle: 'knight',
    brain_damage: 'brain', candy_baby: 'thief', small_loan: 'treasure', adoption: 'child', bounty: 'assassin',
    mirror_match: 'mirror', gift_exchange: 'gift', kingmaker: 'king', lottery: 'coin', chaos_draft: 'library',
    floor_lava: 'lava', stretch: 'monk', hype_man: 'crowd', musical_chairs: 'throne', earthquake: 'earthquake',
    treasure_rain: 'treasure', monster_mash: 'beast', duel: 'duel', chain_lightning: 'lightning', avalanche: 'avalanche',
    start_engines: 'vehicle', black_lotus: 'lotus', stack_overflow: 'library', red_button: 'explosion', rewind: 'time',
    horde_frenzy: 'goblin', horde_reinforce: 'knight', horde_fuse: 'goblin', horde_trip: 'goblin', horde_boss: 'goblin',
    swamp_flood: 'swamp', bog_toll: 'swamp', ogre_tantrum: 'ogre', swamp_status: 'swamp', necro_rave: 'zombie',
    yard_swap: 'graveyard', mill_party: 'graveyard', last_dance: 'ghost', cmdr_swap_start: 'crown', cmdr_rotate: 'crown',
  };
  /* ---------------------------------------------------------------- PLANES
     Planar Chaos mode: one plane is in effect at a time. All original. */
  const PLANES = [
    { name: 'The Molten Spire', color: 'R', art: 'volcano',      text: 'All creatures get +1/+0 and have haste.' },
    { name: 'The Drowned Library', color: 'U', art: 'library',   text: 'Whenever a player casts an instant or sorcery spell, they scry 2.' },
    { name: 'Overgrown Cathedral', color: 'G', art: 'cathedral',   text: 'Each player may play an additional land on each of their turns.' },
    { name: 'The Bone Market', color: 'B', art: 'skeleton',       text: 'Whenever a creature dies, its controller creates a Treasure token.' },
    { name: 'Skyreach Archipelago', color: 'U', art: 'island',  text: 'Creatures without flying can\'t attack.' },
    { name: 'The Mirror Realm', color: 'U', art: 'mirror',      text: 'Whenever a player casts their first spell each turn, they copy it. They may choose new targets for the copy.' },
    { name: 'The Quiet Glade', color: 'W', art: 'forest',       text: 'At the beginning of each player\'s upkeep, that player gains 3 life.' },
    { name: 'Clockwork Foundry', color: 'C', art: 'clockwork',     text: 'Artifact spells cost {1} less to cast. Artifact creatures get +1/+1.' },
    { name: 'Stormcrown Peaks', color: 'R', art: 'mountain',      text: 'Whenever a player casts a spell with mana value 5 or greater, they draw a card.' },
    { name: 'The Hungry Dark', color: 'B', art: 'darkness',       text: 'At the beginning of each end step, the active player loses 1 life for each card in their hand beyond two.' },
    { name: 'Feywild Crossing', color: 'G', art: 'faerie',      text: 'Creature tokens get +1/+1. Whenever a token is created, its controller gains 1 life.' },
    { name: 'The Gladiator Pit', color: 'R', art: 'arena',     text: 'Whenever a creature deals combat damage to a player, its controller draws a card.' },
    { name: 'Ashen Wastes', color: 'C', art: 'desert',          text: 'Spells cost {1} more to cast. Lands tap for one additional mana of any type they could produce.' },
    { name: 'The Chaos Nexus', color: 'M', art: 'portal',       text: 'Whenever a player rolls a die or flips a coin, they may reroll or reflip once and keep the second result.' },
    { name: 'The Endless Bazaar', color: 'M', art: 'market',    text: 'At the beginning of each player\'s upkeep, that player may discard a card. If they do, they draw two cards.' },
    { name: 'Gravewind Moors', color: 'B', art: 'graveyard',       text: 'Whenever a nontoken creature dies, its owner may pay {2}. If they do, return it to their hand.' },
  ];

  /* ------------------------------------------------------------ FIXED CARDS */
  const FIXED_CARDS = {
    cursed_idol: {
      type: 'Artifact', subtype: '', color: 'C', cmc: 3, cost: ['3'], rarity: 'mythic', name: 'The Cursed Idol',
      text: 'Indestructible. The Cursed Idol can\'t be sacrificed or exiled.\nAt the beginning of your upkeep, you lose 1 life.\nWhenever a creature you control deals combat damage to a player, you may give that player control of The Cursed Idol.\nWhen the curse detonates, the player who controls The Cursed Idol loses 5 life. Then exile The Cursed Idol.',
      flavor: 'Nobody wants it. Everybody gets it.',
    },
  };

  const ACCENTS = ['pirate', 'cowboy', 'British royal', 'robot', 'sports announcer', 'movie trailer narrator', 'medieval knight', 'surfer dude', 'nature documentary host', 'super villain'];

  /* ------------------------------------------------------- CHAOS CARD GENERATOR
     Every generated card uses real, playable rules text so it works at the table. */
  const COLORS = {
    W: 'White', U: 'Blue', B: 'Black', R: 'Red', G: 'Green', C: 'Colorless',
  };
  const KEYWORDS = ['flying', 'trample', 'haste', 'first strike', 'deathtouch', 'lifelink', 'vigilance', 'menace', 'reach'];
  const ADJ = ['Unstable', 'Howling', 'Fractured', 'Wild', 'Reckless', 'Volatile', 'Twisted', 'Prismatic', 'Feral',
               'Gleeful', 'Shrieking', 'Chaotic', 'Mad', 'Spiraling', 'Erratic', 'Giggling', 'Backwards', 'Sparking'];
  const NOUNS = {
    Instant:     ['Bolt', 'Gambit', 'Twist', 'Snap', 'Flare', 'Surge', 'Hex', 'Blink'],
    Sorcery:     ['Ritual', 'Upheaval', 'Rite', 'Uproar', 'Tempest', 'Experiment', 'Detonation'],
    Enchantment: ['Pact', 'Omen', 'Covenant', 'Anomaly', 'Curse', 'Rift'],
    Artifact:    ['Prism', 'Engine', 'Die', 'Contraption', 'Idol', 'Doohickey'],
  };
  const CREATURE_TYPES = ['Imp', 'Elemental', 'Goblin', 'Wurm', 'Djinn', 'Gremlin', 'Hydra', 'Trickster', 'Horror', 'Spirit', 'Ooze'];
  const SUFFIX = ['of Mayhem', 'of the Rift', 'of Bad Ideas', 'of Entropy', 'of the Coinflip', 'of Pure Static'];
  const FLAVOR = [
    'Nobody planned this. That was the plan.',
    '"Did it work?" "Define work."',
    'The dice remember every insult.',
    'Order is just chaos that hasn\'t been introduced yet.',
    'Somewhere, a rules judge sighs.',
    'It tastes like static and bad decisions.',
    'Results may vary. Wildly.',
    'Shuffle up and pray.',
  ];
  const GLYPHS = { Instant: '⚡', Sorcery: '🌀', Creature: '👾', Enchantment: '🔮', Artifact: '⚙️' };

  const SPELLS = [
    { type: 'Instant', colors: ['R'], make: (s) => ({ cmc: rand(1, 2), text: `This spell deals ${rand(2, 3) + s - 1} damage to any target.` }) },
    { type: 'Instant', colors: ['R'], make: () => ({ cmc: 2, text: 'Roll a d6. This spell deals damage equal to the result to any target. If you rolled a 1, it deals that damage to you instead.' }) },
    { type: 'Instant', colors: ['U'], make: (s) => ({ cmc: rand(2, 3), text: `Counter target spell unless its controller pays {${s + 1}}.` }) },
    { type: 'Instant', colors: ['G', 'W'], make: (s) => ({ cmc: rand(1, 2), text: `Target creature gets +${s + 1}/+${s + 1} and gains ${pick(KEYWORDS)} until end of turn.` }) },
    { type: 'Instant', colors: ['U'], make: () => ({ cmc: 2, text: 'Return target nonland permanent to its owner\'s hand. Its owner draws a card.' }) },
    { type: 'Instant', colors: ['B'], make: () => ({ cmc: 2, text: 'Flip a coin. If you win the flip, destroy target creature. If you lose the flip, sacrifice a creature.' }) },
    { type: 'Instant', colors: ['W'], make: (s) => ({ cmc: rand(1, 2), text: `Prevent all combat damage that would be dealt this turn. Each player gains ${s} life.` }) },
    { type: 'Sorcery', colors: ['U'], make: (s) => ({ cmc: rand(2, 4), text: `Each player draws ${Math.min(s, 3)} card${s > 1 ? 's' : ''}. You draw an additional card.` }) },
    { type: 'Sorcery', colors: ['R'], make: (s) => ({ cmc: rand(2, 4), text: `Create ${s + 1} 1/1 red Imp creature tokens with haste. Sacrifice them at the beginning of the next end step.` }) },
    { type: 'Sorcery', colors: ['B'], make: (s) => ({ cmc: rand(3, 5), text: s >= 4
        ? 'Return up to two target creature cards from any graveyards to the battlefield under your control.'
        : 'Return target creature card from any graveyard to the battlefield under your control.' }) },
    { type: 'Sorcery', colors: ['G'], make: (s) => ({ cmc: rand(2, 3), text: `Search your library for up to ${Math.min(s, 3)} basic land card${s > 1 ? 's' : ''}, put ${s > 1 ? 'them' : 'it'} onto the battlefield tapped, then shuffle.` }) },
    { type: 'Sorcery', colors: ['B'], make: (s) => ({ cmc: rand(2, 4), text: `Each opponent loses ${s + 1} life. You gain life equal to the life lost this way.` }) },
    { type: 'Sorcery', colors: ['W', 'G'], make: () => ({ cmc: 2, text: 'Destroy target artifact or enchantment. Its controller creates a Treasure token.' }) },
    { type: 'Sorcery', colors: ['W'], make: (s) => ({ cmc: rand(2, 3), text: `You gain ${s * 3} life. Each opponent gains ${s} life.` }) },
    { type: 'Sorcery', colors: ['R'], make: (s) => ({ cmc: 4, text: `Each player discards their hand, then draws ${s + 2} cards.` }) },
    { type: 'Sorcery', colors: ['R'], minLevel: 4, make: () => ({ cmc: 5, text: 'Each player rolls a d20. The player with the highest roll takes an extra turn after this one. Reroll ties.' }) },
    { type: 'Enchantment', colors: ['U'], name: 'Lead Times', make: () => ({ cmc: 2, text: 'Once each turn, you may exile a card from your hand face up.\nAt the beginning of your upkeep, put a time counter on each card exiled with Lead Times.\nYou may cast cards exiled with Lead Times. They cost {1} less to cast for each time counter on them.' }) },
    { type: 'Enchantment', colors: ['B'], make: () => ({ cmc: 2, text: 'At the beginning of your upkeep, flip a coin. If you win the flip, draw a card. If you lose, you lose 2 life.' }) },
    { type: 'Enchantment', colors: ['W'], make: (s) => (s >= 4
        ? { cmc: 4, text: 'Creatures you control get +2/+2.' }
        : { cmc: rand(2, 3), text: 'Creatures you control get +1/+1.' }) },
    { type: 'Enchantment', colors: ['R'], make: () => ({ cmc: 3, text: 'Whenever a player casts their second spell each turn, this enchantment deals 2 damage to that player.' }) },
    { type: 'Enchantment', colors: ['G'], make: () => ({ cmc: 3, text: 'At the beginning of each player\'s upkeep, that player may put a land card from their hand onto the battlefield.' }) },
    { type: 'Enchantment', colors: ['U'], make: () => ({ cmc: 2, text: 'At the beginning of your upkeep, look at the top card of target player\'s library. You may put that card into their graveyard.' }) },
    { type: 'Artifact', colors: ['C'], make: () => ({ cmc: 2, text: '{T}: Add one mana of any color.' }) },
    { type: 'Artifact', colors: ['C'], make: () => ({ cmc: rand(1, 2), text: '{2}, {T}: Roll a d6. If you roll a 5 or 6, draw a card.' }) },
    { type: 'Artifact', colors: ['C'], make: (s) => ({ cmc: 1, text: `{1}, {T}, Sacrifice this artifact: It deals ${s + 1} damage to any target.` }) },
    { type: 'Artifact', colors: ['C'], make: () => ({ cmc: 3, text: 'At the beginning of your end step, if you control no creatures, create a 2/2 colorless Construct artifact creature token.' }) },
  ];

  const CREATURE_ABILITIES = [
    () => 'When this creature enters, each player rolls a d6. The player with the highest roll draws two cards. Reroll ties.',
    (s) => `When this creature enters, it deals ${s} damage to each opponent.`,
    () => 'When this creature enters, flip a coin. If you lose the flip, sacrifice it.',
    () => 'At the beginning of your upkeep, put a +1/+1 counter on this creature for each opponent with more life than you.',
    (s) => `Whenever this creature attacks, roll a d6. If you roll 4 or higher, it gets +${s + 1}/+0 until end of turn.`,
    () => 'When this creature dies, each player draws a card.',
    () => 'This creature can\'t be blocked by creatures with an even mana value.',
    (s) => `When this creature enters, you gain ${s * 2} life.`,
  ];

  function costOf(cmc, color) {
    if (color === 'C') return [String(cmc)];
    const pips = Math.min(cmc, cmc >= 4 ? 2 : 1);
    const generic = cmc - pips;
    const out = generic > 0 ? [String(generic)] : [];
    for (let i = 0; i < pips; i++) out.push(color);
    return out;
  }

  function rarityFor(level) {
    const r = Math.random() + level * 0.06;
    if (r > 1.05) return 'mythic';
    if (r > 0.8) return 'rare';
    if (r > 0.45) return 'uncommon';
    return 'common';
  }

  function generateCard(level) {
    const s = level;
    let card;
    if (Math.random() < 0.3) {
      const cmc = rand(1, 6);
      const color = pick(['W', 'U', 'B', 'R', 'G']);
      const sub = pick(CREATURE_TYPES);
      const power = Math.max(1, cmc + rand(-1, 1) + (s >= 4 ? 1 : 0));
      const tough = Math.max(1, cmc + rand(-1, 1));
      const kws = shuffle(KEYWORDS).slice(0, rand(0, s >= 3 ? 2 : 1));
      const kwLine = kws.length ? kws.join(', ').replace(/^./, (c) => c.toUpperCase()) : '';
      const ability = pick(CREATURE_ABILITIES)(s);
      card = {
        type: 'Creature', subtype: sub, color, cmc,
        name: `${pick(ADJ)} ${sub}`,
        text: [kwLine, ability].filter(Boolean).join('\n'),
        pt: `${power}/${tough}`,
      };
    } else {
      const pool = SPELLS.filter((t) => !t.minLevel || t.minLevel <= level);
      const t = pick(pool);
      const made = t.make(s);
      const color = pick(t.colors);
      const name = t.name ? t.name : Math.random() < 0.3
        ? `${pick(NOUNS[t.type])} ${pick(SUFFIX)}`
        : `${pick(ADJ)} ${pick(NOUNS[t.type])}`;
      card = { type: t.type, color, cmc: made.cmc, name, text: made.text };
    }
    card.cost = costOf(card.cmc, card.color);
    card.rarity = rarityFor(level);
    card.flavor = Math.random() < 0.6 ? pick(FLAVOR) : '';
    card.glyph = GLYPHS[card.type];
    return card;
  }

  const ROUND_SECS = 300; // Autopilot: how long one round of turns usually takes at the table
  /* ------------------------------------------------------- KEYWORD GLOSSARY
     Plain-English reminders. Any card or effect whose text uses one of these gets it explained. */
  const GLOSSARY = {
    'flying': 'Can only be blocked by creatures with flying or reach.',
    'reach': 'Can block creatures with flying.',
    'trample': 'Combat damage beyond what\'s needed to kill its blockers goes through to the player.',
    'first strike': 'Deals combat damage before creatures without first strike.',
    'double strike': 'Deals combat damage twice: once in the first-strike step and again in the normal step.',
    'deathtouch': 'Any amount of damage it deals to a creature is enough to destroy it.',
    'lifelink': 'Damage it deals also gains its controller that much life.',
    'vigilance': 'Attacking doesn\'t cause it to tap.',
    'haste': 'Can attack and use {T} abilities the turn it comes under your control.',
    'menace': 'Can\'t be blocked except by two or more creatures.',
    'hexproof': 'Can\'t be the target of spells or abilities your opponents control.',
    'shroud': 'Can\'t be the target of any spells or abilities, even yours.',
    'indestructible': 'Damage and "destroy" effects don\'t destroy it. It can still be exiled, sacrificed or shrunk to 0 toughness.',
    'defender': 'Can\'t attack.',
    'flash': 'You may cast it any time you could cast an instant.',
    'ward': 'Whenever it becomes the target of a spell or ability an opponent controls, counter that unless they pay the ward cost.',
    'protection': 'Protection from X: can\'t be blocked, targeted, dealt damage, enchanted or equipped by anything that is X.',
    'prowess': 'Whenever you cast a noncreature spell, this creature gets +1/+1 until end of turn.',
    'cascade': 'When you cast this, exile cards from the top of your library until you hit a nonland card with lower mana value. You may cast it free. Put the rest on the bottom in a random order.',
    'convoke': 'Each creature you tap while casting this pays for {1} or one mana of that creature\'s color.',
    'delve': 'Each card you exile from your graveyard while casting this pays for {1}.',
    'flashback': 'You may cast this from your graveyard for its flashback cost. Then exile it.',
    'kicker': 'You may pay an extra cost as you cast this for a bonus effect.',
    'cycling': 'Pay the cycling cost and discard this card to draw a card.',
    'equip': 'Pay the equip cost to attach this to a creature you control. Only as a sorcery.',
    'enchant': 'This Aura can only be attached to the kind of thing it says.',
    'storm': 'When you cast this, copy it for each other spell cast before it this turn.',
    'affinity': 'Costs {1} less for each of the named thing you control.',
    'annihilator': 'Whenever this attacks, the defending player sacrifices that many permanents.',
    'infect': 'Deals damage to creatures as -1/-1 counters and to players as poison counters.',
    'toxic': 'Toxic N: when this deals combat damage to a player, they also get N poison counters.',
    'poison': 'A player with 10 or more poison counters loses the game.',
    'wither': 'Deals damage to creatures in the form of -1/-1 counters.',
    'persist': 'When it dies, if it had no -1/-1 counters, return it with a -1/-1 counter.',
    'undying': 'When it dies, if it had no +1/+1 counters, return it with a +1/+1 counter.',
    'exalted': 'Whenever a creature you control attacks alone, it gets +1/+1 for each exalted instance you have.',
    'landfall': 'Triggers whenever a land enters the battlefield under your control.',
    'scry': 'Look at that many cards on top of your library. Put any on the bottom and the rest back in any order.',
    'surveil': 'Look at that many cards on top of your library. Put any into your graveyard and the rest back in any order.',
    'mill': 'Put that many cards from the top of a library into the graveyard.',
    'fight': 'Each creature deals damage equal to its power to the other.',
    'explore': 'Reveal the top card. A land goes to your hand; otherwise put a +1/+1 counter on the creature and you may put the card in your graveyard.',
    'investigate': 'Create a Clue token: an artifact with "{2}, sacrifice this: draw a card."',
    'treasure': 'A Treasure token is an artifact with "{T}, sacrifice this: add one mana of any color."',
    'food': 'A Food token is an artifact with "{2}, {T}, sacrifice this: gain 3 life."',
    'proliferate': 'Choose any number of permanents and players with counters. Give each one more of each kind of counter it already has.',
    'populate': 'Create a token that\'s a copy of a creature token you control.',
    'amass': 'Put +1/+1 counters on your Army token (create a 0/0 Army first if you have none).',
    'connive': 'Draw a card, then discard a card. If you discarded a nonland card, put a +1/+1 counter on this creature.',
    'mutate': 'Cast it onto a non-Human creature you own. They merge into one creature with all the abilities, the top card\'s name and stats.',
    'ninjutsu': 'Pay the cost and return an unblocked attacker you control to hand: put this onto the battlefield tapped and attacking.',
    'cumulative upkeep': 'Each upkeep, add an age counter, then pay the cost once per age counter or sacrifice it.',
    'echo': 'On your next upkeep after it arrives, pay its echo cost or sacrifice it.',
    'vanishing': 'Enters with time counters. Remove one each upkeep; when the last is removed, sacrifice it.',
    'suspend': 'Exile it with time counters instead of casting it. Remove one each upkeep; when the last is gone, cast it free.',
    'madness': 'If you discard this, you may cast it for its madness cost instead of putting it in your graveyard.',
    'morph': 'You may cast it face down as a 2/2 for {3}. Turn it face up any time for its morph cost.',
    'disguise': 'You may cast it face down as a 2/2 with ward {2} for {3}. Turn it face up any time for its disguise cost.',
    'evoke': 'You may cast it for its evoke cost. If you do, it\'s sacrificed when it enters (you still get its enter ability).',
    'emerge': 'You may cast it by sacrificing a creature and paying the emerge cost reduced by that creature\'s mana value.',
    'escape': 'You may cast it from your graveyard by paying its escape cost and exiling other cards from your graveyard.',
    'foretell': 'On your turn, pay {2} to exile it face down. Later, cast it for its foretell cost.',
    'adventure': 'Cast the Adventure half first; it goes to exile, and later you can cast the creature from exile.',
    'transform': 'Turn the double-faced card over to its other face.',
    'daybound': 'If a player casts no spells during their own turn, it becomes night and this transforms. Two spells in one turn turn it back to day.',
    'monarch': 'The monarch draws a card at the end of their turn. Deal combat damage to the monarch to steal it.',
    'initiative': 'Take the initiative to venture into the Undercity. Deal combat damage to its holder to take it.',
    'venture': 'Move to the next room of a dungeon and get its effect.',
    'energy': 'Energy counters ({E}) are a resource you keep between turns and spend on abilities.',
    'experience': 'Experience counters stay with you all game and power certain abilities.',
    'rad': 'At the start of your precombat main phase, mill a card per rad counter. Lose 1 life and remove a rad counter for each nonland milled.',
    'battle': 'A permanent type you attack to defeat. When it has no defense counters left, it\'s defeated and its controller gets its back face.',
    'siege': 'A Siege is a battle. When it enters, an opponent protects it. Attack it to remove defense counters; when the last one is gone, it\'s defeated and you cast its back face for free.',
    'saddle': 'Tap creatures with total power N or more: this Mount becomes saddled until end of turn (only as a sorcery).',
    'crew': 'Tap creatures with total power N or more: this Vehicle becomes an artifact creature until end of turn.',
    'start your engines': 'You get speed 1 if you have none. Once on each of your turns, when an opponent loses life, your speed goes up by 1 (max 4). At speed 4 you have max speed.',
    'max speed': 'These abilities only work once your speed is 4.',
    'offspring': 'You may pay the offspring cost as you cast it. If you do, when it enters, create a 1/1 token copy of it.',
    'bargain': 'You may sacrifice an artifact, enchantment or token as you cast this for a bonus.',
    'celebration': 'Turns on if two or more nonland permanents entered under your control this turn.',
    'descend': 'Checks how many permanent cards are in your graveyard. "Descended" means a permanent card went there this turn.',
    'discover': 'Exile cards from the top until you hit a nonland card with mana value N or less. Cast it free or put it in your hand.',
    'craft': 'Exile this and the listed materials from the battlefield or graveyard to return it transformed. Only as a sorcery.',
    'incubate': 'Create an Incubator artifact with N +1/+1 counters. Pay {2} to turn it into an artifact Phyrexian creature.',
    'backup': 'When it enters, put N +1/+1 counters on a target creature. If that\'s another creature, it gains this creature\'s other abilities until end of turn.',
    'blitz': 'Cast it for its blitz cost: it has haste and "when this dies, draw a card," and it\'s sacrificed at end of turn.',
    'casualty': 'As you cast this, you may sacrifice a creature with power N or more to copy the spell.',
    'eternalize': 'Exile it from your graveyard to make a 4/4 black Zombie token copy of it. Only as a sorcery.',
    'embalm': 'Exile it from your graveyard to make a white Zombie token copy of it. Only as a sorcery.',
    'phasing': 'Every other untap step it phases out (treated as though it doesn\'t exist), then back in.',
    'banding': 'Old and weird: banded creatures attack together, and their controller divides combat damage dealt to them. 🗳️ The table votes on the details.',
  };
  // Every glossary term found in a text, longest first so "double strike" wins over "first strike"
  const GLOSSARY_KEYS = Object.keys(GLOSSARY).sort((a, b) => b.length - a.length);
  function keywordsIn(text) {
    const found = [];
    let rest = ` ${String(text || '').toLowerCase()} `;
    GLOSSARY_KEYS.forEach((k) => {
      const re = new RegExp(`(^|[^a-z])${k.replace(/ /g, '\\s')}(s|ed|ing)?(?=[^a-z]|$)`);
      if (re.test(rest)) { found.push(k); rest = rest.replace(new RegExp(k, 'g'), ' '); }
    });
    return found;
  }

  // Keywords Devil Fruit can grant (never indestructible or hexproof)
  const FRUIT_KEYWORDS = KEYWORDS.concat(['double strike', 'ward {2}', 'prowess']);
  return { GLOSSARY, keywordsIn, FRUIT_KEYWORDS, ROUND_SECS, EFFECT_LOOK, EVENT_ART, PLANES, FIXED_CARDS, ACCENTS, rand, pick, shuffle, LEVELS, MODES, ROLES, STATUSES, EVENTS, COLORS, generateCard };
})();
