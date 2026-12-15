/* ChaosMagic phone controller: joins the table's room and plays Tap It! Cast It! Pass It! */
(function () {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  const CMDS = [
    { id: 'tap',  word: 'TAP IT!',        hint: 'Tap',             icon: '👆', tone: 660 },
    { id: 'up',   word: 'CAST IT!',       hint: 'Swipe up',        icon: '⬆️', tone: 880 },
    { id: 'down', word: 'DISCARD IT!',    hint: 'Swipe down',      icon: '⬇️', tone: 330 },
    { id: 'side', word: 'PASS IT!',       hint: 'Swipe sideways',  icon: '↔️', tone: 520 },
    { id: 'hold', word: 'HOLD PRIORITY!', hint: 'Press and hold',  icon: '✋', tone: 220 },
  ];
  const NAMES = { tap: 'a tap', up: 'a swipe up', down: 'a swipe down', side: 'a sideways swipe', hold: 'a hold' };

  /* ------------------------------------------------------------ identity */
  const store = {
    get: (k) => { try { return localStorage.getItem(`chaosmagic.${k}`) || ''; } catch (e) { return ''; } },
    set: (k, v) => { try { localStorage.setItem(`chaosmagic.${k}`, v); } catch (e) { /* private mode */ } },
  };
  let dev = store.get('dev');
  if (!dev) { dev = Math.random().toString(36).slice(2) + Date.now().toString(36); store.set('dev', dev); }
  const params = new URLSearchParams(location.search);
  const me = { name: store.get('name'), room: (params.get('room') || store.get('room') || '').toUpperCase(), voice: store.get('voice') === '1' };
  $('name').value = me.name;
  $('room').value = me.room;
  $('voice').checked = me.voice;

  function show(screen) { document.body.dataset.screen = screen; if (screen !== 'wait') $('zoom').hidden = true; } // a mini-game or vote beats a zoomed card

  /* ---------------------------------------------------------- sound, buzz */
  let actx = null;
  function unlockAudio() {
    try { actx = actx || new (window.AudioContext || window.webkitAudioContext)(); if (actx.state === 'suspended') actx.resume(); } catch (e) { /* none */ }
  }
  function beep(freq, ms, type) {
    if (!actx) return;
    try {
      const o = actx.createOscillator();
      const g = actx.createGain();
      o.type = type || 'square';
      o.frequency.value = freq;
      const t0 = actx.currentTime;
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.exponentialRampToValueAtTime(0.18, t0 + 0.01);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + ms / 1000);
      o.connect(g).connect(actx.destination);
      o.start(t0);
      o.stop(t0 + ms / 1000 + 0.02);
    } catch (e) { /* ignore */ }
  }
  const buzz = (p) => { try { if (navigator.vibrate) navigator.vibrate(p); } catch (e) { /* ignore */ } };
  function say(text) {
    if (!me.voice || !('speechSynthesis' in window)) return;
    try { speechSynthesis.cancel(); const u = new SpeechSynthesisUtterance(text); u.rate = 1.35; speechSynthesis.speak(u); } catch (e) { /* ignore */ }
  }
  let wake = null;
  async function keepAwake() {
    try { if ('wakeLock' in navigator && !wake && document.visibilityState === 'visible') { wake = await navigator.wakeLock.request('screen'); wake.addEventListener('release', () => { wake = null; }); } } catch (e) { /* ignore */ }
  }
  document.addEventListener('visibilitychange', () => { if (joined) keepAwake(); if (document.visibilityState === 'visible' && joined && !isOpen()) connect(); });

  /* ---------------------------------------------------------- connection */
  let peer = null;
  let conn = null;
  let joined = false;   // the player pressed Join (we keep reconnecting until they leave)
  let welcomed = false; // the table knows us
  let retryTimer = null;
  let tries = 0;
  const isOpen = () => !!(conn && conn.open && welcomed);

  function status(text) {
    ['join-status', 'wait-status'].forEach((id) => { $(id).textContent = text; });
  }
  function sendMsg(msg) { try { if (conn && conn.open) conn.send(msg); } catch (e) { /* dropped */ } }

  function retry(why) {
    welcomed = false;
    if (!joined || retryTimer) return;
    tries += 1;
    status(why || 'Reconnecting…');
    retryTimer = setTimeout(() => { retryTimer = null; connect(); }, Math.min(10000, 1200 * tries));
  }

  function connect() {
    if (!joined) return;
    if (typeof window.Peer !== 'function') { status('This browser can\'t link to the table. Try Chrome or Safari.'); return; }
    status('Connecting to the table…');
    if (!peer || peer.destroyed) {
      peer = new Peer({ debug: 0 });
      peer.on('open', dial);
      peer.on('disconnected', () => { try { peer.reconnect(); } catch (e) { /* retry below */ } });
      peer.on('error', (err) => {
        if (err && err.type === 'peer-unavailable') { retry(`Can't find table ${me.room}. Is the ChaosMagic screen open? Retrying…`); return; }
        try { peer.destroy(); } catch (e) { /* gone */ }
        peer = null;
        retry('Connection trouble. Retrying…');
      });
    } else if (peer.open) {
      dial();
    }
  }

  function dial() {
    if (conn) { try { conn.close(); } catch (e) { /* gone */ } }
    const c = peer.connect(CMNet.PREFIX + me.room, { reliable: true });
    conn = c;
    c.on('open', () => { c.send({ t: 'hello', name: me.name, dev }); });
    c.on('data', (msg) => { if (c === conn) onMsg(msg); });
    c.on('close', () => { if (c === conn) retry('Lost the table. Reconnecting…'); });
    c.on('error', () => { if (c === conn) retry('Lost the table. Reconnecting…'); });
  }

  /* ------------------------------------------------------------ messages */
  function onMsg(msg) {
    if (!msg || typeof msg !== 'object') return;
    switch (msg.t) {
      case 'welcome':
        welcomed = true;
        tries = 0;
        me.name = msg.name;
        store.set('name', me.name);
        $('you-name').textContent = msg.name;
        $('you-sub').textContent = `${msg.back ? 'Welcome back! ' : 'You\'re in! '}${msg.player ? `Playing as ${msg.player}.` : 'Your name doesn\'t match a player on the big screen, but you can still play.'}`;
        status('');
        // A game we finished while disconnected still counts
        if (game && game.over && !game.reported) sendMsg({ t: 'over', score: game.score });
        else if (game && game.playing) sendMsg({ t: 'score', score: game.score });
        if (!game || (!game.playing && !game.counting && document.body.dataset.screen !== 'over')) show('wait');
        keepAwake();
        break;
      case 'alert':
        $('alert-name').textContent = `${msg.icon || '⚡'} ${msg.name}`;
        $('alert-text').textContent = msg.text || '';
        if (document.body.dataset.screen === 'wait') { buzz(60); $('last-alert').classList.remove('flash'); void $('last-alert').offsetWidth; $('last-alert').classList.add('flash'); }
        break;
      case 'hand':
        showHand(msg);
        break;
      case 'lobby':
        if (game && game.playing) break;
        game = null;
        show('lobby');
        buzz([120, 60, 120]);
        lobbyEnds = Date.now() + (msg.endsIn || 30000);
        break;
      case 'start':
        if (game && (game.playing || game.counting)) break;
        startGame(msg.seed, msg.secs || 60, msg.resume || 0);
        break;
      case 'results':
        showResults(msg);
        break;
      case 'ballot':
        if (game && (game.playing || game.counting)) break;
        showBallot(msg);
        break;
      case 'voted':
        $('ballot-status').textContent = 'Locked in. Waiting for everyone else…';
        break;
      case 'ballotDone':
        if (document.body.dataset.screen === 'ballot') { show('wait'); status('Votes are in. Look at the big screen!'); }
        break;
      case 'secret':
        if (game && (game.playing || game.counting)) break;
        $('secret-name').textContent = `${msg.icon || '🤫'} ${msg.name}`;
        $('secret-text').textContent = msg.text || '';
        document.body.classList.remove('secret-open');
        show('secret');
        buzz([200, 80, 200]);
        break;
      case 'cancel':
        stopGame();
        game = null;
        show('wait');
        status('The mini-game was skipped.');
        break;
      default:
        break;
    }
  }

  /* ------------------------------------------------------------- the game */
  let game = null;
  let lobbyEnds = 0;
  let frame = 0;

  function mulberry(seed) {
    let a = seed >>> 0;
    return () => {
      a = (a + 0x6D2B79F5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  const limitFor = (score) => Math.max(650, 2300 * Math.pow(0.94, score));

  function startGame(seed, secs, resume) {
    stopGame();
    game = { rng: mulberry(seed), score: resume, counting: true, playing: false, over: false, reported: false, cmd: null, deadline: 0, limit: 0, endAt: 0 };
    show('play');
    $('cmd').className = 'cmd';
    $('score').textContent = game.score;
    let n = 3;
    const step = () => {
      if (!game || !game.counting) return;
      if (n > 0) { $('count').textContent = n; $('count').classList.add('on'); beep(440, 120); buzz(40); n -= 1; setTimeout(step, 750); return; }
      $('count').classList.remove('on');
      game.counting = false;
      game.playing = true;
      game.endAt = Date.now() + secs * 1000;
      nextCmd();
      loop();
    };
    $('cmd-word').textContent = 'Get ready';
    $('cmd-icon').textContent = '📱';
    $('cmd-hint').textContent = '';
    step();
  }

  function nextCmd() {
    const g = game;
    g.cmd = CMDS[Math.floor(g.rng() * CMDS.length)];
    g.limit = limitFor(g.score);
    g.deadline = Date.now() + g.limit;
    const el = $('cmd');
    el.className = 'cmd';
    void el.offsetWidth; // restart the pop animation even when a command repeats
    el.className = `cmd c-${g.cmd.id} pop`;
    $('cmd-icon').textContent = g.cmd.icon;
    $('cmd-word').textContent = g.cmd.word;
    $('cmd-hint').textContent = g.score < 8 ? g.cmd.hint : '';
    beep(g.cmd.tone, 140);
    say(g.cmd.word.replace('!', ''));
  }

  function loop() {
    cancelAnimationFrame(frame);
    const tickFn = () => {
      if (!game || !game.playing) return;
      const now = Date.now();
      const left = game.deadline - now;
      $('cmd-bar').style.width = `${Math.max(0, (left / game.limit) * 100).toFixed(1)}%`;
      $('clock').textContent = `${Math.max(0, Math.ceil((game.endAt - now) / 1000))}s`;
      if (now >= game.endAt) { endGame(`Time! Your chain survived to the end.`, true); return; }
      if (left <= 0) { endGame('Too slow!'); return; }
      frame = requestAnimationFrame(tickFn);
    };
    frame = requestAnimationFrame(tickFn);
  }

  function gesture(kind) {
    if (!game || !game.playing) return;
    if (kind === game.cmd.id) {
      game.score += 1;
      $('score').textContent = game.score;
      beep(1200, 50, 'triangle');
      buzz(15);
      sendMsg({ t: 'score', score: game.score });
      nextCmd();
    } else {
      endGame(`Wrong move! That was ${NAMES[kind]}, not ${game.cmd.word.toLowerCase().replace('!', '')}.`);
    }
  }

  function endGame(why, survived) {
    const g = game;
    g.playing = false;
    g.over = true;
    cancelAnimationFrame(frame);
    if (survived) { beep(523, 120, 'triangle'); setTimeout(() => beep(784, 200, 'triangle'), 130); buzz([60, 40, 60]); }
    else { beep(110, 450, 'sawtooth'); buzz(400); }
    $('over-why').textContent = why;
    $('over-why').className = `over-why ${survived ? 'good' : 'bad'}`;
    $('over-score').textContent = g.score;
    $('over-status').textContent = 'Waiting for everyone else…';
    $('ranking').innerHTML = '';
    $('result-text').textContent = '';
    $('back').hidden = true;
    show('over');
    if (isOpen()) { sendMsg({ t: 'over', score: g.score }); g.reported = true; }
  }

  function stopGame() {
    cancelAnimationFrame(frame);
    if (game) { game.playing = false; game.counting = false; }
  }

  let backTimer = null;
  function showResults(msg) {
    if (game && game.playing) endGame('Time!', true);
    if (game) game.reported = true;
    const ranking = msg.ranking || [];
    $('ranking').innerHTML = ranking.map((r, i) => `<li class="${r.name === me.name ? 'me' : ''}"><span>${i === 0 ? '🏆' : i + 1}</span><b>${esc(r.name)}</b><em>${r.score}</em></li>`).join('');
    $('result-text').textContent = msg.text || '';
    const mine = ranking.findIndex((r) => r.name === me.name);
    $('over-status').textContent = mine === 0 ? 'You win!' : mine > 0 ? `You placed #${mine + 1}` : 'Final scores';
    if (mine >= 0) $('over-score').textContent = ranking[mine].score;
    if (!game) { $('over-why').textContent = ''; }
    $('back').hidden = false;
    show('over');
    buzz(mine === 0 ? [80, 50, 80, 50, 200] : 120);
    clearTimeout(backTimer);
    backTimer = setTimeout(backToTable, 30000);
  }
  function backToTable() { clearTimeout(backTimer); stopGame(); game = null; show('wait'); }

  /* ------------------------------------------------------------- gestures */
  const pad = $('pad');
  let start = null;
  let holdTimer = null;
  pad.addEventListener('pointerdown', (e) => {
    if (!game || !game.playing) return;
    e.preventDefault();
    start = { x: e.clientX, y: e.clientY, held: false };
    clearTimeout(holdTimer);
    holdTimer = setTimeout(() => { if (start) { start.held = true; gesture('hold'); } }, 550);
  });
  pad.addEventListener('pointermove', (e) => {
    if (!start || start.held) return;
    if (Math.hypot(e.clientX - start.x, e.clientY - start.y) > 25) clearTimeout(holdTimer); // it's a swipe, not a hold
  });
  pad.addEventListener('pointerup', (e) => {
    clearTimeout(holdTimer);
    if (!start) return;
    const s = start;
    start = null;
    if (s.held) return;
    const dx = e.clientX - s.x;
    const dy = e.clientY - s.y;
    if (Math.hypot(dx, dy) < 40) gesture('tap');
    else if (Math.abs(dy) > Math.abs(dx)) gesture(dy < 0 ? 'up' : 'down');
    else gesture('side');
  });
  pad.addEventListener('pointercancel', () => { clearTimeout(holdTimer); start = null; });
  pad.addEventListener('contextmenu', (e) => e.preventDefault());

  /* ------------------------------------------------------- secret votes */
  function showBallot(msg) {
    $('ballot-title').textContent = msg.title || 'Secret vote';
    $('ballot-prompt').textContent = msg.prompt || '';
    $('ballot-status').textContent = '';
    $('ballot-opts').innerHTML = (msg.options || []).map((o) => `<button class="ballot-opt" data-id="${Number(o.id)}">${esc(o.name)}</button>`).join('');
    show('ballot');
    buzz([120, 60, 120, 60, 120]);
    say('Secret vote. Check your phone.');
  }
  $('ballot-opts').addEventListener('click', (e) => {
    const b = e.target.closest('.ballot-opt');
    if (!b) return;
    document.querySelectorAll('.ballot-opt').forEach((x) => x.classList.toggle('on', x === b));
    $('ballot-status').textContent = 'Sending…';
    sendMsg({ t: 'vote', target: Number(b.dataset.id) });
  });
  $('secret-show').addEventListener('click', () => document.body.classList.add('secret-open'));
  $('secret-hide').addEventListener('click', () => { document.body.classList.remove('secret-open'); show('wait'); });

  /* --------------------------------- the wild cards in front of you, and what they do */
  const CUES = { turn: ['⏰', 'Every turn'], trigger: ['👀', 'Watch for this'], use: ['👆', 'You can use this'], always: ['♾️', 'Always on'], enter: ['✨', 'Only when it arrived'] };
  const symbols = (text) => esc(text).replace(/\{([^}]+)\}/g, (m, k) => {
    const s = k.toLowerCase().replace(/\//g, '');
    return `<i class="ms ms-cost ms-${s === 't' ? 'tap' : s === 'q' ? 'untap' : s}"></i>`;
  }).replace(/\n/g, '<br>');
  let hand = { cards: [], effects: [] };
  let askGone = 0;        // the card whose "Gone" button was pressed once
  let goneTimer = null;
  let turnNote = false;   // "my turn" was pressed (Autopilot doesn't know whose turn it is)

  function showHand(msg) {
    if (msg.turn && !hand.turn && (msg.cards || []).some((c) => c.cues.some((q) => q.k === 'turn' || q.loyal))) buzz([80, 60, 80]);
    hand = msg;
    paintHand();
  }
  function paintHand() {
    const cards = hand.cards || [];
    const effects = hand.effects || [];
    const due = hand.turn || (hand.auto && turnNote)
      ? cards.flatMap((c) => c.cues.filter((q, i, all) => (q.k === 'turn' && !q.opp) || (q.loyal && all.findIndex((x) => x.loyal) === i))
        .map((q) => `<li><b>${esc(c.name)}</b> ${q.loyal ? 'You may use one loyalty ability.' : symbols(q.text)}</li>`)) : [];
    $('hand').innerHTML = `
      ${due.length ? `<div class="card due"><div class="alert-kicker">⏰ Your turn: don't forget</div><ul>${due.join('')}</ul></div>` : ''}
      ${cards.length ? `<h2>In front of you</h2>${hand.auto ? '<button class="ghost slim" data-act="myturn">▶ My turn: untap and remind me</button>' : ''}` : ''}
      ${cards.map((c, i) => `<article data-hold="cards:${i}" class="card held ${c.tapped ? 'tapped' : ''}">
        <div class="held-top">
          ${c.img ? `<img src="${esc(c.img)}" alt="${esc(c.name)}: show it big" data-act="zoom">` : ''}
          <div><div class="held-name">${esc(c.name)}</div><div class="held-type">${c.grant ? esc(c.grant) : `${esc(c.type)}${c.pt ? ` · ${esc(c.pt)}` : ''}`}${c.temp ? ' · ⌛ temporary' : ''}</div></div>
        </div>
        <ul class="cues">${Object.keys(CUES).map((k) => c.cues.filter((q) => q.k === k).map((q) => `<li class="cue-${k}"><b>${CUES[k][0]} ${CUES[k][1]}</b>${symbols(q.text)}</li>`).join('')).join('')}</ul>
        <div class="held-btns" data-uid="${Number(c.uid)}">
          ${c.grant ? '' : `<button class="slim ${c.tapped ? 'on' : ''}" data-act="tap">${c.tapped ? '💤 Untap' : 'Tap'}</button>
          <button class="slim" data-act="n" data-d="-1" aria-label="One counter less">−</button><em>${Number(c.n) || 0}</em><button class="slim" data-act="n" data-d="1" aria-label="One counter more">+</button>`}
          <button class="slim ${askGone === c.uid ? 'danger' : ''}" data-act="gone">${askGone === c.uid ? 'Sure?' : c.grant ? '🪦 Creature gone' : '🪦 Gone'}</button>
        </div>
      </article>`).join('')}
      ${effects.length ? `<h2>In effect on everyone</h2>${effects.map((e, i) => `<details data-hold="effects:${i}" class="card eff"><summary>${esc(e.icon)} ${esc(e.name)}</summary><p>${symbols(e.text)}</p></details>`).join('')}` : ''}`;
  }
  $('hand').addEventListener('click', (e) => {
    const b = e.target.closest('[data-act]');
    if (!b) return;
    const act = b.dataset.act;
    if (act === 'zoom') { zoom(hand.cards[Number(b.closest('[data-hold]').dataset.hold.split(':')[1])]); return; }
    if (!isOpen()) { status('Not connected to the table yet. Try again in a moment.'); return; }
    if (act === 'myturn') { turnNote = true; sendMsg({ t: 'myturn' }); paintHand(); $('hand').scrollIntoView({ behavior: 'smooth' }); return; }
    const uid = Number(b.parentElement.dataset.uid);
    if (act === 'gone' && askGone !== uid) { // two taps, so a stray thumb can't lose a card
      askGone = uid;
      clearTimeout(goneTimer);
      goneTimer = setTimeout(() => { askGone = 0; paintHand(); }, 3000);
      paintHand();
      return;
    }
    if (act === 'gone') { clearTimeout(goneTimer); askGone = 0; }
    buzz(15);
    sendMsg({ t: 'perm', uid, act, d: Number(b.dataset.d) || 0 });
  });
  // Tap the picture, or press and hold a card or effect anywhere, to see it full screen
  function zoom(c) {
    if (!c) return;
    $('zoom-img').hidden = !c.img;
    if (c.img) $('zoom-img').src = c.img;
    $('zoom-text').innerHTML = c.img && c.cues ? '' : `<div class="held-name">${esc(c.name)}</div><p>${symbols(c.text || '')}</p>`;
    $('zoom').hidden = false;
  }
  let holdTimer2 = null;
  let holdAt = null;
  let swallow = false; // the click that ends a hold shouldn't also press a button or close the card
  document.addEventListener('pointerdown', (e) => {
    swallow = false;
    clearTimeout(holdTimer2);
    const el = e.target.closest('[data-hold]');
    if (!el || e.target.closest('button')) return;
    const [kind, i] = el.dataset.hold.split(':');
    const c = (hand[kind] || [])[Number(i)];
    holdAt = { x: e.clientX, y: e.clientY };
    holdTimer2 = setTimeout(() => { zoom(c); swallow = true; buzz(20); }, 450);
  });
  document.addEventListener('pointermove', (e) => { if (holdAt && Math.hypot(e.clientX - holdAt.x, e.clientY - holdAt.y) > 12) clearTimeout(holdTimer2); });
  document.addEventListener('pointerup', () => { clearTimeout(holdTimer2); setTimeout(() => { swallow = false; }, 60); });
  document.addEventListener('pointercancel', () => clearTimeout(holdTimer2));
  document.addEventListener('contextmenu', (e) => { if (e.target.closest('[data-hold]')) e.preventDefault(); });
  document.addEventListener('click', (e) => {
    if (swallow) { swallow = false; e.preventDefault(); e.stopPropagation(); return; }
    if (e.target.closest('#zoom')) $('zoom').hidden = true;
  }, true);

  /* ------------------------------------------------------------------ UI */
  setInterval(() => {
    if (document.body.dataset.screen === 'lobby') $('lobby-secs').textContent = `${Math.max(0, Math.ceil((lobbyEnds - Date.now()) / 1000))}s`;
  }, 250);

  $('join-form').addEventListener('submit', (e) => {
    e.preventDefault();
    unlockAudio();
    me.name = $('name').value.replace(/\s+/g, ' ').trim().slice(0, 24);
    me.room = $('room').value.trim().toUpperCase();
    me.voice = $('voice').checked;
    if (!me.name || !/^[A-Z0-9]{5}$/.test(me.room)) { status('Enter your name and the 5-letter room code from the big screen.'); return; }
    store.set('name', me.name);
    store.set('room', me.room);
    store.set('voice', me.voice ? '1' : '0');
    if (params.get('room') !== me.room) history.replaceState(null, '', `?room=${me.room}`);
    joined = true;
    tries = 0;
    $('you-name').textContent = me.name;
    $('you-sub').textContent = 'Connecting…';
    show('wait');
    connect();
  });
  $('leave').addEventListener('click', () => {
    joined = false;
    welcomed = false;
    clearTimeout(retryTimer);
    retryTimer = null;
    try { if (conn) conn.close(); } catch (e) { /* gone */ }
    status('');
    show('join');
  });
  $('back').addEventListener('click', backToTable);
  // Browsers only allow sound after a tap: any tap unlocks it
  document.addEventListener('pointerdown', unlockAudio, { passive: true });

  // Coming back to the same room with a saved name: rejoin automatically
  if (me.name && me.room && params.get('room') && store.get('room') === me.room) {
    joined = true;
    $('you-name').textContent = me.name;
    $('you-sub').textContent = 'Reconnecting…';
    show('wait');
    connect();
  }
})();
