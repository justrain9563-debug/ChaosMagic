# ChaosMagic

A chaos engine that runs alongside a real game of Magic: The Gathering. You keep it open on a phone, tablet or laptop at the table. It throws random events, table-wide statuses, roles, game modes and freshly generated, playable "Chaos Cards" at the players, and it tracks life totals.

It's a static website: plain HTML, CSS and JavaScript with no build step and no server. Game state is saved in the browser (localStorage), so refreshing the page won't lose your game.

## Run it locally

Open `index.html` in a browser. That's it.

## Deploy

Upload the whole folder to any static host:

- **Render:** push this folder to a GitHub repo, then on render.com choose **New → Blueprint** and pick the repo. `render.yaml` sets it up as a free static site (no build command, publish directory `.`). Or choose **New → Static Site** and enter those two settings by hand.
- **Netlify:** drag the folder onto https://app.netlify.com/drop
- **GitHub Pages:** push to a repo, then Settings → Pages → deploy from the `main` branch, root folder
- **Cloudflare Pages / Vercel:** new project from the folder or repo. No build command; output directory is the root.

## How it plays

**Autopilot (default):** pick a mode and a chaos level, then press **Unleash the chaos** once. After that you never have to touch it:

- Chaos events, Scryfall wild cards and (in co-op) Horde attacks fire on real-time timers. Higher levels fire more often and hide the countdown.
- When something happens, the screen chimes, flashes a full-screen **LOOK HERE** alert, reads it out loud, then clears itself.
- **Board State**, the biggest panel on screen, shows every effect currently in play in plain language, with a live countdown and time bar. Wild cards whose token copies are on the battlefield appear there too, until you clear them.
- **Pause** freezes every timer for breaks. The screen is kept awake during the game.

**The golden rule:** when anything is unclear, weird or disputed, the table votes and majority wins.

**Modes:** Chaos Free-for-All, Tank Siege (one Tank with 100 life vs. everyone), Class Wars (everyone starts with a class: Tank, Assassin, Cleric or Warrior, kept all game) and Goblin Horde (co-op). Everything else is an event that shows up as a timed card on the Board State: Commander Shuffle, Get Out of My Swamp!, Planeswalk!, The Cursed Idol (detonates when its card's timer runs out), Team-Up!, Graveyard Party, Devil Fruit, The God-King (picks which of three events happens from then on) and more.

**Table politics:** 25 events built to get the table talking, voting and making deals, and every one cuts both ways: Threat Assessment, Scapegoat, Public Enemy, Underdog Election, Binding Contract, Non-Aggression Pact, Protection Racket, The Loan Shark, Promise Ring, Secret Ballot, Traitor Among Us, Whisper Network, Character Witness, Spy Game, Puppet Master, Throne Room, Royal Decree, Abdication, Tribunal, Martyr's Choice, Sanctions, Common Enemy, Mutiny, Peace Summit and The Blame Game. With two or more phones linked to players, Secret Ballot and Whisper Network are voted in secret on the phones (results and life changes are applied automatically), and Traitor Among Us tells the Traitor privately on their phone. Without phones they fall back to eyes-closed versions. Also new: Nuclear Fallout, The Purge, Turning the Frogs Gay, Nicotine Addiction, Steroid Abuse, Restraining Order, Getting Catfished, Marriage, Brain Rot, Type 2 Diabetes, The Discord Moderator, The Amish and Peanut Allergy (events can carry an italic `flavor` quote).

**Event browser and your own events:** 📚 Events (top bar, or "Browse events" on the setup screen) lists every event with search. Everything is on by default; switch any event off and it won't roll. During a game, ⚡ Fire makes one happen right away. "Make your own" adds an event with a name, icon, text ({player}, {player2}, {d6}…), an optional quote, optional art (any real card's name), the lowest chaos level, how long it lasts and whether it needs 3+ players. Your events and switches are saved in the browser (localStorage key `chaosmagic.prefs`) the moment you save them, and survive new games and updates. Export/Import moves them to another device as a JSON file.

**Down to two players:** events that need a crowd (votes, pacts, alliances, the Alpha Wolf, teams) are tagged `minPlayers: 3` (see `CROWD_ONLY` in `js/data.js`). Once only two players are still in, a Heads-up! alert ends those effects and they stop rolling. Random "{player}" picks only ever choose players who are still in. The Alpha Wolf now lasts a few rounds, must be attacked by the player whose turn it took, and can't take the same player two rounds in a row. Each event shows the art of a fitting real Magic card (an EVENT_ART entry starting with "!" names the exact card).

**Life and counters:** every player card tracks life, poison (10 = out), commander damage from each opponent (21 = out; it also comes off life), energy, experience and rad counters, plus who holds the Monarch and the Initiative. Starting life is 20, 25, 30, 40 or any custom number.

**Table view:** the ❤️ Table view button turns the screen into a full-screen life counter, one big panel per player. Tap the left half of a panel for −1 and the right half for +1, or use the −10/−5/+5/+10 buttons. A running total (like "−7") shows next to the life for a moment. "Poison · Cmdr dmg" opens that player's counters. The top row is turned to face the players across the table (⇅ switches everyone upright). Chaos alerts still pop up over it.

