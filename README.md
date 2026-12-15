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
- **Board State**, the biggest panel on screen, shows every effect currently in play in plain language, with a live countdown and time bar. Wild cards whose token copies are on the battlefield appear there too, with what to remember about them and who still has one.
- **Pause** freezes every timer for breaks. The screen is kept awake during the game.

**The golden rule:** when anything is unclear, weird or disputed, the table votes and majority wins.

**Modes:** Chaos Free-for-All, Tank Siege (one Tank with 100 life vs. everyone), Class Wars (everyone starts with a class: Tank, Assassin, Cleric or Warrior, kept all game) and Goblin Horde (co-op). Everything else is an event that shows up as a timed card on the Board State: Commander Shuffle, Get Out of My Swamp!, Planeswalk!, The Cursed Idol (detonates when its card's timer runs out), Team-Up!, Graveyard Party, Devil Fruit, The God-King (picks which of three events happens from then on) and more.

**Roll events:** 17 events where players roll a d20 on screen for damage, loot, cards, the crown and more. Each d20 can break into a d100 (1.5 times the normal breakout chance), which triggers the "insane" table in `js/happenings.js`. One in five Chaos Cards is a **Roll!** card that starts one when cast.

**The big shows:** ten kinds of weather, time bombs with a mystery inside, kaiju battles players bet life on, and raid bosses that get enraged at half HP. Each changes how the board looks while it lasts (`js/stage.js`, drawn above the board and below alerts). Turning off moving effects in Settings, or a device set to reduce motion, keeps the colors and drops the movement.

**Table politics:** 25 events built to get the table talking, voting and making deals, and every one cuts both ways: Threat Assessment, Scapegoat, Public Enemy, Underdog Election, Binding Contract, Non-Aggression Pact, Protection Racket, The Loan Shark, Promise Ring, Secret Ballot, Traitor Among Us, Whisper Network, Character Witness, Spy Game, Puppet Master, Throne Room, Royal Decree, Abdication, Tribunal, Martyr's Choice, Sanctions, Common Enemy, Mutiny, Peace Summit and The Blame Game. With two or more phones linked to players, Secret Ballot and Whisper Network are voted in secret on the phones (results and life changes are applied automatically), and Traitor Among Us tells the Traitor privately on their phone. Without phones they fall back to eyes-closed versions. Also new: Nuclear Fallout, The Purge, Turning the Frogs Gay, Nicotine Addiction, Steroid Abuse, Restraining Order, Getting Catfished, Marriage, Brain Rot, Type 2 Diabetes, The Discord Moderator, The Amish and Peanut Allergy (events can carry an italic `flavor` quote).

**Regular Magic:** a game mode with no chaos at all: no events, wild cards, Chaos Cards or d100 breakouts. It opens straight into the full-screen table view with life, poison, commander damage, Monarch, Initiative, turns and dice.

**Themes (⚙️ Settings):** pick a color of Magic: Chaos (all five), White, Blue, Black, Red, Green or Artifact. Each one changes the colors, pulls background art from a real card of that color, and adds moving effects (light motes, bubbles, falling ash, embers, leaves or forge sparks) that float behind the table view. Effects and background art can be switched off, and devices set to reduce motion get no effects. Saved on the device.

**Card lookup (🔎 Cards):** search any card with suggestions as you type. It shows the card image (tap to show it full screen, 🔄 flips double-faced cards), the rules text, whether it's legal in Commander and can be a commander, and the official rulings. Uses Scryfall.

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
js/cues.js       sorts a real card's rules text into reminders (every turn, watch for, can use, always on)
js/creatures.js  everything a creature wild card can do
js/happenings.js roll events, the d100 table, weather, time bombs, boss rages (content)
js/stage.js      animations that change how the board looks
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
- **Creatures:** never stay on the battlefield. One of the effects in `js/creatures.js` happens instead: they attack everyone ("ChaosMagic — Attack!"), fight your creatures, hand out Treasure, lend their abilities or size, become a raid boss with an HP bar, and more. The app picks a fair mix of bad, good and weird (more attacks at higher chaos levels), skips the last 10, and applies damage and life gain itself when nobody has a choice to make. Creatures sometimes get a **twist** (Giant, Pocket-Sized, Enraged, Golden, Cursed, Blessed, Starstruck or Double Feature; 22% at level 1 up to 50% at level 5). Timed ones stay on the Board State until they end. Double-faced and adventure cards use their front half. To try one, run `ChaosMagic.wildFx('raid_boss')` in the browser console; the next creature wild card will do it.
- **Lands, planeswalkers, Auras, Equipment:** everyone gets a token copy.
- **Other artifacts and enchantments:** a token copy for everyone, or a shared timed emblem.

**Who gets it:** about half the time a noncreature spell or token goes to everyone. Otherwise the app picks one lucky player, the player with the least life, everyone but one, or the winner of a d20 roll-off. Emblems are always for everyone.

**Nobody has to remember them.** The app tracks every permanent wild card for each player: who still has a copy, whether it's tapped, and its counters (planeswalkers start with their loyalty). `js/cues.js` sorts the rules text into "every turn", "watch for this", "you can use this" and "always on". You see it:

- on the **Board State** in both Autopilot and Manual (tap a card to see it big and update any player's copy)
- in the **table view**, as a strip of cards on each player's seat, with every other effect in a ribbon by the menu bar
- on each player's **phone**, under "In front of you", with Tap, counter and Gone buttons that update the main screen

**Press and hold** any card or effect, on the main screen or a phone, to see it full screen with what it does and the time left. Tap to close.

In Manual mode, **Next turn** untaps that player's copies and shows what triggers on their turn. Autopilot doesn't know whose turn it is, so it brings up one card that's still in play every 4 minutes or so (switch it off on the setup screen), and phones have a "My turn" button. The setup option "When a wild card is a noncreature permanent" can also make copies leave after a few rounds, or limit wild cards to instants and sorceries. Events that hand out a token copy of a real card set `tokens: true` to be tracked the same way.

Each wild card also shows built-in judge's notes for odd cases. If Scryfall can't be reached, a generated Chaos Card is used instead. Card images are shown uncropped, with artist credit and a link back to Scryfall.

## Optional: AI judge

To add an "Ask the AI judge" button on wild cards, deploy a small serverless function (for example a Netlify Function) that takes `{ card, effect, mode, players }` as a POST, asks an AI model how the effect fits the game, and returns `{ explanation }`. Keep the API key in the function's environment variables, never in the site. Then add this before the `js/app.js` script tag in `index.html`:

```html
<script>window.CHAOSMAGIC_AI_URL = '/.netlify/functions/judge';</script>
```