**Dice:** 🎲 Dice opens a felt dice tray: d4, d6, d8, d10, d12, d20 or a coin, one to six at a time. The dice are thrown in, bounce, tumble and land on the result, which is shown, read out and logged. Roll-off gives every player a d20 and highlights the winner. During a game, any d20 has a chance (4% at level 1 up to 16% at level 5) to break free: it shakes, cracks and turns into a d100, and the result becomes a chaos multiplier (×2 to ×5, ×10 on a 100) for whatever the roll was for.

**Keywords:** any card or effect that uses a keyword (flying, ward, siege, toxic…) gets a 📖 explanation: a chip on Board State cards and a "What these words mean" box on alerts and wild cards.

**Phones (Tap It! Cast It! Pass It!):** the 📱 button shows a QR code. Players scan it, type their name and their phone joins the table: it mirrors every alert and runs the Tap It! reflex mini-game (tap, swipe up/down/sideways, hold, faster and faster; longest chain wins). Rejoin with the same or a close name and you're back as yourself. Phones link straight to the main screen through PeerJS (its public server only introduces the devices), so the site still needs no server of its own. Phones must be able to open the site's address, so this works on a deployed site or on the same Wi-Fi.

**Board State cards:** every effect in play is drawn as a ChaosMagic card, with a frame color, real Magic art from Scryfall (credited to the artist), a "ChaosMagic — Effect/Curse/Plane/Bond…" type line and a countdown. Art picks are cached in the browser for a day, which keeps Scryfall requests low.
**Manual:** press **Next turn** every turn. Events roll per turn, effects last a set number of rounds, and the app tracks life totals and runs the mini-games (Pick a Number, Alpha Wolf vote, Name-a-Card showdown).
## Project layout

```
index.html       page shell (the main screen)
phone.html       phone controller page
css/style.css    main screen styles
css/phone.css    phone styles
vendor/mana/     Mana symbol font (OFL/MIT), used for mana and card-type symbols
vendor/peerjs/   PeerJS (MIT): phone-to-screen links
vendor/qrcode/   qrcode-generator (MIT): the join QR code
js/data.js       ALL game content: modes, levels, classes, statuses, events, keyword glossary, card generator
js/app.js        game engine + UI (state, timers, modals, rendering, phone host)
js/net.js        shared phone helpers: room codes, fuzzy name matching
js/phone.js      phone controller and the Tap It! game
render.yaml      Render static-site blueprint
```

## Adding content

Everything lives in `js/data.js`.

- **New event:** add an entry to `EVENTS`.
  - `when`: `['start']`, `['turn']` or both.
  - `minLevel`: the lowest chaos level where it can appear.
  - `modes: ['horde']` limits it to certain modes. `notIn: ['horde']` keeps it out of them.
  - Text placeholders: `{player}`, `{player2}`, `{active}`, `{d4}`, `{d6}`, `{d20}`.
  - `status: 'tripler'` applies a status. `action: '...'` hooks into automatic effects in `app.js` (`drawEvent`).
- **New status:** add to `STATUSES` with `rounds: [min, max]`, or `null` for the whole game.
- **New mode:** add to `MODES`. A mode can set `roles`, permanent `statuses`, forced `startEvents`, and `coop: true` for a shared life pool vs. a Horde deck.
- **New role:** add to `ROLES`.
- **New Chaos Card template:** add to `SPELLS` or `CREATURE_ABILITIES`.

## Legal

ChaosMagic is unofficial fan content. It is not affiliated with or endorsed by Wizards of the Coast. Magic: The Gathering is a trademark of Wizards of the Coast LLC. No card art or official card images are used.

## Scryfall wild cards

When this option is on, the app pulls a random real card from the [Scryfall API](https://scryfall.com/docs/api) and arms it on a real-time countdown. The countdown is hidden at levels 4–5, and lower levels only pull cheaper cards. When the timer hits, the card interrupts at instant speed and applies to every player:

- **Instants and sorceries:** everyone casts a free copy, in turn order.
- **Creatures:** everyone gets a token copy, a "mercenary" copy that gets sacrificed after a few rounds, or every creature gains its abilities for a few rounds.
- **Lands, planeswalkers, Auras, Equipment:** everyone gets a token copy.
- **Other artifacts and enchantments:** a token copy for everyone, or a shared timed emblem.

Each wild card also shows built-in judge's notes for odd cases. If Scryfall can't be reached, a generated Chaos Card is used instead. Card images are shown uncropped, with artist credit and a link back to Scryfall.

## Optional: AI judge

To add an "Ask the AI judge" button on wild cards, deploy a small serverless function (for example a Netlify Function) that takes `{ card, effect, mode, players }` as a POST, asks an AI model how the effect fits the game, and returns `{ explanation }`. Keep the API key in the function's environment variables, never in the site. Then add this before the `js/app.js` script tag in `index.html`:

```html
<script>window.CHAOSMAGIC_AI_URL = '/.netlify/functions/judge';</script>
```
