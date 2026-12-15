/* ChaosMagic — app logic. Vanilla JS, no build step. State persists in localStorage. */
(function () {
  'use strict';
  const { rand, pick, shuffle, LEVELS, MODES, ROLES, STATUSES, EVENTS } = CM;
  const STORE = 'chaosmagic.v2'; // bumped when the saved-game shape changes
  const INTERACTIVE = ['pick_number', 'alpha_vote', 'name_game'];

  const $ = (s) => document.querySelector(s);
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const fmt = (n) => Number(n).toLocaleString();

  /* ------------------------------------------------------------------ state */
  function defaultSetup() {
    return {
      mode: 'chaos', names: ['Player 1', 'Player 2', 'Player 3', 'Player 4'],
      baseLife: 40, level: 3, startEvents: true, wild: true,
      wildStay: 'stay', nudge: true, // wild permanents: 'stay', 'timed' (they leave after a few rounds) or 'spells' (none at all)
      auto: true, sound: true, speech: true, cmdrLegal: true, voice: '', voiceStyle: 'normal', phones: true, phoneBase: '',
      teamLife: 50, hordeDeck: 100, hordeReveal: 3,
      view: 'chaos', tableFlip: true, // game screen: 'chaos' (board state) or 'table' (full-screen life counter)
    };
  }
  function fresh(setup) {
    return {
      v: 1, phase: 'setup', setup: Object.assign(defaultSetup(), setup || {}),
      players: [], team: null, horde: null, wild: null, autoplay: null, board: [],
      active: 0, turn: 1, round: 1, turnInRound: 0,
      statuses: [], log: [], queue: [], uid: 1,
    };
  }
  function load() {
    try {
      const s = JSON.parse(localStorage.getItem(STORE));
      return s && s.v === 1 ? s : null;
    } catch (e) { return null; }
  }
  function save() { try { localStorage.setItem(STORE, JSON.stringify(state)); } catch (e) { /* storage full or blocked */ } }

  let state = load() || fresh();
  state.setup = Object.assign(defaultSetup(), state.setup); // pick up options added since the game was saved
  // Wild cards saved before copies were tracked per player: assume everyone still has theirs
  state.board = (state.board || []).map((b) => (b.have ? b : Object.assign({ art: '', pt: '', cues: CMCues.cuesFor(b) }, b,
    { have: Object.fromEntries(state.players.map((p) => [p.id, { tapped: false, n: 0 }])) })));
  const ui = { openTrack: new Set(), tableOpen: new Set(), delta: {}, deltaTimer: {}, lastModalKey: null, modal: null, chaosFor: null, votes: {}, picks: {}, ngTimer: null, ngDeadline: 0, alertUid: null, alertStart: 0, wildFiring: false };

  const nextId = () => state.uid++;
  const level = () => LEVELS[state.setup.level - 1];
  const mode = () => MODES.find((m) => m.id === state.setup.mode) || MODES[0];
  const isCoop = () => !!mode().coop;
  const playerById = (id) => state.players.find((p) => p.id === id);
  const current = () => state.players[state.active];
  const lifeHolders = () => (isCoop() ? [state.team] : state.players);
  const hasStatus = (key) => state.statuses.some((s) => s.key === key);
  // Built-in statuses live in STATUSES; wild-card emblems carry their own definition
  const statusDef = (s) => s.custom || STATUSES[s.key];
  // Autopilot: everything runs on real-time timers instead of "Next turn" clicks
  // Regular Magic: a plain life counter and turn tracker, with no chaos at all
  const isPlain = () => !!mode().plain;
  const isAuto = () => !!state.setup.auto && !isPlain();
  const isPaused = () => !!(state.autoplay && state.autoplay.pausedAt);
  const clock = () => (isPaused() ? state.autoplay.pausedAt : Date.now());
  function timing(rounds) {
    if (rounds === null) return { left: null };
    const total = rounds * CM.ROUND_SECS * 1000;
    return isAuto() ? { left: rounds, until: Date.now() + total, total } : { left: rounds };
  }
  function mmss(ms) {
    const s = Math.max(0, Math.ceil(ms / 1000));
    return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
  }

  function log(text, kind) {
    state.log.unshift({ round: state.round, text, kind: kind || 'info' });
    if (state.log.length > 250) state.log.length = 250;
  }

  /* ---------------------------------------------------------------- statuses */
  function addStatus(key) {
    const def = STATUSES[key];
    const rounds = def.rounds ? rand(def.rounds[0], def.rounds[1]) + level().bonusRounds : null;
    const existing = state.statuses.find((s) => s.key === key);
    if (existing) {
      if (existing.left !== null && rounds !== null) {
        existing.left += rounds;
        if (existing.until) {
          existing.until += rounds * CM.ROUND_SECS * 1000;
          existing.total = Math.max(existing.total || 0, existing.until - Date.now());
        }
      }
      return rounds;
    }
    state.statuses.push(Object.assign({ key }, timing(rounds)));
    if (key === 'ten_billion') {
      lifeHolders().forEach((h) => { h.saved = h.life; h.life = 10000000000; });
    }
    return rounds;
  }
  function removeStatus(key) {
    const i = state.statuses.findIndex((s) => s.key === key);
    if (i < 0) return;
    const [gone] = state.statuses.splice(i, 1);
    state.board = (state.board || []).filter((b) => b.statusKey !== key); // temporary copies leave with their timer
    const def = statusDef(gone);
    if (key === 'ten_billion') {
      lifeHolders().forEach((h) => { if (h.saved != null) { h.life = h.saved; h.saved = null; } });
      log('💎 Ten Billion wore off. Life totals snapped back.', 'status');
    } else if (key === 'classes') {
      state.players.forEach((p) => { if (!(mode().roles === 'siege' && p.role === 'tank')) p.role = null; });
      log('🎭 Classes wore off.', 'status');
    } else if (key === 'god_king') {
      state.godKing = null;
    } else if (key === 'alpha_wolf') {
      state.players.forEach((p) => { p.alpha = false; });
    } else {
      const onEnd = (gone.custom && gone.custom.onEnd) || def.onEnd;
      log(`${def.icon} ${esc(def.name)} wore off.${onEnd ? ` ${esc(onEnd)}` : ''}`, 'status');
    }
  }
  function tickStatuses() {
    state.statuses.slice().forEach((s) => {
      if (s.left === null) return;
      s.left -= 1;
      if (s.left > 0) return;
      if (s.bomb) { explodeBomb(s); return; }
      endHit(s);
      removeStatus(s.key);
      if ((s.key.startsWith('wild_') || s.wx) && s.custom) pushInfo('⌛', `${s.custom.name} has ended`, s.custom.onEnd || 'Back to normal… for now.');
    });
  }

  /* ------------------------------------------------------------------ events */
  /* ---------------------------------------- event preferences: turned-off events and your own events
     Kept in their own localStorage key, so they survive new games and app updates. */
  const PREFS = 'chaosmagic.prefs';
  const prefs = (() => {
    let p = {};
    try { p = JSON.parse(localStorage.getItem(PREFS)) || {}; } catch (e) { p = {}; }
    return {
      off: Array.isArray(p.off) ? p.off : [], custom: Array.isArray(p.custom) ? p.custom : [],
      theme: typeof p.theme === 'string' ? p.theme : 'chaos', fx: p.fx !== false, bgArt: p.bgArt !== false,
    };
  })();
  function savePrefs() { try { localStorage.setItem(PREFS, JSON.stringify(prefs)); } catch (e) { toast('Couldn\'t save: this browser is blocking storage.'); } }
  const LASTS = { 0: 'One-time', 1: '1 round', 2: '2 rounds', 3: '3 rounds', all: 'All game' };
  function customDef(c) {
    const rounds = c.rounds === 'all' ? 'all' : Number(c.rounds) || 0;
    return {
      id: c.id, isCustom: true, when: ['turn'], minLevel: Number(c.level) || 1, icon: c.icon || '✨', name: c.name, text: c.text,
      flavor: c.flavor || '', art: c.art ? `!${c.art}` : '', minPlayers: c.crowd ? 3 : 0,
      customStatus: rounds ? Object.assign({ color: 'M', subtype: 'House Rule' }, rounds === 'all' ? {} : { rounds: [rounds, rounds] }) : null,
    };
  }
  // Your events live in the same list as the built-in ones, so they roll, show in the browser and can be fired
  function syncCustomEvents() {
    for (let i = EVENTS.length - 1; i >= 0; i--) if (EVENTS[i].isCustom) EVENTS.splice(i, 1);
    prefs.custom.forEach((c) => { if (c && c.id && c.name && c.text) EVENTS.push(customDef(c)); });
  }
  syncCustomEvents();
  const isOff = (id) => prefs.off.includes(id);

  /* ---------------------------------------- themes: one for each color of Magic
     Each theme sets the colors (css/style.css, body[data-theme]), the backdrop art and the moving effects. */
  const THEMES = [
    { id: 'chaos', name: 'Chaos', land: 'All five colors', ms: 'ms-planeswalker', fx: 'chaos', meta: '#160f2e',
      tag: 'Every color at once. Sparks of all five kinds of mana.', sw: ['#4f9fe6', '#ec5b3c', '#43b26f', '#b27bff'],
      art: '(t:land or t:planeswalker or t:dragon or t:legendary)' },
    { id: 'white', name: 'White', land: 'Plains', ms: 'ms-w', fx: 'motes', meta: '#1a1710',
      tag: 'Order and light. Ivory and gold, with motes of light drifting up.', sw: ['#fff1c1', '#e8c872', '#f8efcf', '#a8c8ff'],
      art: '((c=w (t:angel or t:legendary or t:planeswalker)) or (t:basic t:plains))' },
    { id: 'blue', name: 'Blue', land: 'Island', ms: 'ms-u', fx: 'bubbles', meta: '#08142a',
      tag: 'Knowledge and the deep sea. Bubbles rise from below.', sw: ['#a8dcff', '#5fb8ff', '#1d4275', '#40e0d0'],
      art: '((c=u (t:legendary or t:planeswalker or t:sphinx or t:leviathan or t:serpent)) or (t:basic t:island))' },
    { id: 'black', name: 'Black', land: 'Swamp', ms: 'ms-b', fx: 'ash', meta: '#0c0a0e',
      tag: 'Death and ambition. Ash falls through the dark.', sw: ['#dcc2f2', '#b58ad8', '#2f2536', '#7dd68a'],
      art: '((c=b (t:legendary or t:planeswalker or t:demon or t:horror)) or (t:basic t:swamp))' },
    { id: 'red', name: 'Red', land: 'Mountain', ms: 'ms-r', fx: 'embers', meta: '#1a0a08',
      tag: 'Fire and fury. Embers fly up off the table.', sw: ['#ffc58a', '#ff8a3d', '#5c2618', '#ff4a2a'],
      art: '((c=r (t:legendary or t:planeswalker or t:dragon)) or (t:basic t:mountain))' },
    { id: 'green', name: 'Green', land: 'Forest', ms: 'ms-g', fx: 'leaves', meta: '#0a160d',
      tag: 'Growth and wild things. Leaves drift down around you.', sw: ['#cdf0a6', '#8fd46a', '#224d2e', '#d9b24a'],
      art: '((c=g (t:legendary or t:planeswalker or t:hydra or t:elemental)) or (t:basic t:forest))' },
    { id: 'artifact', name: 'Artifact', land: 'Colorless', ms: 'ms-artifact', fx: 'sparks', meta: '#111316',
      tag: 'Steel and machines. Sparks fly off the forge.', sw: ['#e8eef4', '#b9c4cf', '#363c46', '#ff9a3d'],
      art: '(c=c t:artifact (t:legendary or t:construct or t:golem or t:vehicle))' },
  ];
  const theme = () => THEMES.find((t) => t.id === prefs.theme) || THEMES[0];
  function applyTheme() {
    const t = theme();
    document.body.dataset.theme = t.id;
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', t.meta);
    fxStart();
  }

  /* ---------------------------------------- moving effects: a light particle layer behind the page */
  const fx = { canvas: null, ctx: null, parts: [], kind: null, raf: 0, w: 0, h: 0, last: 0, burstAt: 0 };
  const reduceMotion = !!(window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches);
  const FX_COLORS = {
    chaos: ['#f8efcf', '#4f9fe6', '#b27bff', '#ec5b3c', '#43b26f'], motes: ['#fff6d6', '#f6dc8c', '#ffffff'],
    bubbles: ['#9fdcff', '#5fb8ff', '#d8f3ff'], ash: ['#8a7a99', '#5f5370', '#b8a6c8', '#6f9a78'],
    embers: ['#ffb347', '#ff6a2b', '#ffd27a'], leaves: ['#6fcf7f', '#3f9e55', '#a8d860', '#d9b24a'], sparks: ['#ffffff', '#ffe0a8', '#ffb347'],
  };
  const FX_COUNT = { chaos: 46, motes: 42, bubbles: 26, ash: 48, embers: 56, leaves: 20, sparks: 0 };
  function fxSpawn(kind, anywhere) {
    const W = fx.w, H = fx.h;
    const p = { c: pick(FX_COLORS[kind]), life: 0, x: Math.random() * W, y: Math.random() * H, r: 2, vx: 0, vy: 0, rot: Math.random() * 6.28, vr: 0, sway: Math.random() * 6.28, max: 10 };
    if (kind === 'embers') { if (!anywhere) p.y = H + 10; p.r = 1 + Math.random() * 2.2; p.vy = -(35 + Math.random() * 70); p.vx = (Math.random() - 0.5) * 24; p.max = 3 + Math.random() * 5; }
    else if (kind === 'bubbles') { if (!anywhere) p.y = H + 20; p.r = 3 + Math.random() * 10; p.vy = -(14 + Math.random() * 30); p.max = 60; }
    else if (kind === 'leaves') { if (!anywhere) p.y = -20; p.r = 5 + Math.random() * 6; p.vy = 16 + Math.random() * 26; p.vx = 8 + Math.random() * 18; p.vr = (Math.random() - 0.5) * 2; p.max = 90; }
    else if (kind === 'ash') { if (!anywhere) p.y = -10; p.r = 1.2 + Math.random() * 3.2; p.vy = 7 + Math.random() * 16; p.vx = (Math.random() - 0.5) * 10; p.max = 90; }
    else { p.r = 1 + Math.random() * 2.4; p.vy = -(4 + Math.random() * 12); p.vx = (Math.random() - 0.5) * 8; p.max = 6 + Math.random() * 8; }
    if (anywhere) p.life = Math.random() * p.max * 0.8;
    return p;
  }
  // Artifact theme: a shower of sparks from a random spot every few seconds
  function fxBurst() {
    const x = fx.w * (0.1 + Math.random() * 0.8), y = fx.h * (0.15 + Math.random() * 0.6);
    for (let i = 0; i < 18; i++) {
      const a = -Math.PI / 2 + (Math.random() - 0.5) * 2.6, sp = 90 + Math.random() * 220;
      fx.parts.push({ c: pick(FX_COLORS.sparks), life: 0, x, y, r: 1 + Math.random() * 1.4, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, max: 0.5 + Math.random() * 0.7, spark: true });
    }
  }
  function fxResize() {
    if (!fx.canvas) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    fx.w = window.innerWidth; fx.h = window.innerHeight;
    fx.canvas.width = Math.round(fx.w * dpr); fx.canvas.height = Math.round(fx.h * dpr);
    fx.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }
  function fxStart() {
    fx.canvas = fx.canvas || document.getElementById('fx');
    if (!fx.canvas) return;
    fx.ctx = fx.ctx || fx.canvas.getContext('2d');
    const kind = prefs.fx && !reduceMotion ? theme().fx : null;
    cancelAnimationFrame(fx.raf);
    fx.kind = kind;
    fxResize();
    fx.ctx.clearRect(0, 0, fx.w, fx.h);
    fx.parts = [];
    if (!kind) return;
    const n = Math.round(FX_COUNT[kind] * Math.min(1, (fx.w * fx.h) / (1280 * 800) + 0.35));
    for (let i = 0; i < n; i++) fx.parts.push(fxSpawn(kind, true));
    fx.last = performance.now();
    fx.raf = requestAnimationFrame(fxFrame);
  }
  function fxFrame(now) {
    const dt = Math.min(0.05, (now - fx.last) / 1000);
    fx.last = now;
    const { ctx, kind } = fx;
    ctx.clearRect(0, 0, fx.w, fx.h);
    if (kind === 'sparks' && now > fx.burstAt) { fxBurst(); fx.burstAt = now + 1400 + Math.random() * 2600; }
    const glow = kind !== 'ash' && kind !== 'leaves' && kind !== 'bubbles';
    ctx.globalCompositeOperation = glow ? 'lighter' : 'source-over';
    for (let i = fx.parts.length - 1; i >= 0; i--) {
      const p = fx.parts[i];
      p.life += dt;
      if (p.spark) p.vy += 380 * dt;
      p.x += (p.vx + (kind === 'leaves' ? Math.sin(now / 900 + p.sway) * 26 : kind === 'bubbles' ? Math.sin(now / 600 + p.sway) * 10 : 0)) * dt;
      p.y += p.vy * dt;
      p.rot += p.vr * dt;
      const off = p.y < -40 || p.y > fx.h + 40 || p.x < -40 || p.x > fx.w + 40;
      if (p.life >= p.max || off) {
        if (p.spark) fx.parts.splice(i, 1); else fx.parts[i] = fxSpawn(kind, false);
        continue;
      }
      // Fade in over the first second and out over the last
      const a = Math.max(0, Math.min(1, p.life / 0.8, (p.max - p.life) / 0.8));
      ctx.fillStyle = p.c; ctx.strokeStyle = p.c;
      if (p.spark) {
        ctx.globalAlpha = a; ctx.lineWidth = p.r;
        ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(p.x - p.vx * 0.035, p.y - p.vy * 0.035); ctx.stroke();
      } else if (kind === 'bubbles') {
        ctx.globalAlpha = a * 0.5; ctx.lineWidth = 1.2;
        ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, 6.283); ctx.stroke();
        ctx.globalAlpha = a * 0.6; ctx.beginPath(); ctx.arc(p.x - p.r * 0.35, p.y - p.r * 0.35, p.r * 0.22, 0, 6.283); ctx.fill();
      } else if (kind === 'leaves') {
        ctx.globalAlpha = a * 0.7;
        ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.rot + Math.sin(now / 700 + p.sway) * 0.6);
        ctx.beginPath(); ctx.ellipse(0, 0, p.r, p.r * 0.45, 0, 0, 6.283); ctx.fill();
        ctx.globalAlpha = a * 0.35; ctx.strokeStyle = '#0b2012'; ctx.lineWidth = 1;
        ctx.beginPath(); ctx.moveTo(-p.r, 0); ctx.lineTo(p.r, 0); ctx.stroke();
        ctx.restore();
      } else {
        const tw = kind === 'embers' ? 0.7 + Math.sin(now / 90 + p.sway) * 0.3 : kind === 'ash' ? 0.55 : 0.75 + Math.sin(now / 400 + p.sway) * 0.25;
        if (glow) { ctx.globalAlpha = a * tw * 0.16; ctx.beginPath(); ctx.arc(p.x, p.y, p.r * 3.4, 0, 6.283); ctx.fill(); }
        ctx.globalAlpha = a * tw * 0.85; ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, 6.283); ctx.fill();
      }
    }
    ctx.globalAlpha = 1;
    fx.raf = requestAnimationFrame(fxFrame);
  }
  window.addEventListener('resize', () => { clearTimeout(fx.rz); fx.rz = setTimeout(fxStart, 200); });

  /* ---------------------------------------- settings */
  function renderSettingsModal() {
    const cur = theme();
    return `<div class="backdrop" data-action="closeModal">
      <div class="modal wide settings" role="dialog" aria-modal="true" aria-label="Settings" data-stop>
        <div class="kicker">Settings</div>
        <h2>Look and feel</h2>
        <h3>Theme</h3>
        <p class="hint">Pick a color of Magic. It changes the colors, the background art and the moving effects. It's saved on this device.</p>
        <div class="theme-grid">
          ${THEMES.map((t) => `<button class="theme-card ${t.id === cur.id ? 'on' : ''}" data-action="setTheme" data-v="${t.id}" aria-pressed="${t.id === cur.id}" data-preview="${t.id}">
            <span class="theme-sw">${t.sw.map((c) => `<i style="background:${c}"></i>`).join('')}</span>
            <span class="theme-head"><i class="ms ${t.ms} ${t.id === 'chaos' || t.id === 'artifact' ? '' : 'ms-cost'}" aria-hidden="true"></i><b>${t.name}</b><small>${t.land}</small></span>
            <span class="theme-tag">${t.tag}</span>
          </button>`).join('')}
        </div>
        <h3>Effects</h3>
        <label class="toggle"><input type="checkbox" data-pref="fx" ${prefs.fx ? 'checked' : ''}><span aria-hidden="true"></span>Moving effects (embers, bubbles, leaves…)${reduceMotion ? ' <small class="hint">(your device asks for less motion, so they stay off)</small>' : ''}</label>
        <label class="toggle"><input type="checkbox" data-pref="bgArt" ${prefs.bgArt ? 'checked' : ''}><span aria-hidden="true"></span>Background art from a real card in your theme's color</label>
        <div class="modal-foot">
          ${prefs.bgArt ? '<button class="ghost" data-action="newArt">🖼️ New background art</button>' : ''}
          <button class="cta" data-action="closeModal">Done</button>
        </div>
      </div>
    </div>`;
  }

  /* ---------------------------------------- card lookup (Scryfall) */
  const look = { q: '', sugg: [], card: null, face: 0, rulings: null, busy: false, err: '', timer: 0, seq: 0, big: false };
  const SCRY = 'https://api.scryfall.com';
  function openLookup() {
    const root = document.getElementById('lookup-root');
    if (!root) return;
    root.innerHTML = `<div class="backdrop lookup-backdrop" data-action="lookupClose">
      <div class="lookup" role="dialog" aria-modal="true" aria-label="Card lookup" data-stop>
        <div class="lookup-bar">
          <span class="lookup-ico" aria-hidden="true">🔎</span>
          <input type="search" id="cl-q" placeholder="Look up any card…" autocomplete="off" spellcheck="false" aria-label="Card name" value="${esc(look.q)}">
          <button class="ghost small" data-action="lookupClose">✕ Close</button>
        </div>
        <ul id="cl-sugg" class="cl-sugg" role="listbox"></ul>
        <div id="cl-result" class="cl-result"></div>
      </div>
    </div>`;
    document.body.classList.add('lookup-open');
    paintLookup();
    setTimeout(() => { const i = document.getElementById('cl-q'); if (i) { i.focus(); i.select(); } }, 40);
  }
  function closeLookup() {
    const root = document.getElementById('lookup-root');
    if (root) root.innerHTML = '';
    document.body.classList.remove('lookup-open');
    look.sugg = [];
  }
  const lookupOpen = () => !!document.querySelector('#lookup-root .lookup');
  function paintSugg() {
    const ul = document.getElementById('cl-sugg');
    if (!ul) return;
    ul.innerHTML = look.sugg.map((n) => `<li><button class="cl-opt" data-action="lookupPick" data-name="${esc(n)}">${esc(n)}</button></li>`).join('');
    ul.hidden = !look.sugg.length;
  }
  function faceOf(c) {
    const faces = c.card_faces || [];
    const f = faces[look.face] || {};
    const img = (f.image_uris || c.image_uris || (faces[0] && faces[0].image_uris) || {});
    return { f: faces.length ? f : c, img: img.large || img.normal || '', flips: faces.length > 1 && !!faces[0].image_uris };
  }
  function paintLookup() {
    paintSugg();
    const box = document.getElementById('cl-result');
    if (!box) return;
    if (look.busy) { box.innerHTML = '<p class="cl-msg">Looking it up…</p>'; return; }
    if (look.err) { box.innerHTML = `<p class="cl-msg">${esc(look.err)}</p>`; return; }
    const c = look.card;
    if (!c) { box.innerHTML = '<p class="cl-msg">Start typing a card name and pick it from the list, or press Enter for the top match.</p>'; return; }
    const { f, img, flips } = faceOf(c);
    const faces = c.card_faces && !c.card_faces[0].image_uris ? c.card_faces : [f]; // split and adventure cards: show every half
    const legal = (c.legalities || {}).commander;
    const legalTag = legal === 'legal' ? '<span class="cl-tag ok">✔ Legal in Commander</span>' : legal === 'banned' ? '<span class="cl-tag bad">⛔ Banned in Commander</span>' : '<span class="cl-tag bad">Not legal in Commander</span>';
    const tl = c.type_line || f.type_line || '';
    const canLead = /Legendary.*Creature/.test(tl) || /can be your commander/i.test(c.oracle_text || faces.map((x) => x.oracle_text || '').join(' '));
    box.innerHTML = `<div class="cl-card">
        <div class="cl-img ${look.big ? 'big' : ''}">
          ${img ? `<img src="${esc(img)}" alt="${esc(c.name)}" data-action="lookupBig">` : ''}
          ${flips ? '<button class="ghost small" data-action="lookupFlip">🔄 Flip</button>' : ''}
        </div>
        <div class="cl-info">
          ${faces.map((x) => `<div class="cl-face">
            <div class="cl-name"><b>${esc(x.name)}</b> <span class="cl-cost">${x.mana_cost ? symbols(x.mana_cost) : ''}</span></div>
            <div class="cl-type">${esc(x.type_line || tl)}</div>
            <p class="cl-oracle">${symbols(x.oracle_text || '')}</p>
            ${x.power != null ? `<div class="cl-pt">${esc(x.power)}/${esc(x.toughness)}</div>` : ''}${x.loyalty ? `<div class="cl-pt">Loyalty ${esc(x.loyalty)}</div>` : ''}
          </div>`).join('')}
          <div class="cl-tags">${legalTag}${canLead && legal === 'legal' ? '<span class="cl-tag ok">👑 Can be your commander</span>' : ''}${c.game_changer ? '<span class="cl-tag">Game Changer</span>' : ''}</div>
          <div class="cl-actions">
            <button class="ghost small" data-action="lookupRulings" ${look.rulings ? 'disabled' : ''}>📜 Rulings</button>
            <a class="ghost small btn-link" href="${esc(c.scryfall_uri || '#')}" target="_blank" rel="noopener">Open on Scryfall ↗</a>
          </div>
          ${look.rulings ? `<div class="cl-rulings">${look.rulings.length ? `<ul>${look.rulings.map((r) => `<li>${symbols(r.comment)} <small>(${esc(r.published_at)})</small></li>`).join('')}</ul>` : '<p class="hint">No official rulings for this card.</p>'}</div>` : ''}
        </div>
      </div>`;
  }
  async function findCard(name) {
    const seq = ++look.seq;
    clearTimeout(look.timer);
    look.busy = true; look.err = ''; look.sugg = []; look.rulings = null; look.face = 0; look.big = false;
    paintLookup();
    try {
      const res = await fetch(`${SCRY}/cards/named?fuzzy=${encodeURIComponent(name)}`, { headers: { Accept: 'application/json' } });
      const data = await res.json();
      if (seq !== look.seq) return;
      look.busy = false;
      if (res.ok) look.card = data;
      else {
        // No single match: offer the closest names instead
        look.card = null;
        const near = await autoNames(name).catch(() => []);
        if (seq !== look.seq) return;
        look.sugg = near;
        look.err = near.length ? `"${name}" could be a few cards. Did you mean one of these?` : `Couldn't find a card called "${name}". Check the spelling.`;
      }
    } catch (e) {
      if (seq !== look.seq) return;
      look.busy = false; look.err = 'Couldn\'t reach Scryfall. Check the internet connection.';
    }
    paintLookup();
  }
  async function autoNames(q) {
    const res = await fetch(`${SCRY}/cards/autocomplete?q=${encodeURIComponent(q.trim())}`, { headers: { Accept: 'application/json' } });
    const data = await res.json();
    // Drop art-card doubles like "Sol Ring // Sol Ring"
    return [...new Set(data.data || [])].filter((n) => { const h = n.split(' // '); return h.length < 2 || h[0] !== h[1]; }).slice(0, 8);
  }
  function suggest(q) {
    clearTimeout(look.timer);
    if (q.trim().length < 2) { look.sugg = []; paintSugg(); return; }
    look.timer = setTimeout(async () => {
      try {
        const names = await autoNames(q);
        if ((document.getElementById('cl-q') || {}).value !== q) return; // typed on since
        look.sugg = names;
        look.suggFor = q.trim();
        paintSugg();
      } catch (e) { /* suggestions are a nice-to-have */ }
    }, 220);
  }
  // Enter: the top suggestion if there is one, otherwise Scryfall's best guess
  function lookupEnter(v) {
    const fresh = look.suggFor === v ? look.sugg : []; // ignore suggestions for what was typed earlier
    const exact = fresh.find((n) => n.toLowerCase() === v.toLowerCase());
    findCard(exact || fresh[0] || v);
  }

  // Players still in the game (life, poison and commander damage all count). Never empty.
  function alivePlayers() {
    const alive = state.players.filter((p) => !lethal(p));
    return alive.length ? alive : state.players;
  }
  const needsCrowd = (min) => !isCoop() && alivePlayers().length < min;
  const crowdMin = (e) => e.minPlayers || (e.status && STATUSES[e.status] && STATUSES[e.status].minPlayers) || (e.autoStatus && STATUSES[e.autoStatus] && STATUSES[e.autoStatus].minPlayers) || 0;

  // Down to two players: effects that need a crowd (pacts, votes, the Alpha Wolf…) end, and stop rolling
  function checkHeadsUp() {
    if (state.phase !== 'game' || isCoop() || state.players.length < 3) return;
    const headsUp = alivePlayers().length <= 2;
    if (headsUp && !state.headsUp) {
      state.headsUp = true;
      const gone = state.statuses.filter((s) => (s.minPlayers || (STATUSES[s.key] && STATUSES[s.key].minPlayers) || 0) > 2);
      const names = gone.map((s) => statusDef(s).name);
      gone.forEach((s) => removeStatus(s.key));
      pushInfo('⚔️', 'Heads-up!', `Only ${alivePlayers().map((p) => p.name).join(' and ')} are left. `
        + `${names.length ? `Effects that need a crowd end now: ${names.join(', ')}. ` : ''}From here on, chaos only throws events that work one-on-one.`,
        { art: '!Duel for Dominance', color: 'R' });
    } else if (!headsUp && state.headsUp) {
      state.headsUp = false; // someone was brought back
    }
  }

  function eventPool(phase) {
    if (isPlain()) return [];
    const m = mode();
    const forced = m.startEvents || [];
    return EVENTS.filter((e) =>
      e.when.includes(phase) &&
      !isOff(e.id) &&
      !needsCrowd(crowdMin(e)) &&
      e.minLevel <= state.setup.level &&
      (!e.modes || e.modes.includes(m.id)) &&
      (!e.notIn || !e.notIn.includes(m.id)) &&
      !forced.includes(e.id) &&
      (e.action !== 'tap_it' || (phonesOn() && !state.queue.some((q) => q.action === 'tap_it'))) &&
      (!e.requires || hasStatus(e.requires)) &&
      // One-off effects (loans, bounties…) don't stack: wait until the last one is gone
      (!e.customStatus || !state.statuses.some((s) => s.key.startsWith(`${e.id}_`))) &&
      // Player-targeted one-off effects make no sense when everyone shares one life total
      (!e.customStatus || !mode().coop || e.coopOk) &&
      (e.id !== 'god_king' || !godKing()) &&
      (e.action !== 'weather' || !state.statuses.some((s) => s.wx === e.wx)) &&
      (e.action !== 'bomb' || !state.statuses.some((s) => s.bomb)) &&
      !(e.status && (m.statuses || []).includes(e.status)));
  }

  function fill(text, ctx) {
    return text.replace(/\{(\w+)\}/g, (m, k) => (ctx[k] !== undefined ? ctx[k] : m));
  }

  function giveChaosCard(p) {
    const card = CM.generateCard(state.setup.level);
    const rolls = EVENTS.filter((e) => e.action === 'roll' && e.minLevel <= state.setup.level && !isOff(e.id));
    if (!isCoop() && rolls.length && Math.random() < 0.2) { // one in five is a ROLL card: casting it makes the whole thing happen
      const e = pick(rolls);
      Object.assign(card, { type: 'Sorcery', subtype: 'Roll', color: 'R', cmc: 2, cost: ['1', 'R'], pt: '', glyph: '🎲', name: `Roll! ${e.name.replace(/^Roll for /, '')}`, text: `${e.text}\nAny d20 can break into a d100. Then something insane happens.`, flavor: 'The dice have opinions.', roll: e.id });
    }
    card.uid = nextId();
    p.chaos.push(card);
    return card;
  }

  function drawEvent(def, phase) {
    const ps = state.players;
    const live = alivePlayers(); // {player} and {player2} are always someone still in the game
    const p1 = pick(live);
    const p2 = pick(live.filter((p) => p !== p1)) || p1;
    const auto = isAuto();
    const ctx = {
      d4: rand(1, 4), d6: rand(1, 6), d20: rand(1, 20), player: p1.name, player2: p2.name,
      active: auto ? p1.name : current().name, accent: pick(CM.ACCENTS), keyword: pick(CM.FRUIT_KEYWORDS),
    };
    const st = def.status ? STATUSES[def.status] : null;
    // Hands-free: interactive events become "do it at the table" instructions
    const action = auto && INTERACTIVE.includes(def.action) ? null : (def.action || null);
    let text = fill((auto && def.autoText) || def.text || st.text, ctx);
    if (auto) text = text.replace(/\s*\(Applied\.\)/g, '');
    if (auto && def.status === 'ten_billion') text += ' Write down your current life total first!';
    const inst = {
      uid: nextId(), id: def.id, phase,
      name: def.name || st.name, icon: def.icon || st.icon,
      text, action, ctx, p1: p1.id, p2: p2.id, flavor: def.flavor || '',
    };
    if (def.status) inst.duration = addStatus(def.status);
    if (auto && def.autoStatus) inst.duration = addStatus(def.autoStatus);
    // Art theme for the alert banner
    const look = def.status && CM.EFFECT_LOOK[def.status];
    inst.art = def.art || CM.EVENT_ART[def.id] || (look && look[1]) || pick(GENERIC_ART);
    inst.color = (look && look[0]) || 'M';
    // Events can create their own one-off effect for the Board State (bounties, loans, heists…)
    if (def.customStatus) {
      const cs = def.customStatus;
      const rounds = cs.rounds ? rand(cs.rounds[0], cs.rounds[1]) + level().bonusRounds : null;
      state.statuses.push(Object.assign(timing(rounds), {
        key: `${def.id}_${nextId()}`,
        minPlayers: def.minPlayers || 0,
        custom: {
          name: fill(cs.name || def.name, ctx), icon: def.icon, text: fill(cs.text || def.text, ctx), flavor: def.flavor || '',
          onEnd: cs.onEnd ? fill(cs.onEnd, ctx) : '', art: inst.art, color: cs.color || 'M', subtype: cs.subtype || 'Event',
        },
      }));
      inst.duration = rounds;
    }
    // Events about a real card show that card (fetched from Scryfall by name)
    if (def.cardRef) { inst.cardRef = def.cardRef; loadCardRef(inst.uid, def.cardRef, def.tokens ? text : ''); }

    switch (action) {
      case 'roll': setupRoll(inst, def); break;
      case 'weather': setWeather(inst, def); break;
      case 'bomb': plantBomb(inst); break;
      case 'kaiju': inst.kaiju = { phase: 'load', bets: {} }; loadKaiju(inst.uid); break;
      case 'ballot':
      case 'whisper': {
        // With two or more phones linked to players, the vote happens in secret on the phones
        const voters = phonesOn() ? linkedPlayers() : [];
        if (voters.length >= 2 && !ui.ballot) {
          startBallot(action, voters);
          const who = voters.length < ps.length ? ` (Only players with a linked phone take part: ${voters.map((v) => v.player.name).join(', ')}.)` : '';
          inst.text = action === 'ballot'
            ? `📱 Check your phones! Vote in secret for one player. The player with the most votes takes 3 damage per vote, and everyone who voted for them takes 1. Results show up here when everyone has voted.${who}`
            : `📱 Check your phones! Secretly pick one player to ally with. Anyone who picks each other becomes allies for 2 rounds and draws a card. Pick someone who doesn't pick you back and you lose 2 life. Results show up here when everyone has picked.${who}`;
        }
        break;
      }
      case 'traitor':
        if (phonesOn() && assignTraitor()) {
          inst.text = '📱 Check your phone, and don\'t let anyone see it! One player with a linked phone is now the secret Traitor. If the Traitor deals the most damage this round, they reveal themselves and gain 15 life. When the round ends, the table votes on who the Traitor is: caught means they lose 15 life. A wrong guess costs whoever got the most votes 5 life.';
        }
        break;
      case 'planeswalk': {
        const curPlane = state.statuses.find((s) => s.key === 'plane');
        const choices = CM.PLANES.filter((p) => !curPlane || p.name !== curPlane.custom.name);
        const plane = pick(choices);
        if (curPlane) state.statuses.splice(state.statuses.indexOf(curPlane), 1);
        const planeRounds = rand(2, 4) + level().bonusRounds;
        state.statuses.unshift(Object.assign(timing(planeRounds), { key: 'plane', custom: { name: plane.name, icon: '🌌', text: plane.text, art: plane.art, color: plane.color, subtype: 'Plane',
          onEnd: 'The table drifts back to its home plane.' } }));
        inst.duration = planeRounds;
        inst.name = `Planeswalk! ${plane.name}`;
        inst.text = `The whole table planeswalks to ${plane.name}.\n${plane.text}`;
        inst.art = plane.art;
        inst.color = plane.color;
        break;
      }
      case 'teams': {
        const order = shuffle(ps);
        const teams = [];
        for (let i = 0; i < order.length; i += 2) teams.push(order.slice(i, i + 2));
        if (teams.length > 1 && teams[teams.length - 1].length === 1) teams[teams.length - 2].push(teams.pop()[0]); // odd one out joins a team of three
        const list = teams.map((tm) => tm.map((p) => p.name).join(' & ')).join(' · ');
        const old = state.statuses.findIndex((s) => s.key === 'teams');
        if (old >= 0) state.statuses.splice(old, 1);
        const teamRounds = rand(3, 5) + level().bonusRounds;
        inst.duration = teamRounds;
        state.statuses.unshift(Object.assign(timing(teamRounds), { key: 'teams', minPlayers: 3, custom: { name: 'Current Teams', icon: '👥', art: 'knight', color: 'G', subtype: 'Pact',
          onEnd: 'The teams break up. Everyone for themselves again!',
          text: `${list}\nTeammates can't attack each other, may block for each other, and win together if they're the last ones standing.` } }));
        inst.text = `New teams: ${list}. Teammates can't attack each other, may block for each other, and win together.`;
        break;
      }
      case 'classes': {
        const keys = Object.keys(ROLES);
        const siegeTank = mode().roles === 'siege' ? ps.find((p) => p.role === 'tank') : null;
        let tankTaken = !!siegeTank;
        shuffle(ps).forEach((p) => {
          if (p === siegeTank) return;
          p.role = pick(keys.filter((k) => !(ROLES[k].unique && tankTaken)));
          if (p.role === 'tank') tankTaken = true;
          p.life += ROLES[p.role].gain || 0;
        });
        const lines = ps.map((p) => `${p.name}: ${ROLES[p.role].icon} ${ROLES[p.role].name}. ${ROLES[p.role].text}`);
        const life = ps.filter((p) => p !== siegeTank && ROLES[p.role].gain)
          .map((p) => `${p.name} ${ROLES[p.role].gain > 0 ? 'gains' : 'loses'} ${Math.abs(ROLES[p.role].gain)}`).join(', ');
        const allGame = mode().roles === 'classes';
        const rounds = allGame ? null : rand(3, 5) + level().bonusRounds;
        const old = state.statuses.findIndex((s) => s.key === 'classes');
        if (old >= 0) state.statuses.splice(old, 1);
        state.statuses.unshift(Object.assign(timing(rounds), { key: 'classes', custom: { name: 'Classes', icon: '🎭', art: 'knight', color: 'M', subtype: 'Class',
          text: lines.join('\n'), onEnd: 'Class dismissed. Everyone is just a planeswalker again.' } }));
        inst.duration = rounds;
        inst.text = `Everyone gets a class${allGame ? ' for the whole game' : ' for a while'}! ${ps.map((p) => `${p.name}: ${ROLES[p.role].name}`).join(' · ')}.${life ? ` Life: ${life}.` : ''} Each class's powers are on the Board State and the player cards.`;
        break;
      }
      case 'god_king': {
        state.godKing = p1.id;
        const old = state.statuses.findIndex((s) => s.key === 'god_king');
        if (old >= 0) state.statuses.splice(old, 1);
        state.statuses.unshift({ key: 'god_king', left: null, custom: { name: `God-King ${p1.name}`, icon: '👑', art: 'god', color: 'W', subtype: 'Title',
          text: `${p1.name} is the God-King. Once each round, the God-King may declare a house rule (it replaces their last one). Every time chaos strikes, the God-King chooses which of three events happens.` } });
        break;
      }
      case 'tap_it':
        inst.arcade = { phase: 'queued', seed: rand(1, 2147483646), scores: {}, lobbyEnds: 0, playEnds: 0 };
        startHost();
        break;
      case 'idol_intro':
        inst.card = Object.assign({ uid: nextId() }, CM.FIXED_CARDS.cursed_idol);
        break;
      case 'chaos_draft':
        inst.draft = null;
        loadDraft(inst.uid, Math.min(8, Math.max(4, ps.length + 1)));
        break;
      case 'life_all':
        lifeHolders().forEach((h) => { h.life += def.amount; });
        break;
      case 'gift_one':
        inst.card = giveChaosCard(p1);
        break;
      case 'gift_all':
        ps.forEach((p) => giveChaosCard(p));
        inst.text += ' Open your Chaos Cards to see what you got.';
        break;
      case 'life_swap':
        [p1.life, p2.life] = [p2.life, p1.life];
        break;
      case 'wipe_roulette':
        inst.text += ctx.d6 === 1
          ? ' 💀 It\'s a 1. Destroy all creatures!'
          : ' 😮‍💨 Not a 1. Every creature survives… this time.';
        break;
      case 'horde_extra':
        state.horde.extra += ctx.d4;
        break;
      case 'alpha_vote':
      case 'pick_number':
      case 'name_game':
        break;
      case 'horde_mill':
        state.horde.deck = Math.max(0, state.horde.deck - ctx.d6);
        break;
      default:
        break;
    }
    state.queue.push(inst);
    log(`${inst.icon} <b>${esc(inst.name)}</b>: ${esc(inst.text)}`, 'event');
    return inst;
  }

  function pushInfo(icon, name, text, extra) {
    state.queue.push(Object.assign({ uid: nextId(), kind: 'info', icon, name, text }, extra || {}));
    log(`${icon} <b>${esc(name)}</b>: ${esc(text)}`, 'info');
  }

  const godKing = () => (state.godKing && hasStatus('god_king') ? playerById(state.godKing) : null);
  // Every chaos roll goes through here, so the God-King can choose instead of fate
  function rollChaos(phase) {
    const def = randomEvent(phase);
    if (!def) return null;
    const gk = godKing();
    if (!gk || def.id === 'god_king' || state.queue.some((q) => q.kind === 'choice')) return drawEvent(def, phase);
    const options = shuffle(eventPool(phase).filter((e) => e.id !== 'god_king' && e.action !== 'tap_it')).slice(0, 3).map((e) => e.id);
    const inst = { uid: nextId(), kind: 'choice', icon: '👑', name: `God-King ${gk.name} decides`, art: 'god', color: 'W',
      text: `Chaos is coming. ${gk.name}, choose which of these happens.`, options };
    state.queue.push(inst);
    log(`👑 <b>${esc(gk.name)}</b> is choosing the next chaos.`, 'event');
    return inst;
  }
  function godPick(id) {
    const head = state.queue[0];
    if (!head || head.kind !== 'choice') return;
    const chosen = head.options.includes(id) ? id : pick(head.options);
    const def = EVENTS.find((e) => e.id === chosen);
    state.queue.shift();
    if (def) {
      drawEvent(def, 'turn');
      state.queue.unshift(state.queue.pop()); // the chosen event shows right away
    }
    render();
  }
  function choiceLabel(id) {
    const e = EVENTS.find((x) => x.id === id);
    const st = e.status ? STATUSES[e.status] : null;
    const ctx = { player: 'a random player', player2: 'another player', active: 'a random player', d4: 'a d4', d6: 'a d6', d20: 'a d20', accent: 'pirate (or another random accent)', keyword: 'a random keyword' };
    const text = fill(`${e.autoText || e.text || st.text}${e.browse ? ` (${e.browse}.)` : ''}`, ctx).replace(/\s*\(Applied\.\)/g, '');
    return { name: e.name || st.name, icon: e.icon || st.icon, text: text.charAt(0).toUpperCase() + text.slice(1) };
  }

  function randomEvent(phase) {
    const pool = eventPool(phase);
    if (!pool.length) return null;
    // Events can carry a weight (default 1) to come up more often
    let r = Math.random() * pool.reduce((n, e) => n + (e.weight || 1), 0);
    for (const e of pool) { r -= e.weight || 1; if (r < 0) return e; }
    return pool[pool.length - 1];
  }

  /* -------------------------------------------------------------- game flow */
  function assignRoles(players) {
    const m = mode();
    if (m.roles === 'siege') {
      // The Tank is the whole point of Siege, so it's there from the start
      const tank = pick(players);
      players.forEach((p) => {
        if (p === tank) p.role = 'tank';
      });
    }
    // Everyone else gets a class only when the Choose Your Class event hits
    players.forEach((p) => { if (p.role && ROLES[p.role].life) p.life = ROLES[p.role].life; });
  }

  function startGame() {
    const s = state.setup;
    const names = s.names.map((n) => n.trim()).filter(Boolean);
    if (names.length < 2) { toast('Add at least two players.'); return; }
    const keep = s;
    const arcade = state.arcade; // phones stay connected from game to game
    state = fresh(keep);
    state.arcade = arcade;
    state.phase = 'game';
    const startLife = Math.max(1, Math.round(Number(s.baseLife))) || 40;
    state.players = names.map((name) => ({ id: nextId(), name, life: startLife, role: null, chaos: [], saved: null, alpha: false,
      counters: { poison: 0, energy: 0, experience: 0, rad: 0 }, cmdr: {} }));
    state.crowns = { monarch: null, initiative: null };
    const m = mode();
    if (m.coop) {
      state.team = { life: Number(s.teamLife) || 50, saved: null };
      state.horde = { deck: Number(s.hordeDeck) || 100, reveal: Number(s.hordeReveal) || 3, extra: 0, turns: 0 };
    }
    assignRoles(state.players);
    state.active = rand(0, state.players.length - 1);
    const plain = !!m.plain;
    log(`🎬 ${m.icon} <b>${esc(m.name)}</b>${plain ? '' : ` at Level ${s.level} (${level().name})`}. ${esc(current().name)} goes first.`, 'event');
    pushInfo('🎲', 'Who goes first?', `${current().name} goes first.${plain ? ' Press "Next turn" to pass the turn. Good luck, have fun.' : s.auto ? ' Just play Magic. This screen will shout when something happens.' : ''}`);
    if (plain) state.setup.view = 'table'; // a regular game is all about the life counter
    if (isAuto()) {
      const [a, b] = level().eventSecs;
      state.autoplay = {
        nextEventAt: Date.now() + rand(a, b) * 600, // the first event comes a little sooner
        nextHordeAt: m.coop ? Date.now() + CM.ROUND_SECS * 1000 : null,
        pausedAt: null,
        // Mode clocks (planeswalking, the curse, team reshuffles)
        timers: (m.timers || []).map((tm) => ({ event: tm.event, label: tm.label, secs: tm.secs, at: Date.now() + rand(tm.secs[0], tm.secs[1]) * 1000 })),
      };
      // Surprise Counterspell: a hidden clock from level 2 up, so it can catch a spell mid-cast
      if (s.level >= 2) {
        const secs = [Math.round(900 / s.level), Math.round(2400 / s.level)];
        state.autoplay.timers.push({ event: 'surprise_counter', label: null, secs, at: Date.now() + rand(secs[0], secs[1]) * 1000 });
      }
    }
    unlockAudio();
    keepAwake();
    if (state.arcade) state.arcade.roster.forEach((r) => { const pl = CMNet.bestMatch(r.name, state.players, (p) => p.name); r.playerId = pl ? pl.id : null; });
    startHost();

    (m.statuses || []).forEach((k) => addStatus(k));
    (m.startEvents || []).forEach((id) => {
      const def = EVENTS.find((e) => e.id === id);
      if (def) drawEvent(def, 'start');
    });
    if (s.startEvents && !plain) {
      shuffle(eventPool('start')).slice(0, level().startEvents).forEach((def) => drawEvent(def, 'start'));
    }
    if (s.wild && !plain) scheduleWild();
    const tank = state.players.find((p) => p.role === 'tank');
    if (tank) pushInfo('🛡️', 'The Tank', `${tank.name} is the Tank with 100 life. ${ROLES.tank.text}`);
    render();
  }

  function hordeTurn() {
    const h = state.horde;
    h.turns += 1;
    const n = h.reveal + h.extra;
    h.extra = 0;
    if (isAuto()) {
      pushInfo('👺', 'The Horde attacks!', `When the current turn ends, the Horde takes its turn: reveal the top ${n} cards of the Horde deck and cast them all for free. Then every Horde creature that's been around since its last turn attacks.`);
      return;
    }
    const flipped = Math.min(n, h.deck);
    h.deck -= flipped;
    const text = flipped > 0
      ? `The Horde reveals the top ${flipped} card${flipped === 1 ? '' : 's'} of its deck and casts them all (no mana needed). Its tokens and creatures that have been around since last turn attack. ${h.deck} card${h.deck === 1 ? '' : 's'} left.`
      : 'The Horde deck is empty! Destroy every remaining Horde creature to win.';
    pushInfo('👺', `Horde turn ${h.turns}`, text);
  }

  function nextTurn() {
    if (state.queue.length) { toast('Resolve the current event first.'); return; }
    const ps = state.players;
    const alive = ps.filter((p) => !lethal(p)); // out of life, 10 poison or 21 commander damage
    const aliveCount = isCoop() ? ps.length : Math.max(1, alive.length);

    // Advance to the next player who is still alive (in co-op everyone stays in)
    const dir = hasStatus('reverse_order') ? -1 : 1;
    let idx = state.active;
    for (let i = 0; i < ps.length; i++) {
      idx = (idx + dir + ps.length) % ps.length;
      if (isCoop() || !lethal(ps[idx]) || alive.length === 0) break;
    }
    state.turnInRound += 1;
    if (state.turnInRound >= aliveCount) {
      state.turnInRound = 0;
      if (isCoop()) hordeTurn();
      state.round += 1;
      tickStatuses();
      log(`🔁 Round ${state.round} begins.`, 'round');
      // Mode clocks in Manual mode tick by rounds
      (mode().timers || []).forEach((tm) => {
        if ((state.round - 1) % tm.rounds === 0) {
          const def = EVENTS.find((e) => e.id === tm.event);
          if (def) drawEvent(def, 'turn');
        }
      });
      const alpha = ps.find((p) => p.alpha);
      if (alpha) pushInfo('🐺', 'The Alpha Wolf hunts', `New round: ${alpha.name} may take control of one other player's turn this round.`);
    }
    state.active = idx;
    state.turn += 1;
    const cur = current();
    log(`▶️ Turn ${state.turn}: <b>${esc(cur.name)}</b>`, 'turn');
    untapAll(cur.id);

    if (hasStatus('dice_upkeep')) {
      const r = rand(1, 6);
      (isCoop() ? state.team : cur).life -= r;
      pushInfo('🎲', 'Gambler\'s Upkeep', `${cur.name} rolled a ${r}: draw ${r} card${r === 1 ? '' : 's'}. ${r} damage applied${isCoop() ? ' to the team' : ''}.`);
    }
    if (isPlain()) { render(); return; }
    if (Math.random() < level().chaosCardChance) {
      const card = giveChaosCard(cur);
      pushInfo('🃏', 'Chaos Gift', `${cur.name} receives a Chaos Card.`, { card });
    }
    if (Math.random() < level().eventChance) {
      rollChaos('turn');
    }
    render();
    turnReminder(cur);
  }

  /* ------------------------------------------------------------ interactive */
  function curInst() { return state.queue[0]; }

  function applyPicks() {
    const inst = curInst();
    const lines = [];
    let teamTotal = 0;
    state.players.forEach((p) => {
      const n = Math.max(0, parseInt(ui.picks[p.id], 10) || 0);
      if (isCoop()) teamTotal += n; else p.life -= n;
      lines.push(`${p.name} picked ${n}: draw ${n}, take ${n}`);
    });
    if (isCoop()) { state.team.life -= teamTotal; lines.push(`Team took ${teamTotal} damage total`); }
    inst.result = lines.join('\n');
    inst.done = true;
    ui.picks = {};
    log(`🔢 ${esc(lines.join(' · '))}`, 'event');
    render();
  }

  function revealVotes() {
    const inst = curInst();
    const tally = {};
    Object.values(ui.votes).forEach((id) => { if (id) tally[id] = (tally[id] || 0) + 1; });
    let ids = Object.keys(tally);
    let winner;
    let note = '';
    if (!ids.length) {
      winner = pick(state.players);
      note = ' (Nobody voted, so the dice picked.)';
    } else {
      const max = Math.max(...Object.values(tally));
      ids = ids.filter((id) => tally[id] === max);
      winner = playerById(Number(pick(ids)));
      if (ids.length > 1) note = ' (Tie broken by a dice roll.)';
    }
    state.players.forEach((p) => { p.alpha = p === winner; });
    addStatus('alpha_wolf');
    inst.result = `🐺 ${winner.name} is the Alpha Wolf${tally[winner.id] ? ` with ${tally[winner.id]} vote${tally[winner.id] === 1 ? '' : 's'}` : ''}!${note}`;
    inst.done = true;
    ui.votes = {};
    log(esc(inst.result), 'event');
    render();
  }

  function ngStart() {
    const inst = curInst();
    const ps = state.players;
    const order = [];
    for (let i = 0; i < ps.length; i++) order.push(ps[(state.active + i) % ps.length].id);
    inst.game = { order, alive: order.slice(), idx: 0, counts: {}, secs: level().nameGameSecs };
    order.forEach((id) => { inst.game.counts[id] = 0; });
    ui.ngDeadline = Date.now() + inst.game.secs * 1000;
    render();
  }
  function ngHit() {
    const g = curInst().game;
    const id = g.alive[g.idx];
    g.counts[id] += 1;
    g.idx = (g.idx + 1) % g.alive.length;
    ui.ngDeadline = Date.now() + g.secs * 1000;
    render();
  }
  function ngMiss() {
    const inst = curInst();
    const g = inst.game;
    g.alive.splice(g.idx, 1);
    if (g.alive.length <= 1) {
      const winner = playerById(g.alive[0]);
      inst.done = true;
      inst.result = winner
        ? `🏆 ${winner.name} wins with ${g.counts[winner.id]} card${g.counts[winner.id] === 1 ? '' : 's'} named! Search your library for any card, put it into your hand, then shuffle.`
        : 'Nobody wins. Impressive, honestly.';
      log(esc(inst.result), 'event');
      stopTimer();
    } else {
      if (g.idx >= g.alive.length) g.idx = 0;
      ui.ngDeadline = Date.now() + g.secs * 1000;
    }
    render();
  }
  function stopTimer() { if (ui.ngTimer) { clearInterval(ui.ngTimer); ui.ngTimer = null; } }
  function syncTimer() {
    const inst = curInst();
    const running = inst && inst.action === 'name_game' && inst.game && !inst.done;
    if (!running) { stopTimer(); return; }
    if (!ui.ngDeadline) ui.ngDeadline = Date.now() + inst.game.secs * 1000;
    if (ui.ngTimer) return;
    ui.ngTimer = setInterval(() => {
      const left = Math.max(0, ui.ngDeadline - Date.now());
      const el = document.getElementById('ng-timer');
      if (el) {
        el.textContent = Math.ceil(left / 1000);
        el.classList.toggle('urgent', left < 3000);
      }
      if (left <= 0) ngMiss();
    }, 150);
  }

  /* ------------------------------------------------------ Scryfall wild cards
     A real random card is fetched ahead of time and armed on a real-time countdown.
     When the timer hits, it interrupts at instant speed and applies to every player. */
  const SCRYFALL = 'https://api.scryfall.com/cards/random?q=';
  const SCRY_BASE = 'game:paper -is:funny -is:digital -t:basic -is:token -t:conspiracy -t:attraction -t:contraption -t:dungeon -t:plane -t:phenomenon -t:scheme -t:vanguard -t:stickers -t:emblem';
  // Optional: set window.CHAOSMAGIC_AI_URL (see README) to a serverless endpoint that explains weird cards
  const AI_URL = window.CHAOSMAGIC_AI_URL || '';

  function toCard(c) {
    const faces = c.card_faces || [];
    const imgs = c.image_uris || (faces[0] && faces[0].image_uris) || {};
    const text = c.oracle_text != null
      ? c.oracle_text
      : faces.map((f) => `${f.name}: ${f.oracle_text || ''}`).join('\n\n');
    const card = {
      source: 'scryfall', name: c.name, type: c.type_line || (faces[0] && faces[0].type_line) || '',
      text, img: imgs.normal || imgs.large || '', art: imgs.art_crop || '', uri: c.scryfall_uri, artist: c.artist || '',
      pt: c.power != null ? `${c.power}/${c.toughness}` : faces[0] && faces[0].power != null ? `${faces[0].power}/${faces[0].toughness}` : '', dfc: faces.length > 1, mv: c.cmc, loyalty: c.loyalty || (faces[0] && faces[0].loyalty) || '',
    };
    if (card.img) { const im = new Image(); im.src = card.img; } // warm the cache so it pops instantly
    return card;
  }

  async function fetchScryfallCard(spellsOnly) {
    const legal = state.setup.cmdrLegal ? ' f:commander' : '';
    const q = `${SCRY_BASE}${legal}${spellsOnly ? ' (t:instant or t:sorcery)' : ''} ${level().wildCap}`.trim();
    const res = await fetch(SCRYFALL + encodeURIComponent(q), { headers: { Accept: 'application/json' } });
    if (!res.ok) throw new Error(`Scryfall ${res.status}`);
    return toCard(await res.json());
  }

  // Scryfall asks for a short gap between requests, so every call goes through this queue
  let scryChain = Promise.resolve();
  function scryQueued(fn) {
    const run = scryChain.then(fn, fn);
    scryChain = run.then(() => new Promise((r) => setTimeout(r, 120)), () => new Promise((r) => setTimeout(r, 120)));
    return run;
  }

  // Events about a specific real card (Black Lotus, Muraganda Raceway…) show that card
  // tokens: the event's text, if it leaves everyone with a token copy that has to be tracked
  function loadCardRef(uid, name, tokens) {
    const game = state;
    scryQueued(async () => {
      const res = await fetch(`https://api.scryfall.com/cards/named?exact=${encodeURIComponent(name)}`, { headers: { Accept: 'application/json' } });
      if (!res.ok) throw new Error('not found');
      return toCard(await res.json());
    }).then((card) => {
      if (state !== game) return; // a new game started while this was loading
      const inst = state.queue.find((q) => q.uid === uid);
      if (inst) inst.refCard = card;
      if (tokens) putOnBoard(card, tokens);
      if (inst || tokens) render();
    }).catch(() => { /* the text still explains it */ });
  }

  // Chaos Draft: a pack of real random cards for the table to draft
  function loadDraft(uid, n) {
    const picks = [];
    let chain = Promise.resolve();
    for (let i = 0; i < n; i++) {
      chain = chain.then(() => scryQueued(() => fetchScryfallCard())).then((c) => { picks.push(c); }, () => { picks.push(fallbackWildCard()); });
    }
    chain.then(() => {
      const inst = state.queue.find((q) => q.uid === uid);
      if (inst) { inst.draft = picks; render(); }
    });
  }

  /* --------------------------------------------- art for ChaosMagic effect cards
     Each effect has an art theme (an art tag that Scryfall's community tagged). We pull a real piece
     of Magic art for it once per session and credit the artist on the card. */
  const GENERIC_ART = ['magic', 'portal', 'storm', 'explosion', 'wizard', 'spell', 'lightning', 'dragon'];
  // Art picks are cached for a day so a game night makes only a handful of Scryfall requests
  const ART_KEY = `chaosmagic.arts.${new Date().toISOString().slice(0, 10)}`;
  const arts = (() => {
    try {
      Object.keys(localStorage).forEach((k) => { if (k.startsWith('chaosmagic.arts.') && k !== ART_KEY) localStorage.removeItem(k); });
      const saved = JSON.parse(localStorage.getItem(ART_KEY)) || {};
      Object.keys(saved).forEach((k) => { if (!saved[k].img) delete saved[k]; }); // retry earlier misses
      return saved;
    } catch (e) { return {}; }
  })();
  const artPending = {};
  function artStyle(tag) {
    const a = tag && arts[tag];
    return a && a.img ? `style="background-image:url('${esc(a.img)}')"` : '';
  }
  function artCredit(tag) {
    const a = tag && arts[tag];
    return a && a.artist ? `Illus. ${esc(a.artist)}` : '';
  }
  function needArt(tag) {
    if (!tag || arts[tag] || artPending[tag]) return;
    artPending[tag] = true;
    const get = (q) => scryQueued(async () => {
      const res = await fetch(SCRYFALL + encodeURIComponent(q), { headers: { Accept: 'application/json' } });
      if (!res.ok) throw new Error(String(res.status));
      return res.json();
    });
    // "!Card Name" = that exact card's art; anything else is a Scryfall art tag (art:dragon…)
    // (Secret Lair and crossover printings are skipped so the art stays in Magic's own style)
    const exact = tag.startsWith('!') ? `!"${tag.slice(1).replace(/"/g, '')}" unique:art game:paper -set:sld -is:universesbeyond -is:funny` : null;
    get(exact || `art:${tag} unique:art game:paper -is:funny`)
      .catch(() => get('unique:art game:paper -is:funny is:hires (t:land or t:legendary)'))
      .then((c) => {
        const face = c.image_uris ? c : (c.card_faces || [])[0] || {};
        const img = (c.image_uris || face.image_uris || {}).art_crop;
        if (!img) throw new Error('no art');
        arts[tag] = { img, artist: c.artist || '', name: c.name };
        try { localStorage.setItem(ART_KEY, JSON.stringify(arts)); } catch (e) { /* full */ }
        // Paint every card waiting on this art without a full re-render
        document.querySelectorAll(`[data-art="${tag}"]`).forEach((el) => { el.style.backgroundImage = `url('${img}')`; el.classList.add('has-art'); });
        document.querySelectorAll(`[data-art-credit="${tag}"]`).forEach((el) => { el.textContent = `Illus. ${c.artist || ''}`; });
      })
      .catch(() => { arts[tag] = { img: '', artist: '' }; setTimeout(() => { if (arts[tag] && !arts[tag].img) delete arts[tag]; }, 120000); })
      .finally(() => { delete artPending[tag]; });
  }
  function requestVisibleArt() {
    document.querySelectorAll('[data-art]').forEach((el) => needArt(el.dataset.art));
  }

  function fallbackWildCard() {
    const g = CM.generateCard(state.setup.level);
    return { source: 'chaos', name: g.name, type: g.type + (g.subtype ? ` — ${g.subtype}` : ''), text: g.text, gen: g, pt: g.pt || '' };
  }

  function scheduleWild() {
    const [a, b] = level().wildSecs;
    state.wild = { at: Date.now() + rand(a, b) * 1000, pausedLeft: null, card: null };
    const w = state.wild;
    fetchScryfallCard(state.setup.wildStay === 'spells')
      .then((c) => { if (state.wild === w) { w.card = c; save(); } })
      .catch(() => { /* fetched again (or replaced by a Chaos Card) when it fires */ });
  }

  function judgeNotes(card, how, fx, some) {
    if (fx) {
      const list = fx.note ? [fx.note] : [];
      if (fx.usesText) list.push(`Where the text says "${card.name.split(' // ')[0]}" or "this creature", read it as the creature that has the ability. "When this enters" abilities don't trigger for creatures already on the battlefield.`);
      if (isCoop()) list.push('Co-op: damage and life gain go to the team\'s shared life total.');
      return list.concat('Anything that truly can\'t happen is skipped. Do the rest. If the table disagrees, majority vote wins.');
    }
    const t = `${card.type}\n${card.text}`.toLowerCase();
    const n = [];
    if (some) n.push('"You" means whoever got this card. "Opponent" means each other player.');
    else n.push('"You" means each player, each acting for themselves. "Opponent" means each other player' + (isCoop() ? ' (in co-op, the Horde).' : '.'));
    if (/\bx\b/.test(card.text.replace(/\{x\}/gi, ' x '))) n.push(`Any X is ${rand(1, 6) + state.setup.level - 1} (the app rolled it).`);
    if (t.includes('target')) n.push('Each player chooses their own targets. If a player has no legal target, their copy does nothing.');
    if (/enchant (creature|permanent|artifact|land|player)/.test(t)) n.push('Auras: each player attaches theirs to something it could legally enchant. If there\'s nothing legal, they don\'t get one.');
    if (t.includes('equip')) n.push('Equipment enters unattached. Each player may pay the equip cost normally later.');
    if (t.includes('commander') || t.includes('partner')) n.push('Commander text refers to each player\'s own commander. If you\'re not playing Commander, skip that part.');
    if (/monarch|initiative|venture|day|night|city's blessing|energy|experience|poison|rad counter|the ring/.test(t)) n.push('If it uses a mechanic your game hasn\'t touched yet, it starts now. Look it up and go.');
    if (card.dfc) n.push('Double-faced or split card: use the front face (or the first half) unless it says to transform.');
    if (t.includes('counter target spell')) n.push('If there\'s no spell on the stack right now, the copies have nothing to counter and fizzle.');
    if (how === 'token' && t.includes('legendary')) n.push('Legendary: the legend rule applies per player, so each player can keep their own copy.');
    if (how === 'emblem') n.push('Emblems can\'t be removed. Anything that says "sacrifice this" or "exile this" does nothing.');
    n.push('Anything that truly can\'t happen is skipped. Do the rest. If the table disagrees, majority vote wins.');
    return n;
  }

  // Double-faced and adventure cards: only the front half counts
  function frontOf(card) {
    const names = card.name.split(' // ');
    if (names.length < 2) return card;
    let text = card.text.split(`\n\n${names[1]}: `)[0];
    if (text.startsWith(`${names[0]}: `)) text = text.slice(names[0].length + 2);
    return Object.assign({}, card, { name: names[0], type: card.type.split(' // ')[0], text });
  }

  // A creature wild card never stays as a creature of its own: one of the effects in js/creatures.js happens instead
  function creatureEffect(card, rounds, cur) {
    const size = (card.pt || '').match(/^(\d+)\/([1-9]\d*)$/); // not for */* or 0 toughness
    const players = alivePlayers();
    const x = {
      name: card.name, text: card.text, mv: card.mv, size: !!size, p: size ? Number(size[1]) : 0, q: size ? Number(size[2]) : 0,
      abilities: CMCues.cuesFor(card).some((c) => c.k !== 'enter'),
      type: pick((card.type.split('—')[1] || '').trim().split(/\s+/)) || '',
      rounds, cur, players, level: state.setup.level, coop: isCoop(), all: isCoop() ? 'your team' : 'each player',
      any: (n) => shuffle(players.slice()).slice(0, n), d: (n) => rand(1, n),
    };
    const twist = CMCreatures.chooseTwist(x, ui.forceTwist);
    ui.forceTwist = null;
    if (twist && twist.before) twist.before(x);
    const e = CMCreatures.choose(x, state.wildRecent, ui.forceFx);
    ui.forceFx = null;
    state.wildRecent = [e.id, ...(state.wildRecent || [])].slice(0, 10); // no repeats for a while
    const r = e.make(x);
    if (twist && twist.after) twist.after(r, x);
    if (twist && twist.double) {
      const more = CMCreatures.chooseExtra(x, state.wildRecent);
      if (more) {
        state.wildRecent.unshift(more.id);
        r.text += `\n✌️ And then… ${more.icon} ${more.title} ${more.text}`;
        r.life = (r.life || []).concat(more.life || []);
        if (more.note) r.note = `${r.note ? `${r.note} ` : ''}${more.title}: ${more.note}`;
      }
    }
    (r.life || []).forEach((l) => changeLife(l.ids, l.n));
    return Object.assign(r, { id: e.id, tone: e.tone, icon: e.icon, title: e.title, twist: twist ? { icon: twist.icon, name: twist.name, tag: twist.tag } : null, usesText: !!r.board && r.cues !== false && !!card.text });
  }
  function changeLife(ids, n) {
    if (isCoop()) { state.team.life += n; noteDelta('team', n); return; }
    (ids === 'all' ? alivePlayers() : ids.map(playerById)).forEach((p) => { p.life += n; noteDelta(String(p.id), n); });
  }
  function endHit(s) { if (s.endHit) changeLife('all', -s.endHit); }
  function bossHit(key, d) {
    const s = state.statuses.find((x) => x.key === key);
    if (!s || !s.boss) return;
    s.boss.hp = Math.max(0, Math.min(s.boss.max, s.boss.hp + d));
    if (d < 0) ui.bossHitAt = Date.now();
    if (s.boss.hp > 0) {
      if (s.boss.rage || s.boss.hp > s.boss.max / 2) return;
      // Half dead and furious: the boss changes once
      const rage = pick(CMHappenings.RAGES);
      s.boss.rage = rage.title;
      if (rage.act) rage.act(showX(), s);
      if (rage.stays) s.custom.text += `\n🔥 ${rage.title}: ${rage.text}`;
      CMStage.flash('rage', 'ENRAGED!');
      pushInfo('🔥', `${s.custom.card} is enraged: ${rage.title}!`, `${rage.text}${rage.title === 'Tail Swipe' ? ' Life totals are already updated.' : ''}`);
      return;
    }
    CMStage.flash('win', 'Boss defeated!');
    state.statuses = state.statuses.filter((x) => x !== s);
    pushInfo('🏆', `${s.custom.card} is defeated!`, 'Whoever landed the last hit draws three cards.');
  }

  /* ------------------------------------------------------- the big shows (content in js/happenings.js)
     Roll events and kaiju battles play out inside their alert. Everything on screen is worked out from the saved
     start time, so a re-render or a page refresh in the middle picks up where it was. */
  const isShow = (inst) => !!inst && (inst.action === 'roll' || inst.action === 'kaiju');
  const ROLL_WAIT = 14; // Autopilot: seconds to read before the dice fly
  const BET_WAIT = 45;
  // What happenings can do to the game
  function showX() {
    const players = alivePlayers();
    return {
      players,
      any: (n) => shuffle(players.slice()).slice(0, n),
      others: (id) => players.filter((p) => p.id !== id),
      life: (id, n) => { if (n) changeLife([id], n); },
      all: (n) => changeLife('all', n),
      crown: (id) => { state.crowns = state.crowns || {}; state.crowns.monarch = id; },
      timed: (custom, rounds) => { state.statuses.push(Object.assign(timing(rounds), { key: `wild_${nextId()}`, custom })); },
      fire: (n, action) => {
        const calm = eventPool('turn').filter((e) => !['tap_it', 'roll', 'bomb', 'kaiju'].includes(e.action) && e.id !== 'god_king');
        const wanted = action ? eventPool('turn').filter((e) => e.action === action) : calm;
        shuffle((wanted.length ? wanted : calm).slice()).slice(0, n).forEach((e) => drawEvent(e, 'turn'));
      },
    };
  }

  function setupRoll(inst, def) {
    const r = CMHappenings.ROLLS.find((x) => x.id === def.roll);
    const made = r.setup ? r.setup(showX()) : {};
    if (made.text) inst.text = made.text;
    inst.color = r.color;
    inst.roll = { id: r.id, phase: 'ready', bands: made.bands || r.bands || null, data: made.data || null, who: made.who || alivePlayers().map((p) => p.id), items: null, startedAt: 0, endAt: 0 };
  }
  const rollBreak = () => Math.min(0.3, breakoutChance() * 1.5); // roll events crack open more often than plain rolls
  function startRoll(inst) {
    const g = inst.roll;
    if (g.phase !== 'ready') return;
    let end = 0;
    g.items = g.who.map(playerById).filter(Boolean).map((p, i) => {
      const it = { id: p.id, name: p.name, value: rand(1, 20), land: 1300 + i * 280 };
      if ((dice.forceBreak && i === 0) || Math.random() < rollBreak()) it.broke = typeof dice.forceBreak === 'number' && i === 0 ? dice.forceBreak : rand(1, 100);
      end = Math.max(end, it.land + (it.broke ? 2900 : 0));
      return it;
    });
    dice.forceBreak = false;
    g.phase = 'rolling';
    g.startedAt = Date.now();
    g.endAt = g.startedAt + end + 700;
    hush();
    unlockAudio();
    render();
  }
  function finishRoll(inst) {
    const g = inst.roll;
    const r = CMHappenings.ROLLS.find((x) => x.id === g.id);
    const x = showX();
    const before = state.players.map((p) => p.life).join();
    g.phase = 'done';
    inst.done = true;
    inst.doneAt = Date.now();
    g.items.forEach((i) => { i.v = i.broke || i.value; });
    const lines = [];
    if (g.bands) {
      g.items.filter((i) => !i.broke).forEach((i) => {
        const b = g.bands.find((n) => i.v <= n[0]);
        if (b[2]) x.life(i.id, b[2]);
        lines.push({ id: i.id, text: b[1] });
      });
    } else r.rank(g.items, x, g.data).forEach((l) => lines.push(l));
    const broke = g.items.filter((i) => i.broke);
    broke.forEach((i) => {
      const p = playerById(i.id);
      const e = CMHappenings.insaneFor(i.broke);
      const text = e.text(p);
      if (e.act) e.act(x, p);
      lines.push({ hot: true, title: `${p.name} rolled ${i.broke} on a d100: ${e.title}`, text });
    });
    if (broke.length) CMStage.flash('insane', CMHappenings.insaneFor(broke[0].broke).title);
    const touched = before !== state.players.map((p) => p.life).join();
    g.lines = lines;
    g.touched = touched;
    const say = lines.map((l) => (l.hot ? `${l.title}! ${l.text}` : l.id ? `${playerById(l.id).name} ${l.text}.` : l.text)).join(' ');
    inst.result = say;
    log(`🎲 <b>${esc(inst.name)}</b> (${g.items.map((i) => `${esc(i.name)} ${i.broke ? `d100: ${i.broke}` : i.value}`).join(', ')}): ${esc(say)}`, 'event');
    announce({ kind: broke.length ? 'wild' : 'info', icon: '🎲', name: 'The dice have spoken', text: `${say}${touched ? ' Life totals are already updated.' : ''}` });
    render();
  }
  // Where one die is in its little drama right now
  function dieStage(it, t) {
    if (t < it.land) return { k: 'roll', n: rand(1, 20) };
    if (!it.broke || t < it.land + 350) return { k: 'land', n: it.value };
    if (t < it.land + 1200) return { k: 'break', n: it.value };
    if (t < it.land + 2700) return { k: 'roll100', n: rand(1, 100) };
    return { k: 'land100', n: it.broke };
  }
  function renderRoll(inst) {
    const g = inst.roll;
    const t = g.phase === 'ready' ? -1 : g.phase === 'done' ? 1e9 : Date.now() - g.startedAt;
    const people = g.items || g.who.map(playerById).filter(Boolean).map((p) => ({ id: p.id, name: p.name }));
    const cells = people.map((it, i) => {
      const s = t < 0 ? { k: 'wait', n: '?' } : dieStage(it, t);
      const hundred = s.k.endsWith('100');
      const line = g.phase === 'done' && g.lines.filter((l) => l.id === it.id).map((l) => l.text).join(', and ');
      return `<div class="rr ${s.k}" data-rr="${i}" data-k="${s.k}"><div class="rr-die">${polyHtml(hundred ? 100 : 20, s.n, '')}</div><b>${esc(it.name)}</b>${line ? `<span>${esc(line)}</span>` : ''}</div>`;
    }).join('');
    const bands = g.bands && g.phase === 'ready' ? `<ul class="rr-bands">${g.bands.map((b, i) => {
      const from = i ? g.bands[i - 1][0] + 1 : 1;
      return `<li><b>${from === b[0] ? from : `${from}–${b[0]}`}</b><span>${esc(b[1])}</span></li>`;
    }).join('')}</ul>` : '';
    const extra = g.phase === 'done' ? g.lines.filter((l) => !l.id).map((l) => `<div class="rr-line ${l.hot ? 'hot' : ''}">${l.title ? `<b>🌀 ${esc(l.title)}</b>` : ''}${esc(l.text)}</div>`).join('') : '';
    return `${bands}<div class="rr-felt ${people.length > 4 ? 'many' : ''}">${cells}</div>${extra}
      ${g.touched ? '<p class="hint">Life totals are already updated.</p>' : ''}
      ${g.phase === 'ready' ? `<p class="dice-note">🌀 Each d20 has a ${Math.round(rollBreak() * 100)}% chance to break into a d100, and then something insane happens.</p>` : ''}`;
  }
  function paintRoll(inst) {
    const g = inst.roll;
    const t = Date.now() - g.startedAt;
    g.items.forEach((it, i) => {
      const el = document.querySelector(`[data-rr="${i}"]`);
      if (!el) return;
      const s = dieStage(it, t);
      if (el.dataset.k !== s.k) {
        if (s.k === 'roll100') el.querySelector('.rr-die').innerHTML = polyHtml(100, s.n, '');
        el.dataset.k = s.k;
        el.className = `rr ${s.k}`;
        if (s.k === 'land' || s.k === 'land100') clack(0.5);
        if (s.k === 'break') { rumble(); CMStage.flash('crack', ''); }
      }
      const num = el.querySelector('.poly-num');
      if (num) num.textContent = s.n;
    });
    if (Date.now() >= g.endAt) finishRoll(inst);
  }

  function setWeather(inst, def) {
    const w = CMHappenings.WEATHER.find((x) => x.kind === def.wx);
    const rounds = rand(1, 2) + level().bonusRounds;
    state.statuses = state.statuses.filter((s) => !s.wx);
    state.statuses.unshift(Object.assign(timing(rounds), { key: `weather_${nextId()}`, wx: w.kind, custom: { name: w.name, icon: w.icon, text: w.text, art: w.art, color: w.color, subtype: 'Weather', onEnd: w.end } }));
    inst.duration = rounds;
    inst.color = w.color;
    inst.text = `The weather turns. ${w.text}`;
  }

  function plantBomb(inst) {
    const rounds = isAuto() ? 1 : rand(1, 2);
    state.statuses.unshift(Object.assign(timing(rounds), { key: `bomb_${nextId()}`, bomb: true, custom: { name: 'Time Bomb', icon: '💣', art: inst.art, color: 'R', subtype: 'Bomb',
      text: 'Nobody knows what\'s inside. When the timer runs out, it goes off.\nAnyone may cut a wire: it might defuse it (you draw two cards), do nothing, or set it off.' } }));
    inst.duration = rounds;
  }
  function explodeBomb(s) {
    state.statuses = state.statuses.filter((x) => x !== s);
    const at = state.queue.length;
    const text = pick(CMHappenings.BOMBS).go(showX());
    pushInfo('💥', 'BOOM!', text);
    state.queue.splice(at, 0, state.queue.pop()); // the blast comes before whatever it set off
    CMStage.flash('boom', 'BOOM!');
    rumble();
  }
  function cutWire(key) {
    const s = state.statuses.find((x) => x.key === key && x.bomb);
    if (!s) return;
    const r = rand(1, 3);
    if (r === 1) {
      state.statuses = state.statuses.filter((x) => x !== s);
      CMStage.flash('win', 'Defused!');
      pushInfo('✂️', 'Defused!', 'It stops ticking. Whoever cut the wire draws two cards and gets to brag about it.');
    } else if (r === 2) toast('✂️ <b>Snip.</b><br>Nothing happens. It\'s still ticking…');
    else explodeBomb(s);
  }

  /* kaiju battles */
  function loadKaiju(uid) {
    const game = state;
    const q = `${SCRY_BASE} t:creature pow>=5 tou>=4`;
    const spare = [{ name: 'Grumblethor the Unwashed', type: 'Creature', text: '', img: '', pt: '7/7' }, { name: 'Sir Stompsalot', type: 'Creature', text: '', img: '', pt: '6/8' }];
    const get = (not, tries) => scryQueued(async () => {
      const res = await fetch(SCRYFALL + encodeURIComponent(q), { headers: { Accept: 'application/json' } });
      if (!res.ok) throw new Error(String(res.status));
      return toCard(await res.json());
    }).then((c) => (((not && c.name === not.name) || !/^\d+\/\d+$/.test(c.pt)) && tries > 0 ? get(not, tries - 1) : c)).catch(() => spare.find((c) => !not || c.name !== not.name));
    get(null, 2).then((a) => get(a, 2).then((b) => {
      if (state !== game) return;
      const inst = state.queue.find((x) => x.uid === uid);
      if (!inst) return;
      const side = (c) => { const [p, t] = c.pt.split('/').map((n) => parseInt(n, 10) || 5); return { name: c.name, img: c.img, p, t, hp: 15 + t * 2 }; };
      const k = inst.kaiju;
      k.a = side(a);
      k.b = side(b);
      let wins = 0;
      for (let i = 0; i < 400; i++) if (kaijuFight(k.a, k.b).winner === 'a') wins += 1;
      k.odds = wins / 400;
      k.phase = 'bet';
      k.readyAt = Date.now();
      render();
    }));
  }
  function kaijuFight(a, b) {
    const hp = { a: a.hp, b: b.hp };
    const hits = [];
    let who = Math.random() < 0.5 ? 'a' : 'b';
    while (hp.a > 0 && hp.b > 0) {
      const foe = who === 'a' ? 'b' : 'a';
      const luck = Math.random();
      const n = luck < 0.12 ? 0 : (Math.min(14, (who === 'a' ? a : b).p) + rand(0, 6)) * (luck > 0.87 ? 2 : 1);
      hp[foe] = Math.max(0, hp[foe] - n);
      hits.push({ who, n, crit: luck > 0.87, a: hp.a, b: hp.b });
      who = foe;
    }
    return { hits, winner: hp.a > 0 ? 'a' : 'b' };
  }
  const kaijuPays = (k, on) => ((on === 'a' ? k.odds : 1 - k.odds) < 0.35 ? 2 : 1);
  const KSTEP = 850;
  const KLEAD = 900;
  function startKaiju(inst) {
    const k = inst.kaiju;
    if (k.phase !== 'bet') return;
    Object.assign(k, kaijuFight(k.a, k.b), { phase: 'fight', startedAt: Date.now() });
    ui.kaijuHit = -1;
    hush();
    unlockAudio();
    render();
  }
  function finishKaiju(inst) {
    const k = inst.kaiju;
    k.phase = 'done';
    inst.done = true;
    inst.doneAt = Date.now();
    const win = k[k.winner];
    const won = [];
    const lost = [];
    Object.keys(k.bets).forEach((id) => {
      const p = playerById(Number(id));
      const bet = k.bets[id];
      if (!p) return;
      const n = bet.on === k.winner ? bet.n * kaijuPays(k, bet.on) : -bet.n;
      changeLife([p.id], n);
      (n > 0 ? won : lost).push(`${p.name} ${n > 0 ? `gains ${n}` : `loses ${-n}`}`);
    });
    inst.result = `${win.name} wins the battle! ${won.concat(lost).length ? `${won.concat(lost).join(', ')}. Life totals are already updated.` : 'Nobody bet, so it was just beautiful violence.'}`;
    log(`🦖 <b>Kaiju Battle</b>: ${esc(inst.result)}`, 'event');
    CMStage.flash('win', `${win.name} wins!`);
    announce({ kind: 'info', icon: '🏆', name: 'Kaiju battle over', text: inst.result });
    render();
  }
  function renderKaiju(inst) {
    const k = inst.kaiju;
    if (k.phase === 'load') return '<div class="kj"><div class="ref-loading">The ground is shaking…</div></div>';
    const shown = k.phase === 'bet' ? -1 : k.phase === 'done' ? k.hits.length - 1 : Math.min(k.hits.length, Math.floor((Date.now() - k.startedAt - KLEAD) / KSTEP) + 1) - 1;
    const hp = (s) => (shown >= 0 ? k.hits[shown][s] : k[s].hp);
    const side = (s) => {
      const f = k[s];
      const pays = kaijuPays(k, s);
      return `<div class="kj-side ${s} ${k.phase === 'done' ? (k.winner === s ? 'won' : 'ko') : ''}" data-kj="${s}">
        <div class="kj-art">${f.img ? `<img src="${esc(f.img)}" alt="">` : '<span>🦖</span>'}</div>
        <b>${esc(f.name)}</b><small>${f.p}/${f.t}${k.phase === 'bet' ? ` · ${Math.round((s === 'a' ? k.odds : 1 - k.odds) * 100)}% to win${pays > 1 ? ' · <em>pays double</em>' : ''}` : ''}</small>
        <div class="boss-bar"><i style="width:${((hp(s) / f.hp) * 100).toFixed(1)}%"></i><b>${hp(s)} / ${f.hp}</b></div></div>`;
    };
    const bets = k.phase === 'bet' ? `<ul class="kj-bets">${alivePlayers().map((p) => {
      const bet = k.bets[p.id] || {};
      const btn = (attr, on, label) => `<button class="small ${on ? 'primary' : 'ghost'}" data-action="bet" data-id="${p.id}" ${attr} aria-pressed="${!!on}">${label}</button>`;
      return `<li><b>${esc(p.name)}</b><span>${btn('data-on="a"', bet.on === 'a', '◀ Left')}${btn('data-on="b"', bet.on === 'b', 'Right ▶')}</span><span>${[2, 5, 10].map((n) => btn(`data-n="${n}"`, bet.n === n, `${n} ♥`)).join('')}</span></li>`;
    }).join('')}</ul>` : k.phase === 'done' ? `<div class="result">${esc(inst.result)}</div>` : '';
    return `<div class="kj">${side('a')}<div class="kj-vs">VS</div>${side('b')}</div>${bets}`;
  }
  function paintKaiju(inst) {
    const k = inst.kaiju;
    const i = Math.floor((Date.now() - k.startedAt - KLEAD) / KSTEP);
    if (i >= 0 && i < k.hits.length && i !== ui.kaijuHit) {
      ui.kaijuHit = i;
      const h = k.hits[i];
      ['a', 'b'].forEach((s) => {
        const el = document.querySelector(`[data-kj="${s}"]`);
        if (!el) return;
        el.querySelector('.boss-bar i').style.width = `${((h[s] / k[s].hp) * 100).toFixed(1)}%`;
        el.querySelector('.boss-bar b').textContent = `${h[s]} / ${k[s].hp}`;
        el.classList.remove('lunge', 'ouch');
        void el.offsetWidth;
        el.classList.add(h.who === s ? 'lunge' : 'ouch');
        if (h.who !== s) el.insertAdjacentHTML('beforeend', `<span class="kj-dmg ${h.crit ? 'crit' : ''}">${h.n ? `${h.crit ? 'CRIT ' : ''}−${h.n}` : 'Miss!'}</span>`);
      });
      document.querySelectorAll('.kj-dmg').forEach((el, n, all) => { if (n < all.length - 2) el.remove(); });
      clack(h.n ? 0.6 : 0.15);
      if (h.crit) rumble();
    }
    if (i > k.hits.length) finishKaiju(inst);
  }

  function showFoot(inst) {
    if (inst.done) return arcadeFoot(inst);
    const g = inst.roll || inst.kaiju;
    if (g.phase !== 'ready' && g.phase !== 'bet') return '';
    return `<div class="modal-foot"><button class="ghost small" data-action="resolve">Skip</button>
      <button class="cta" data-action="showGo">${inst.roll ? (g.who.length > 1 ? '🎲 Everyone rolls!' : '🎲 Roll!') : '🦖 Fight!'}</button></div>
      ${isAuto() ? `<p class="dice-note">Starts by itself in <span id="show-count">${showLeft(inst)}</span></p>` : ''}`;
  }
  function showLeft(inst) {
    const from = ui.alertUid === inst.uid ? Math.max(ui.alertStart, (inst.kaiju && inst.kaiju.readyAt) || 0) : Date.now();
    return mmss(from + (inst.roll ? ROLL_WAIT : BET_WAIT) * 1000 - clock());
  }
  function startShow(inst) { if (inst.roll) startRoll(inst); else if (inst.kaiju) startKaiju(inst); }
  // Runs many times a second, but does nothing unless a show is playing
  setInterval(() => {
    const head = state.phase === 'game' ? state.queue[0] : null;
    if (!isShow(head) || head.done) return;
    if (head.roll && head.roll.phase === 'rolling') paintRoll(head);
    if (head.kaiju && head.kaiju.phase === 'fight') paintKaiju(head);
  }, 70);

  // The board dresses up for whatever is going on: weather, a ticking bomb, a raid boss
  function syncStage() {
    const on = state.phase === 'game';
    const wx = on && state.statuses.find((s) => s.wx);
    const bomb = on && state.statuses.find((s) => s.bomb);
    const boss = on && state.statuses.find((s) => s.boss);
    CMStage.set({
      weather: wx ? wx.wx : '',
      bomb: !bomb ? '' : (bomb.until ? bomb.until - clock() < 45000 : bomb.left <= 1) ? 'fast' : 'slow',
      boss: !boss ? '' : boss.boss.rage ? 'rage' : 'on',
      motion: prefs.fx && !reduceMotion,
    });
  }
  function weatherBanner() {
    const s = state.statuses.find((x) => x.wx);
    return s ? `<button class="wx-banner" data-action="effectInfo" data-key="${esc(s.key)}"><span>${s.custom.icon}</span><b>${esc(s.custom.name)}</b><em>${symbols(s.custom.text)}</em><i ${s.until ? `data-until-status="${esc(s.key)}"` : ''}>${statusLeftLabel(s)}</i></button>` : '';
  }

  // Who gets a noncreature wild card? Usually everyone, but not always.
  function wildWho() {
    const ps = alivePlayers();
    const kind = ui.forceWho || pick(['all', 'all', 'all', 'all', 'all', 'lucky', 'underdog', 'snub', 'roll', 'roll']);
    if (kind === 'all' || isCoop() || ps.length < 2) return null;
    const one = (p, intro) => ({ ids: [p.id], names: p.name, intro });
    if (kind === 'lucky') { const p = pick(ps); return one(p, `🍀 Fate picks one lucky player: ${p.name}!`); }
    if (kind === 'underdog') { const p = ps.slice().sort((a, b) => a.life - b.life)[0]; return one(p, `🐕 This one goes to the player with the least life: ${p.name}.`); }
    if (kind === 'snub' && ps.length > 2) {
      const out = pick(ps);
      const rest = ps.filter((p) => p !== out);
      return { ids: rest.map((p) => p.id), names: rest.map((p) => p.name).join(', '), intro: `🙅 Everyone except ${out.name}, who draws a card instead.` };
    }
    let rolls;
    let hi;
    do { rolls = ps.map((p) => ({ p, r: rand(1, 20) })); hi = Math.max(...rolls.map((r) => r.r)); } while (rolls.filter((r) => r.r === hi).length > 1);
    const win = rolls.find((r) => r.r === hi).p;
    return one(win, `🎲 Roll-off! ${rolls.map((r) => `${r.p.name} ${r.r}`).join(', ')}. ${win.name} wins it.`);
  }

  function applyWild(full) {
    const card = frontOf(full);
    const t = card.type.toLowerCase();
    const cur = current().name;
    let rounds = rand(2, 3) + level().bonusRounds;
    const name = card.name;
    let how;
    let text;
    let fx = null; // what a creature does
    const who = t.includes('creature') ? null : wildWho(); // null: everyone
    if (t.includes('creature')) {
      fx = creatureEffect(card, rounds, cur);
      how = 'creature';
      text = fx.text;
      if (fx.rounds) rounds = fx.rounds + level().bonusRounds;
    } else if (t.includes('instant') || t.includes('sorcery')) {
      how = 'cast';
      text = who ? `Instant speed, right now! ${who.intro} ${who.names} ${who.ids.length > 1 ? 'each cast' : 'casts'} a copy of ${name} without paying its mana cost.`
        : `Instant speed, right now! Starting with ${cur} and going in turn order, every player casts a copy of ${name} without paying its mana cost.`;
    } else if (t.includes('land')) {
      how = 'token';
      text = `Every player creates an untapped token that's a copy of ${name}.`;
    } else if (t.includes('planeswalker')) {
      how = 'token';
      text = `Every player creates a token copy of ${name} and may activate one of its loyalty abilities right now, at instant speed.`;
    } else {
      // Auras and Equipment only make sense attached to something, so they're always token copies
      how = /aura|equipment/.test(t) ? 'token' : pick(['token', 'emblem']);
      text = how === 'token'
        ? `Every player creates a token that's a copy of ${name}.`
        : `For ${rounds} rounds, every player has an emblem with ${name}'s rules text. Read "this" as the emblem.\nEmblem text: ${card.text}`;
    }
    // Emblems are always for everyone
    if (how === 'token' && who) text = text.replace('Every player creates', () => `${who.intro} ${who.names} ${who.ids.length > 1 ? 'each create' : 'creates'}`);
    if (how === 'token' && state.setup.wildStay === 'timed') how = 'mercenary';
    if (how === 'mercenary') text += ` They're only here for a while: in ${rounds} rounds, everyone sacrifices them.`;
    const timed = how === 'emblem' || how === 'mercenary' || !!(fx && fx.board);
    let key = '';
    if (timed) {
      key = `wild_${nextId()}`;
      state.statuses.push(Object.assign(timing(rounds), fx && fx.boss ? { boss: { hp: fx.boss, max: fx.boss }, endHit: fx.endHit } : {}, {
        key,
        custom: {
          name: fx ? `${fx.title}: ${name}` : name, card: name, icon: fx ? fx.icon : '🃏', img: card.img || '', artUrl: card.art || '', artist: card.artist || '',
          color: 'M', subtype: fx ? { bad: 'Threat', good: 'Blessing', weird: 'Mutation' }[fx.tone] : how === 'emblem' ? 'Emblem' : 'Mercenaries',
          text: fx ? fx.board : text, cues: fx && fx.cues === false ? [] : CMCues.cuesFor(card),
          onEnd: how === 'mercenary' ? `Everyone sacrifices their copy of ${name}.` : fx ? fx.onEnd || '' : '',
        },
      }));
    }
    if (how === 'token' || how === 'mercenary') putOnBoard(card, text, key, who && { hold: who.ids });
    if (fx && fx.hold) putOnBoard(card, text, key, fx);
    return { how, text, fx, some: !!who && how !== 'emblem', rounds: timed ? rounds : undefined };
  }

  /* ------------------------------------------- wild cards in front of each player
     Nobody has the real card, so the app remembers it: who still has a copy, whether it's tapped, its counters,
     and what it does. Every screen (board state, table view, phones) draws from state.board. */
  const CUE_LABEL = {
    turn: ['⏰', 'Every turn'], trigger: ['👀', 'Watch for this'], use: ['👆', 'You can use this'],
    always: ['♾️', 'Always on'], enter: ['✨', 'Only when it arrived'],
  };
  // fx: not a card of its own, but something a creature the player chose has or turned into (js/creatures.js, hold)
  function putOnBoard(card, note, statusKey, fx) {
    const n = parseInt(card.loyalty, 10) || 0;
    state.board = state.board || [];
    state.board.unshift({
      uid: nextId(), name: card.name, type: card.type, pt: card.pt || '', img: card.img || '', art: card.art || '', text: card.text,
      note, statusKey: statusKey || '', grant: (fx && fx.holdNote) || '', cues: CMCues.cuesFor(card),
      have: Object.fromEntries(alivePlayers().filter((p) => !fx || fx.hold === 'all' || fx.hold.includes(p.id)).map((p) => [p.id, { tapped: false, n }])),
    });
  }
  const holders = (b) => state.players.filter((p) => b.have[p.id] && !lethal(p));
  const liveBoard = () => (state.board || []).filter((b) => holders(b).length);
  const heldBy = (p) => liveBoard().filter((b) => b.have[p.id]);
  // Temporary copies have a timer in state.statuses; the board card shows it, so it isn't listed twice
  const looseStatuses = () => state.statuses.filter((s) => !(state.board || []).some((b) => b.statusKey && b.statusKey === s.key));
  const whoHas = (ps) => (ps.length >= alivePlayers().length ? 'Everyone' : ps.map((p) => p.name).join(', '));

  function setPerm(uid, pid, act, d) {
    const b = (state.board || []).find((x) => x.uid === uid);
    const p = playerById(pid);
    if (!b || !p) return false;
    const mine = b.have[pid];
    if (act === 'back' && !mine) b.have[pid] = { tapped: false, n: 0 };
    else if (!mine) return false;
    else if (act === 'gone') delete b.have[pid];
    else if (act === 'tap') mine.tapped = !mine.tapped;
    else if (act === 'n') mine.n = Math.max(0, Math.min(999, mine.n + (Number(d) < 0 ? -1 : 1)));
    else return false;
    if (act === 'gone') log(`🪦 ${esc(p.name)} no longer has <b>${esc(b.name)}</b>.`, 'info');
    return true;
  }
  function untapAll(pid) { (state.board || []).forEach((b) => { if (b.have[pid]) b.have[pid].tapped = false; }); }
  // Cards nobody has any more leave the board (but not while their window is open, so a wrong tap can be undone)
  function pruneBoard() {
    const keep = (b) => Object.keys(b.have).length || (ui.modal === 'held' && ui.heldUid === b.uid);
    const gone = (state.board || []).filter((b) => !keep(b));
    if (!gone.length) return;
    state.board = state.board.filter(keep);
    gone.forEach((b) => { if (b.statusKey) state.statuses = state.statuses.filter((s) => s.key !== b.statusKey); });
  }

  function cueList(cues, cls) {
    return `<ul class="cues ${cls || ''}">${Object.keys(CUE_LABEL).map((k) => (cues || []).filter((c) => c.k === k)
      .map((c) => `<li class="cue-${k}"><b>${CUE_LABEL[k][0]} ${CUE_LABEL[k][1]}</b><span>${symbols(c.text)}</span></li>`).join('')).join('')}</ul>`;
  }
  // What's worth saying out loud: skips one-time arrivals and plain keywords like "Flying"
  function livelyCues(cues) {
    const live = (cues || []).filter((c) => c.k === 'turn' || c.k === 'trigger' || c.k === 'use');
    return live.length ? live : (cues || []).filter((c) => c.k === 'always' && c.text.length > 30);
  }

  // Manual mode knows whose turn it is, so it can name exactly what triggers now
  function turnReminder(cur) {
    if (isPlain()) return;
    const items = [];
    // A planeswalker is one reminder, not one per ability
    const due = (c, i, all) => c.k === 'turn' || (c.loyal && all.findIndex((x) => x.loyal) === i);
    const say = (c) => (c.loyal ? 'You may use one loyalty ability.' : c.text);
    liveBoard().forEach((b) => {
      const hs = holders(b);
      const others = hs.filter((p) => p !== cur);
      b.cues.filter(due).forEach((c) => {
        const who = [];
        if (hs.includes(cur) && !c.opp) who.push(cur);
        if (c.opp || c.each) who.push(...others);
        if (who.length) items.push({ who: who.map((p) => p.name).join(', '), name: b.name, text: say(c) });
      });
    });
    state.statuses.forEach((s) => {
      if (looseStatuses().includes(s) && s.custom) (s.custom.cues || []).filter(due).forEach((c) => items.push({ who: c.opp ? 'Everyone else' : c.each ? 'Everyone' : cur.name, name: s.custom.name, text: c.text }));
    });
    if (!items.length) return;
    toast(`⏰ <b>Don't forget</b>${items.slice(0, 4).map((i) => `<br><b class="t-sm">${esc(i.who)} · ${esc(i.name)}</b><br>${symbols(i.text)}`).join('')}${items.length > 4 ? `<br>…and ${items.length - 4} more` : ''}`, 9000);
    if (!state.queue.length) sayShort(`${cur.name}, don't forget ${[...new Set(items.map((i) => i.name))].slice(0, 4).join(', ')}.`);
  }

  // Autopilot doesn't know whose turn it is, so every few minutes it brings up one card that's still out there
  const NUDGE_SECS = 240;
  function nudge() {
    const items = liveBoard().map((b) => ({ who: whoHas(holders(b)), name: b.name, cues: livelyCues(b.cues) }))
      .concat(looseStatuses().filter((s) => s.custom && s.custom.cues).map((s) => ({ who: 'Everyone', name: s.custom.name, cues: livelyCues(s.custom.cues) })))
      .filter((i) => i.cues.length);
    if (!items.length) return;
    const a = state.autoplay;
    a.nudgeIdx = ((a.nudgeIdx == null ? -1 : a.nudgeIdx) + 1) % items.length;
    const it = items[a.nudgeIdx];
    toast(`🧠 <b>Still in play: ${esc(it.name)}</b><br><b class="t-sm">${esc(it.who)}</b><br>${it.cues.slice(0, 3).map((c) => `${CUE_LABEL[c.k][0]} ${symbols(c.text)}`).join('<br>')}`, 10000);
    sayShort(`Don't forget ${it.name}. ${speakable(it.cues[0].text)}`);
  }

  async function fireWild() {
    if (ui.wildFiring || state.phase !== 'game') return;
    ui.wildFiring = true;
    const pending = state.wild;
    let card = pending && pending.card;
    if (!card) {
      try { card = await fetchScryfallCard(state.setup.wildStay === 'spells'); } catch (e) {
        card = fallbackWildCard();
        toast('Couldn\'t reach Scryfall, so here\'s a homemade Chaos Card instead.');
      }
    }
    if (state.phase !== 'game') { ui.wildFiring = false; return; }
    const app = applyWild(card);
    const inst = {
      uid: nextId(), kind: 'wild', icon: app.fx ? app.fx.icon : '🃏', name: app.fx ? `${app.fx.title} ${app.fx.title.endsWith('!') ? '' : '· '}${card.name}` : `Wild Card: ${card.name}`,
      fx: app.fx ? { title: app.fx.title, icon: app.fx.icon, tone: app.fx.tone, twist: app.fx.twist } : null,
      text: app.text, wild: card, notes: judgeNotes(card, app.how, app.fx, app.some),
    };
    if (app.rounds !== undefined) inst.duration = app.rounds;
    // Instant speed: jump the queue, unless someone is in the middle of a mini-game
    const head = state.queue[0];
    if (head && (INTERACTIVE.includes(head.action) || isShow(head)) && !head.done) state.queue.splice(1, 0, inst);
    else state.queue.unshift(inst);
    log(`${app.fx ? app.fx.icon : '🃏'} <b>${app.fx ? esc(inst.name) : `Wild card: ${esc(card.name)}`}</b> (${esc(card.type)}). ${esc(app.text)}`, 'event');
    if (state.setup.wild) scheduleWild(); else state.wild = null;
    ui.wildFiring = false;
    render();
  }

  function wildLabel() {
    const w = state.wild;
    if (!w) return '';
    if (w.pausedLeft != null || isPaused()) return 'Paused';
    const left = Math.max(0, Math.ceil((w.at - Date.now()) / 1000));
    if (level().wildHidden && left > 10) return '??:??';
    return `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`;
  }

  // (wild cards fire from the master clock: see tick())

  // A random piece of real Magic art (via Scryfall) sets the mood behind the page, with artist credit
  // The art matches the theme's color, and each theme remembers its own piece for the session
  async function loadBackdropArt(fresh) {
    const bgEl = document.getElementById('bg-art');
    const creditEl = document.getElementById('art-credit');
    if (!prefs.bgArt) {
      if (bgEl) bgEl.classList.remove('on');
      if (creditEl) creditEl.innerHTML = '';
      return;
    }
    const t = theme();
    const KEY = `chaosmagic.art.${t.id}`;
    let art = null;
    if (!fresh) try { art = JSON.parse(sessionStorage.getItem(KEY)); } catch (e) { art = null; }
    if (!art) {
      try {
        const q = `game:paper unique:art is:hires -is:funny -t:token ${t.art}`;
        const res = await fetch(SCRYFALL + encodeURIComponent(q), { headers: { Accept: 'application/json' } });
        if (!res.ok) return;
        const c = await res.json();
        const face = c.image_uris ? c : (c.card_faces || [])[0] || {};
        const img = (c.image_uris || face.image_uris || {}).art_crop;
        if (!img) return;
        art = { img, name: c.name, artist: c.artist || '', uri: c.scryfall_uri };
        sessionStorage.setItem(KEY, JSON.stringify(art));
      } catch (e) { return; }
    }
    if (prefs.theme !== t.id) return; // the theme changed while this was loading
    const bg = bgEl;
    if (bg) {
      const im = new Image();
      im.onload = () => {
        if (prefs.theme !== t.id || !prefs.bgArt) return;
        // Fade the old art out, then the new one in
        bg.classList.remove('on');
        setTimeout(() => { bg.style.backgroundImage = `url("${art.img}")`; bg.classList.add('on'); }, bg.style.backgroundImage ? 700 : 0);
      };
      im.src = art.img;
    }
    const credit = document.getElementById('art-credit');
    if (credit) credit.innerHTML = `Background: <a href="${esc(art.uri)}" target="_blank" rel="noopener">${esc(art.name)}</a>${art.artist ? `, illustrated by ${esc(art.artist)}` : ''}, via Scryfall.`;
  }

  async function askAi(uid) {
    const inst = state.queue.find((q) => q.uid === uid);
    if (!inst || !AI_URL) return;
    inst.ai = '…thinking…';
    render();
    try {
      const res = await fetch(AI_URL, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ card: inst.wild, effect: inst.text, mode: mode().name, players: state.players.length }),
      });
      const data = await res.json();
      inst.ai = data.explanation || data.text || 'No explanation came back.';
    } catch (e) {
      inst.ai = 'The AI judge is unavailable right now. Use the judge\'s notes above.';
    }
    render();
  }

  /* ------------------------------------------------------------------ toast */
  let toastTimer = null;
  function toast(html, ms) {
    const t = $('#toast');
    t.innerHTML = html;
    t.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.classList.remove('show'), ms || 3200);
  }

  /* ------------------------------------------------------------- rendering */
  function msClass(sym) {
    const k = String(sym).toLowerCase().replace(/\//g, '');
    if (k === 't') return 'tap';
    if (k === 'q') return 'untap';
    return k;
  }
  const pip = (sym) => `<i class="ms ms-cost ms-shadow ms-${msClass(sym)}" title="{${esc(sym)}}"></i>`;
  function symbols(text) {
    return esc(text).replace(/\{([^}]+)\}/g, (m, k) => pip(k)).replace(/\n/g, '<br>');
  }
  const TYPE_ICON = { Instant: 'instant', Sorcery: 'sorcery', Creature: 'creature', Enchantment: 'enchantment', Artifact: 'artifact', Land: 'land', Planeswalker: 'planeswalker' };

  function renderCard(c, actions) {
    const icon = TYPE_ICON[c.type] || 'chaos';
    return `<div class="mcard f-${c.color.toLowerCase()}">
      <div class="mc-frame">
        <div class="mc-bar mc-title"><span class="mc-name">${esc(c.name)}</span><span class="mc-cost">${c.cost.map(pip).join('')}</span></div>
        <div class="mc-art"><i class="ms ms-${icon}"></i></div>
        <div class="mc-bar mc-type"><span>${esc(c.type)}${c.subtype ? ` — ${esc(c.subtype)}` : ''}</span><i class="ms ms-chaos mc-set r-${c.rarity}" title="${c.rarity}"></i></div>
        <div class="mc-text"><p>${symbols(c.text)}</p>${c.flavor ? `<p class="mc-flavor">${esc(c.flavor)}</p>` : ''}</div>
        <div class="mc-foot"><span>ChaosMagic · generated</span>${c.pt ? `<span class="mc-pt">${c.pt}</span>` : ''}</div>
      </div>
      ${actions || ''}
    </div>`;
  }

  function avgMinutes(range) { return Math.round((range[0] + range[1]) / 120); }

  function renderSetup() {
    const s = state.setup;
    const m = mode();
    const L = level();
    const modeCards = MODES.map((x) => `
      <button class="mode-card hue-${x.hue} ${x.id === s.mode ? 'on' : ''}" data-action="setMode" data-v="${x.id}" aria-pressed="${x.id === s.mode}">
        <i class="ms ${x.ms} mode-ms" aria-hidden="true"></i>
        <span class="mode-name">${esc(x.name)}</span>
        <span class="mode-tag">${esc(x.tagline)}</span>
      </button>`).join('');
    const levelCards = LEVELS.map((l) => `
      <button class="level-card lvl-${l.level} ${l.level === s.level ? 'on' : ''}" data-action="setLevel" data-v="${l.level}" aria-pressed="${l.level === s.level}">
        <i class="ms ms-${l.level} ms-cost level-pip" aria-hidden="true"></i>
        <span class="level-name">${l.name}</span>
        <span class="level-tag">${l.tagline}</span>
        <span class="level-stats">${s.auto ? `Chaos every ~${avgMinutes(l.eventSecs)} min` : `${Math.round(l.eventChance * 100)}% chance each turn`}</span>
      </button>`).join('');
    const names = s.names.map((n, i) => `
      <div class="name-row">
        <span class="seat">${i + 1}</span>
        <input type="text" maxlength="24" value="${esc(n)}" data-name="${i}" aria-label="Player ${i + 1} name">
        <button class="icon-btn" data-action="removePlayer" data-i="${i}" title="Remove player" aria-label="Remove ${esc(n)}" ${s.names.length <= 2 ? 'disabled' : ''}>✕</button>
      </div>`).join('');
    const baseLife = Number(s.baseLife);
    const presets = [20, 25, 30, 40];
    const lifeOpts = presets.map((v) => `<button class="pill ${baseLife === v ? 'on' : ''}" data-action="setLife" data-v="${v}">${v}</button>`).join('')
      + `<label class="pill custom-life ${presets.includes(baseLife) ? '' : 'on'}">Custom
          <input type="number" min="1" max="9999" inputmode="numeric" value="${esc(s.baseLife)}" data-setup="baseLife" aria-label="Custom starting life"></label>`;
    const run = (on, val, title, desc, icon) => `
      <button class="run-card ${on ? 'on' : ''}" data-action="setAuto" data-v="${val}" aria-pressed="${on}">
        <span class="run-icon">${icon}</span><span class="run-title">${title}</span><span class="run-desc">${desc}</span>
      </button>`;
    const coopFields = m.coop ? `
      <div class="field-grid">
        <label>Shared team life<input type="number" min="1" value="${s.teamLife}" data-setup="teamLife"></label>
        <label>Horde deck size<input type="number" min="1" value="${s.hordeDeck}" data-setup="hordeDeck"></label>
        <label>Cards the Horde flips each turn<input type="number" min="1" max="10" value="${s.hordeReveal}" data-setup="hordeReveal"></label>
      </div>
      <p class="hint">Build the Horde deck from goblins (or any tribe), burn spells and tokens. It takes a turn after everyone else each round.</p>`
      : `<div class="pills wrap">${lifeOpts}</div><p class="hint">40 is standard Commander, 20 is a regular game, 25 is Brawl. Roles can override this: the Tank has 100, the Assassin 20 and the Warrior 25.</p>`;
    const toggle = (key, label) => `<label class="toggle"><input type="checkbox" data-opt="${key}" ${s[key] ? 'checked' : ''}><span aria-hidden="true"></span>${label}</label>`;

    return `
    <section class="setup">
      <header class="hero">
        <div class="mana-row" aria-hidden="true">${['w', 'u', 'b', 'r', 'g'].map((c) => `<i class="ms ms-${c} ms-cost ms-shadow"></i>`).join('')}</div>
        <h1 class="title">Chaos<span>Magic</span></h1>
        <p class="tagline">Random events · Table-wide effects · Real cards from the multiverse</p>
        <p class="lede">Put this screen in the middle of the table and play Magic. When chaos strikes, it chimes, reads it out loud and tells everyone what just changed.</p>
        <button class="cta" data-action="start">${m.plain ? 'Start the game' : 'Unleash the chaos'}</button>
        <p class="hero-sub"><b>${esc(m.name)}</b>${m.plain ? '' : ` · Level ${s.level} ${L.name}`} · ${s.names.filter((n) => n.trim()).length} players${m.plain ? ` · ${esc(s.baseLife)} life` : ` · ${s.auto ? 'Autopilot' : 'Manual'}`}<br><span>Change anything below, or just hit the button.</span></p>
      </header>

      <div class="panel">
        <h2 class="sect"><span class="step">I</span> Game mode</h2>
        <div class="mode-grid">${modeCards}</div>
      </div>

      ${m.plain ? `<div class="panel plain-note">
        <h2 class="sect"><span class="step">II</span> No chaos</h2>
        <p class="hint">Regular Magic turns off everything random: no events, no wild cards, no Chaos Cards, no d100 breakouts. You get the full-screen table view with life, poison, commander damage, Monarch and Initiative, a turn tracker, and the dice tray.</p>
      </div>` : `<div class="panel">
        <h2 class="sect"><span class="step">II</span> Chaos level</h2>
        <div class="level-grid">${levelCards}</div>
      </div>`}

      <div class="panel" ${m.plain ? 'hidden' : ''}>
        <h2 class="sect"><span class="step">III</span> How it runs</h2>
        <div class="run-grid">
          ${run(s.auto, '1', 'Autopilot', 'One click to start. Events, effects and wild cards fire on timers. The screen chimes and reads each one out. You never have to touch it.', '⏱️')}
          ${run(!s.auto, '0', 'Manual', 'Press "Next turn" every turn. Events are rolled per turn, and the app tracks life totals and runs the mini-games.', '👆')}
        </div>
        <div class="toggles">
          ${toggle('sound', 'Chime when something happens')}
          ${toggle('speech', 'Read events out loud')}
          ${toggle('wild', 'Wild cards: real random cards from Scryfall hit the whole table (needs internet)')}
          ${toggle('cmdrLegal', 'Wild cards only pull Commander-legal cards')}
          ${toggle('nudge', 'Remind the table about wild cards that are still in play')}
          ${toggle('startEvents', 'Roll game-start events')}
          ${toggle('phones', 'Phone mini-games: players scan a QR code to join Tap It! rounds (needs internet)')}

        </div>
        <div class="voice-row">
          <label>When a wild card is a noncreature permanent
            <select data-setup="wildStay">
              ${[['stay', 'Copies stay until they\'re destroyed'], ['timed', 'Copies leave after a few rounds'], ['spells', 'Never: only instants and sorceries (no creatures either)']]
                .map(([v, label]) => `<option value="${v}" ${s.wildStay === v ? 'selected' : ''}>${label}</option>`).join('')}
            </select></label>
        </div>
        ${s.speech ? `<div class="voice-row">
          <label>Narrator voice
            <select data-setup="voice">
              <option value="">Default voice</option>
              ${voiceList().map((v) => `<option value="${esc(v.voiceURI)}" ${v.voiceURI === s.voice ? 'selected' : ''}>${esc(v.name)} (${esc(v.lang)})</option>`).join('')}
            </select></label>
          <label>Style
            <select data-setup="voiceStyle">
              ${Object.keys(VOICE_STYLES).map((k) => `<option value="${k}" ${k === s.voiceStyle ? 'selected' : ''}>${VOICE_STYLES[k].label}</option>`).join('')}
            </select></label>
          <button class="ghost small" data-action="testSound">🔊 Try it</button>
        </div>` : ''}
      </div>

      <div class="setup-cols">
        <div class="panel">
          <h2 class="sect"><span class="step">${m.plain ? 'III' : 'IV'}</span> Players <small>in turn order</small></h2>
          <div class="names">${names}</div>
          <button class="ghost" data-action="addPlayer" ${s.names.length >= 8 ? 'disabled' : ''}>+ Add player</button>
        </div>
        <div class="panel">
          <h2 class="sect"><span class="step">${m.plain ? 'IV' : 'V'}</span> ${m.coop ? 'The Horde' : 'Starting life'}</h2>
          ${coopFields}
        </div>
      </div>

      <div class="start-row">
        <button class="cta" data-action="start">${m.plain ? 'Start the game' : 'Unleash the chaos'}</button>
        <button class="ghost" data-action="rules">How it works</button>
        <button class="ghost" data-action="events">📚 Browse events${prefs.custom.length ? ` · ${prefs.custom.length} of yours` : ''}</button>
        <button class="ghost" data-action="lookup">🔎 Look up a card</button>
        <button class="ghost" data-action="settings">⚙️ Settings · <i class="ms ${theme().ms}" aria-hidden="true"></i> ${theme().name} theme</button>
      </div>
    </section>`;
  }

  function statusLeftLabel(s) {
    if (s.left === null) return 'All game';
    if (s.until) return mmss(s.until - clock());
    return `${s.left} round${s.left === 1 ? '' : 's'}`;
  }

  // Every effect on the Board State is drawn as a ChaosMagic card: real art, frame color, type line, timer
  function effectLook(s) {
    const d = statusDef(s);
    if (s.custom) return { color: d.color || 'M', art: d.art || '', artUrl: d.artUrl || '', artist: d.artist || '', subtype: d.subtype || 'Effect' };
    const l = CM.EFFECT_LOOK[s.key] || ['M', 'magic', 'Effect'];
    return { color: l[0], art: l[1], artUrl: '', artist: '', subtype: l[2] };
  }

  const bossBar = (s) => (s.boss ? `<div class="boss"><div class="boss-bar"><i style="width:${((s.boss.hp / s.boss.max) * 100).toFixed(1)}%"></i><b>${s.boss.hp} / ${s.boss.max} HP</b></div>
    <div class="boss-btns">${[-10, -5, -1, 1].map((d) => `<button data-action="bossHit" data-key="${esc(s.key)}" data-d="${d}" aria-label="Boss HP ${d}">${d > 0 ? '+' : ''}${d}</button>`).join('')}</div></div>` : '');
  const wireBtn = (s) => (s.bomb ? `<button class="wire" data-action="cutWire" data-key="${esc(s.key)}">✂️ Cut a wire</button>` : '');
  function renderEffects(compact) {
    const list = looseStatuses();
    if (!list.length) {
      return liveBoard().length ? '' : `<p class="empty">Nothing extra is in effect. Normal Magic rules… for now.</p>`;
    }
    return list.map((s) => {
      const d = statusDef(s);
      const lk = effectLook(s);
      const pct = s.until && s.total ? Math.max(0, Math.min(100, ((s.until - clock()) / s.total) * 100)) : 100;
      const artAttr = lk.artUrl
        ? `style="background-image:url('${esc(lk.artUrl)}')"`
        : `data-art="${esc(lk.art)}" ${artStyle(lk.art)}`;
      const credit = lk.artUrl ? (lk.artist ? `Illus. ${esc(lk.artist)}` : '') : artCredit(lk.art);
      return `<article data-hold="status:${esc(s.key)}" class="ecard ${s.bomb ? 'bomb-card' : ''} ${s.boss ? `boss-card ${s.boss.rage ? 'raging' : ''} ${Date.now() - (ui.bossHitAt || 0) < 300 ? 'hit' : ''}` : ''} c-${lk.color.toLowerCase()} ${compact ? 'compact' : ''} ${s.left === null ? 'permanent' : ''}">
        <div class="ec-frame">
          <div class="ec-title"><span class="ec-name">${esc(d.name)}</span><span class="ec-icon" aria-hidden="true">${d.icon}</span></div>
          <div class="ec-art ${lk.artUrl || (arts[lk.art] && arts[lk.art].img) ? 'has-art' : ''}" ${artAttr}>
            <i class="ms ms-chaos ec-art-fallback" aria-hidden="true"></i>
          </div>
          <div class="ec-type"><span>ChaosMagic — ${esc(lk.subtype)}</span><i class="ms ms-chaos" aria-hidden="true"></i></div>
          <div class="ec-text">${symbols(d.text)}${d.flavor ? `<i class="ec-flavor">“${esc(d.flavor)}”</i>` : ''}</div>
          ${bossBar(s)}${wireBtn(s)}
          ${kwChips(d.text)}
          <div class="ec-foot">
            <span class="ec-credit" ${lk.artUrl ? '' : `data-art-credit="${esc(lk.art)}"`}>${credit}</span>
            ${d.img ? `<button class="ec-view" data-action="statusInfo" data-key="${esc(s.key)}" title="Show the real card">🔍 Card</button>` : ''}
            <span class="ec-timer" ${s.until ? `data-until-status="${esc(s.key)}"` : ''}>${statusLeftLabel(s)}</span>
          </div>
          ${s.until && s.total ? `<div class="effect-bar"><i data-bar-status="${esc(s.key)}" style="width:${pct.toFixed(1)}%"></i></div>` : ''}
        </div>
        <button class="effect-x" data-action="removeStatus" data-key="${esc(s.key)}" title="End this effect now" aria-label="End ${esc(d.name)} now">✕</button>
      </article>`;
    }).join('');
  }
  // Wild cards still on the battlefield: the card, what to remember about it, and who still has one
  function renderBoardCards() {
    const list = liveBoard();
    if (!list.length) return '';
    return `<h3 class="board-sub">Wild cards on the battlefield <small>(hold a card to see it full screen, tap it to change who has it)</small></h3>
      <div class="board-cards">${list.map((b) => {
        const s = b.statusKey && state.statuses.find((x) => x.key === b.statusKey);
        return `<article class="board-card" data-hold="board:${b.uid}">
          <button class="bc-img" data-action="held" data-uid="${b.uid}" aria-label="Show ${esc(b.name)}">${b.img ? `<img src="${esc(b.img)}" alt="">` : '<i class="ms ms-chaos"></i>'}</button>
          <div class="bc-info">
            <b class="bc-name">${esc(b.name)}</b>
            ${b.grant ? `<small class="muted">${esc(b.grant)}</small>` : ''}
            ${cueList(b.cues.filter((c) => c.k !== 'enter'), 'small')}
            <div class="bc-who">${holders(b).map((p) => {
              const h = b.have[p.id];
              return `<button class="bc-chip ${h.tapped ? 'tapped' : ''}" data-action="held" data-uid="${b.uid}">${esc(p.name)}${h.n ? ` · ${h.n}` : ''}${h.tapped ? ' · tapped' : ''}</button>`;
            }).join('')}</div>
            ${s ? `<div class="bc-left">⌛ ${b.grant ? 'Ends' : 'Leaves'} in <span ${s.until ? `data-until-status="${esc(s.key)}"` : ''}>${statusLeftLabel(s)}</span></div>` : ''}
          </div>
          <button class="board-x" data-action="clearBoard" data-uid="${b.uid}" title="Everyone's copy is gone" aria-label="Remove every copy of ${esc(b.name)}">✕</button>
        </article>`;
      }).join('')}</div>`;
  }

  function renderHeldModal() {
    const b = (state.board || []).find((x) => x.uid === ui.heldUid);
    if (!b) { ui.modal = null; return ''; }
    const rows = state.players.filter((p) => b.have[p.id] || !lethal(p)).map((p) => {
      const h = b.have[p.id];
      const at = `data-action="perm" data-uid="${b.uid}" data-id="${p.id}"`;
      return `<li class="${h ? '' : 'gone'}"><b>${esc(p.name)}</b>${h && b.grant ? `<span class="muted">on their chosen creature</span><button class="ghost small" ${at} data-act="gone">🪦 Creature gone</button>` : h ? `
        <button class="small ${h.tapped ? 'primary' : 'ghost'}" ${at} data-act="tap">${h.tapped ? '💤 Tapped' : 'Tap'}</button>
        <span class="held-n"><button class="ghost small" ${at} data-act="n" data-d="-1" aria-label="One counter less">−</button><em title="Counters">${h.n}</em><button class="ghost small" ${at} data-act="n" data-d="1" aria-label="One counter more">+</button></span>
        <button class="ghost small" ${at} data-act="gone">🪦 Gone</button>`
        : `<span class="muted">doesn't have it</span><button class="ghost small" ${at} data-act="back">Give it back</button>`}</li>`;
    }).join('');
    return `<div class="backdrop" data-action="closeModal">
      <div class="modal wide wild-modal" role="dialog" aria-modal="true" aria-labelledby="held-title" data-stop>
        <div class="wild-layout">
          <div class="wild-visual">${b.img ? `<img class="wild-img" src="${esc(b.img)}" alt="${esc(b.name)}: ${esc(b.text)}">` : ''}</div>
          <div class="wild-info">
            <h2 id="held-title">${esc(b.name)}</h2>
            <p class="hint">${b.grant ? esc(b.grant) : `${esc(b.type)}${b.pt ? ` · ${esc(b.pt)}` : ''}`}</p>
            ${cueList(b.cues)}
            ${kwBox(`${b.type} ${b.text}`)}
            <h3>Who has one</h3>
            <ul class="held-list">${rows}</ul>
          </div>
        </div>
        <div class="modal-foot"><button class="cta" data-action="closeModal">Done</button></div>
      </div>
    </div>`;
  }

  function renderEffectModal() {
    const s = state.statuses.find((x) => x.key === ui.effectKey);
    if (!s) { ui.modal = null; return ''; }
    const d = statusDef(s);
    return `<div class="backdrop" data-action="closeModal">
      <div class="modal event-modal" role="dialog" aria-modal="true" aria-labelledby="eff-title" data-stop>
        <div class="kicker">In effect · <span ${s.until ? `data-until-status="${esc(s.key)}"` : ''}>${statusLeftLabel(s)}</span></div>
        <h2 id="eff-title">${d.icon} ${esc(d.name)}</h2>
        ${d.img ? `<div class="card-wrap"><img class="ref-img" src="${esc(d.img)}" alt=""></div>` : ''}
        <p class="ev-text">${symbols(d.text)}</p>
        ${bossBar(s)}${wireBtn(s)}
        ${kwBox(d.text)}
        <div class="modal-foot"><button class="ghost small" data-action="removeStatus" data-key="${esc(s.key)}">End this effect now</button><button class="cta" data-action="closeModal">Close</button></div>
      </div>
    </div>`;
  }

  // Table view: the wild cards in front of one player (or the whole team)
  function heldStrip(list, p) {
    if (!list.length) return '';
    const myTurn = p && !isAuto() && current() === p;
    return `<div class="tv-held">${list.map((b) => {
      const h = p ? b.have[p.id] : null;
      const due = myTurn && b.cues.some((c) => (c.k === 'turn' && !c.opp) || c.loyal);
      const icons = ['turn', 'trigger', 'use'].filter((k) => b.cues.some((c) => c.k === k)).map((k) => CUE_LABEL[k][0]).join('');
      return `<button class="tv-card ${h && h.tapped ? 'tapped' : ''} ${due ? 'due' : ''}" data-action="held" data-hold="board:${b.uid}" data-uid="${b.uid}" title="${esc(b.name)}: ${esc(b.text)}">
        ${b.art ? `<i style="background-image:url('${esc(b.art)}')"></i>` : ''}<span>${esc(b.name)}</span>${h && h.n ? `<b>${h.n}</b>` : ''}<em>${h && h.tapped ? '💤' : icons}</em></button>`;
    }).join('')}</div>`;
  }

  function lifeButtons(target) {
    return `<div class="life-btns">
      ${[-10, -5, -1].map((d) => `<button data-action="life" data-target="${target}" data-d="${d}">${d}</button>`).join('')}
      ${[1, 5, 10].map((d) => `<button data-action="life" data-target="${target}" data-d="${d}">+${d}</button>`).join('')}
    </div>`;
  }

  /* ----------------------------------------- life, poison, commander damage */
  const COUNTERS = [['poison', '☠️', 'Poison', 10], ['energy', '⚡', 'Energy'], ['experience', '📘', 'Experience'], ['rad', '☢️', 'Rad']];
  function lethal(p) {
    if (isCoop()) return '';
    if (p.life <= 0) return 'Out of life';
    if (((p.counters || {}).poison || 0) >= 10) return '10 poison counters';
    const hit = Object.keys(p.cmdr || {}).find((id) => p.cmdr[id] >= 21);
    if (hit) { const from = playerById(Number(hit)); return `21 commander damage from ${from ? from.name : 'one commander'}`; }
    return '';
  }
  function stepper(label, n, attrs, cls) {
    return `<div class="ctr ${n ? 'has' : ''} ${cls || ''}"><span>${label}</span>
      <button ${attrs} data-d="-1" aria-label="${esc(label)} minus one">−</button><b>${n}</b><button ${attrs} data-d="1" aria-label="${esc(label)} plus one">+</button></div>`;
  }
  function renderTrackers(p) {
    const c = p.counters || {};
    const cmdr = p.cmdr || {};
    const others = state.players.filter((o) => o !== p);
    const maxCmdr = Math.max(0, ...others.map((o) => cmdr[o.id] || 0));
    const open = ui.openTrack.has(p.id);
    return `<details class="trackers" data-track="${p.id}" ${open ? 'open' : ''}>
      <summary><span class="${(c.poison || 0) >= 7 ? 'warn' : ''}">☠️ ${c.poison || 0}</span><span class="${maxCmdr >= 15 ? 'warn' : ''}">⚔️ ${maxCmdr}</span>
        ${c.energy ? `<span>⚡ ${c.energy}</span>` : ''}${c.experience ? `<span>📘 ${c.experience}</span>` : ''}${c.rad ? `<span>☢️ ${c.rad}</span>` : ''}<em>Counters</em></summary>
      <div class="ctr-grid">
        ${COUNTERS.map(([k, icon, label, at]) => stepper(`${icon} ${label}${at ? ` <small>(${at} = out)</small>` : ''}`, c[k] || 0,
          `data-action="ctr" data-id="${p.id}" data-k="${k}"`, at && (c[k] || 0) >= at ? 'lethal' : '')).join('')}
      </div>
      <div class="ctr-sub">⚔️ Commander damage taken <small>(21 from one commander = out; it also comes off life)</small></div>
      <div class="ctr-grid">
        ${others.map((o) => stepper(`from ${esc(o.name)}`, cmdr[o.id] || 0, `data-action="cmdrDmg" data-id="${p.id}" data-from="${o.id}"`, (cmdr[o.id] || 0) >= 21 ? 'lethal' : '')).join('')}
      </div>
    </details>`;
  }
  function crownButtons(p) {
    const cr = state.crowns || {};
    return [['monarch', '👑 Monarch'], ['initiative', '🏰 Initiative']].map(([k, label]) =>
      `<button class="ghost small crown ${cr[k] === p.id ? 'on' : ''}" data-action="crown" data-k="${k}" data-id="${p.id}" title="${esc(CM.GLOSSARY[k])}">${label}</button>`).join('');
  }

  // Keyword reminders: chips on Board State cards, a box in alerts and wild cards
  function kwChips(text) {
    const ks = CM.keywordsIn(text);
    return ks.length ? `<div class="ec-kw">${ks.map((k) => `<button class="kw" data-action="kw" data-k="${esc(k)}" title="${esc(CM.GLOSSARY[k])}">📖 ${esc(k)}</button>`).join('')}</div>` : '';
  }
  function kwBox(text) {
    const ks = CM.keywordsIn(text);
    return ks.length ? `<div class="kw-box"><h3>📖 What these words mean</h3><dl>${ks.map((k) => `<dt>${esc(k[0].toUpperCase() + k.slice(1))}</dt><dd>${symbols(CM.GLOSSARY[k])}</dd>`).join('')}</dl></div>` : '';
  }

  function renderPlayer(p, i) {
    const auto = isAuto();
    const active = !auto && i === state.active;
    const out = lethal(p);
    const role = p.role ? ROLES[p.role] : null;
    const cr = state.crowns || {};
    return `<article class="player ${active ? 'active' : ''} ${out ? 'dead' : ''} ${p.role === 'tank' ? 'tank' : ''}">
      <header class="p-head">
        <span class="p-name">${esc(p.name)}</span>
        ${cr.monarch === p.id ? '<span class="tag crown-tag">👑 Monarch</span>' : ''}
        ${cr.initiative === p.id ? '<span class="tag crown-tag">🏰 Initiative</span>' : ''}
        ${p.alpha ? '<span class="tag alpha">🐺 Alpha</span>' : ''}
        ${active ? '<span class="tag turn">Their turn</span>' : ''}
      </header>
      ${role ? `<div class="role role-${p.role}"><b>${role.icon} ${role.name}</b><span>${esc(role.text)}</span></div>` : ''}
      ${!isCoop() ? `<div class="life ${p.life >= 1e9 ? 'huge' : ''}">${fmt(p.life)}</div>${lifeButtons(p.id)}${renderTrackers(p)}` : ''}
      ${out ? `<div class="dead-note">☠️ Out: ${esc(out)}. Adjust to bring them back.</div>` : ''}
      <div class="p-actions">
        ${!isCoop() ? crownButtons(p) : ''}
        ${isPlain() ? '' : `<button class="ghost small" data-action="chaosHand" data-id="${p.id}">🃏 Chaos Cards <b>${p.chaos.length}</b></button>`}
        ${!auto && !active ? `<button class="ghost small" data-action="setActive" data-i="${i}">Set turn</button>` : ''}
      </div>
    </article>`;
  }

  function renderCoopPanel() {
    const t = state.team;
    const h = state.horde;
    return `<section class="coop">
      <div class="panel team">
        <h2 class="sect">Team life</h2>
        <div class="life ${t.life >= 1e9 ? 'huge' : ''} ${t.life <= 0 ? 'lost' : ''}">${fmt(t.life)}</div>
        ${lifeButtons('team')}
        ${t.life <= 0 ? '<div class="dead-note">The Horde wins. Rematch?</div>' : ''}
      </div>
      <div class="panel horde">
        <h2 class="sect">The Horde</h2>
        <div class="horde-deck"><b>${h.deck}</b> cards left</div>
        <div class="muted">Flips ${h.reveal}${h.extra ? ` + ${h.extra} extra` : ''} next Horde turn</div>
        <div class="life-btns four">
          ${[-10, -5, -1].map((d) => `<button data-action="hordeDeck" data-d="${d}">Mill ${-d}</button>`).join('')}
          <button data-action="hordeDeck" data-d="1">+1</button>
        </div>
        ${h.deck <= 0 ? '<div class="win-note">Deck empty! Clear the Horde\'s board to win.</div>' : ''}
      </div>
    </section>`;
  }

  function topbar() {
    const L = level();
    const m = mode();
    return `<header class="topbar">
      <div class="title small">Chaos<span>Magic</span></div>
      <div class="meta">
        <span class="badge hue-${m.hue}"><i class="ms ${m.ms}" aria-hidden="true"></i> ${esc(m.name)}</span>
        ${isPlain() ? '' : `<span class="badge lvl-${L.level}"><i class="ms ms-${L.level} ms-cost" aria-hidden="true"></i> ${L.name}</span>`}
        ${!isAuto() ? `<span class="badge dim">Round ${state.round} · Turn ${state.turn}</span>` : ''}
        ${!isAuto() && state.wild ? `<button id="wild-pill" class="badge wild-pill" data-action="wildPause" title="Next wild card. Click to pause or resume.">🃏 Wild card <span id="wild-left">${wildLabel()}</span></button>` : ''}
      </div>
      <div class="top-actions">
        <button class="primary small" data-action="view" data-v="table" title="Full-screen life counter for the whole table">❤️ Table view</button>
        <button class="ghost small" data-action="dice">🎲 Dice</button>
        <button class="ghost small" data-action="lookup" title="Look up any card">🔎 Cards</button>
        ${isAuto() ? `<button class="ghost small" data-action="togglePause">${isPaused() ? '▶ Resume' : '⏸ Pause'}</button>` : ''}
        ${phonesButton()}
        ${isPlain() ? '' : '<button class="ghost small" data-action="events" title="Browse, switch off, fire or make your own events">📚 Events</button>'}
        <button class="ghost small" data-action="rules">Rules</button>
        <button class="ghost small" data-action="settings" title="Settings and themes" aria-label="Settings">⚙️</button>
        <button class="ghost small" data-action="newGame">New game</button>
      </div>
    </header>`;
  }

  function tankBanner() {
    const tank = state.players.find((p) => p.role === 'tank');
    return weatherBanner() + (tank ? `<div class="banner tank-banner">🛡️ <b>${esc(tank.name)}</b> is the Tank: their creatures get +5/+5, trample and first strike. Everyone else is one team against them.</div>` : '');
  }

  function eventLabel() {
    const a = state.autoplay;
    if (!a) return '';
    if (isPaused()) return 'Paused';
    const left = a.nextEventAt - Date.now();
    if (level().wildHidden && left > 10000) return '??:??';
    return mmss(left);
  }

  function renderAuto() {
    const a = state.autoplay;
    const timers = [
      `<div class="timer"><span class="t-label">Next chaos</span><span class="t-val" data-timer="event">${eventLabel()}</span></div>`,
      state.wild ? `<div class="timer gold"><span class="t-label">Next wild card</span><span class="t-val" data-timer="wild">${wildLabel()}</span></div>` : '',
      isCoop() && a && a.nextHordeAt ? `<div class="timer red"><span class="t-label">Horde attacks</span><span class="t-val" data-timer="horde">${mmss(a.nextHordeAt - clock())}</span></div>` : '',
      ...((a && a.timers) || []).map((tm, i) => (tm.label
        ? `<div class="timer green"><span class="t-label">${esc(tm.label)}</span><span class="t-val" data-timer="mode${i}">${mmss(tm.at - clock())}</span></div>` : '')),
    ].join('');
    const recent = state.log.filter((l) => l.kind === 'event' || l.kind === 'info' || l.kind === 'status').slice(0, 6);
    return `${topbar()}
      ${isPaused() ? '<div class="paused-banner">⏸ Paused. All timers are frozen. <button class="primary small" data-action="togglePause">Resume</button></div>' : ''}
      ${tankBanner()}
      <div class="auto-layout">
        <main class="board-state panel">
          <h2 class="sect">Board state <small>what's in effect right now · 🗳️ when in doubt, the table votes</small></h2>
          <section class="effects">${renderEffects()}</section>
          ${renderBoardCards()}
        </main>
        <aside class="auto-side">
          <section class="timers">${timers}</section>
          <section class="panel"><h2 class="sect">Players</h2><div class="roster">${state.players.map(renderPlayer).join('')}</div></section>
          <section class="panel"><h2 class="sect">What just happened</h2>
            <ol class="recent">${recent.map((l) => `<li>${l.text}</li>`).join('') || '<li class="muted">Nothing yet. Play some Magic.</li>'}</ol>
          </section>
        </aside>
      </div>
      <details class="manual-box">
        <summary>Manual controls (optional)</summary>
        <div class="btn-grid wide">
          <button data-action="forceEvent">⚡ Chaos event now</button>
          <button data-action="wildNow">🃏 Wild card now</button>
          ${phonesOn() ? '<button data-action="tapItNow">📱 Tap It! now</button>' : ''}
          <button data-action="rollNow">🎲 Roll event now</button>
          <button data-action="roll" data-sides="6">🎲 Roll d6</button>
          <button data-action="roll" data-sides="20">🎲 Roll d20</button>
          <button data-action="coin">🪙 Flip a coin</button>
          <button data-action="testSound">🔊 Test sound</button>
        </div>
      </details>`;
  }

  function renderManual() {
    const cur = current();
    const plain = isPlain();
    return `${topbar()}
      ${tankBanner()}
      ${plain ? '' : `<section class="panel board-state manual-board"><h2 class="sect">Board state <small>what's in effect right now · 🗳️ when in doubt, the table votes</small></h2><div class="effects compact">${renderEffects(true)}</div>${renderBoardCards()}</section>`}
      ${isCoop() ? renderCoopPanel() : ''}
      <main class="game">
        <section class="players">${state.players.map(renderPlayer).join('')}</section>
        <aside class="side">
          <div class="panel controls">
            <div class="turn-note">Now playing: <b>${esc(cur.name)}</b></div>
            <button class="cta full" data-action="nextTurn">Next turn ▸</button>
            <div class="btn-grid">
              ${plain ? '' : `<button data-action="forceEvent">⚡ Chaos event</button>
              <button data-action="nameGame">🗣️ Name-a-card</button>
              ${isCoop() ? '<button data-action="hordeNow">👺 Horde turn</button>' : '<button data-action="alphaVote">🐺 Alpha vote</button>'}
              <button data-action="wildNow">🃏 Wild card</button>
              ${phonesOn() ? '<button data-action="tapItNow">📱 Tap It!</button>' : ''}`}
              ${plain ? '' : '<button data-action="rollNow">🎲 Roll event</button>'}
              <button data-action="roll" data-sides="6">🎲 d6</button>
              <button data-action="roll" data-sides="20">🎲 d20</button>
              <button data-action="coin">🪙 Coin flip</button>
              <button data-action="testSound">🔊 Test sound</button>
            </div>
          </div>
          <div class="panel log">
            <h2 class="sect">${plain ? 'Game log' : 'Chaos log'}</h2>
            <ol>${state.log.map((l) => `<li class="log-${l.kind}"><span class="log-r">R${l.round}</span> ${l.text}</li>`).join('')}</ol>
          </div>
        </aside>
      </main>`;
  }

  const isTable = () => state.phase === 'game' && state.setup.view === 'table';
  function renderGame() { return isTable() ? renderTable() : isAuto() ? renderAuto() : renderManual(); }

  /* -------------------------------------------- full-screen table view (life counter) */
  // Seats sit around the screen: the bottom row faces the bottom edge, the top row is turned to face across the table.
  const SEAT_COLORS = ['var(--mr)', 'var(--mu)', 'var(--mg)', '#b27bff', 'var(--mw)', 'var(--mb)', '#f2a33a', '#3ec6c0'];

  // A running "-7" next to the life total, like a life-counter app; it clears a moment after the last tap
  function noteDelta(key, n) {
    if (!n) return;
    const now = Date.now();
    const d = ui.delta[key];
    ui.delta[key] = { n: (d && now - d.at < 2500 ? d.n : 0) + n, at: now };
    clearTimeout(ui.deltaTimer[key]);
    ui.deltaTimer[key] = setTimeout(() => {
      delete ui.delta[key];
      document.querySelectorAll(`[data-delta="${key}"]`).forEach((el) => el.classList.remove('on'));
    }, 2500);
  }
  function deltaBadge(key) {
    const d = ui.delta[key];
    return `<span class="tv-delta ${d ? 'on' : ''} ${d && d.n < 0 ? 'neg' : ''}" data-delta="${key}" aria-hidden="true">${d ? `${d.n > 0 ? '+' : ''}${d.n}` : ''}</span>`;
  }
  function tvLife(target, life, name) {
    return `<div class="tv-life">
        <button class="tv-tap minus" data-action="life" data-target="${target}" data-d="-1" aria-label="${esc(name)}: lose 1 life"><span>−</span></button>
        <button class="tv-tap plus" data-action="life" data-target="${target}" data-d="1" aria-label="${esc(name)}: gain 1 life"><span>+</span></button>
        <div class="tv-num">${deltaBadge(target)}<b class="${life >= 1e6 ? 'huge' : ''} ${life <= 0 ? 'low' : ''}">${fmt(life)}</b></div>
      </div>
      <div class="tv-five">
        ${[-10, -5].map((d) => `<button data-action="life" data-target="${target}" data-d="${d}">${d}</button>`).join('')}
        ${[5, 10].map((d) => `<button data-action="life" data-target="${target}" data-d="${d}">+${d}</button>`).join('')}
      </div>`;
  }
  function tableSeat(p, i, flipped) {
    const out = lethal(p);
    const c = p.counters || {};
    const cmdr = p.cmdr || {};
    const others = state.players.filter((o) => o !== p);
    const maxCmdr = Math.max(0, ...others.map((o) => cmdr[o.id] || 0));
    const open = ui.tableOpen.has(p.id);
    const cr = state.crowns || {};
    const role = p.role ? ROLES[p.role] : null;
    const active = !isAuto() && current() === p;
    const drawer = `<div class="tv-drawer">
        <div class="ctr-grid">
          ${COUNTERS.map(([k, icon, label, at]) => stepper(`${icon} ${label}${at ? ` <small>(${at} = out)</small>` : ''}`, c[k] || 0,
            `data-action="ctr" data-id="${p.id}" data-k="${k}"`, at && (c[k] || 0) >= at ? 'lethal' : '')).join('')}
        </div>
        <div class="ctr-sub">⚔️ Commander damage taken <small>(21 from one = out; also comes off life)</small></div>
        <div class="ctr-grid">
          ${others.map((o) => stepper(`from ${esc(o.name)}`, cmdr[o.id] || 0, `data-action="cmdrDmg" data-id="${p.id}" data-from="${o.id}"`, (cmdr[o.id] || 0) >= 21 ? 'lethal' : '')).join('')}
        </div>
        <div class="tv-crowns">${crownButtons(p)}</div>
      </div>`;
    return `<section class="tv-seat ${flipped ? 'flipped' : ''} ${out ? 'dead' : ''} ${active ? 'active' : ''}" style="--acc:${SEAT_COLORS[i % SEAT_COLORS.length]}">
      <div class="tv-inner">
        <header class="tv-head">
          <span class="tv-name">${esc(p.name)}</span>
          ${role ? `<span class="tv-tag">${role.icon} ${esc(role.name)}</span>` : ''}
          ${cr.monarch === p.id ? '<span class="tv-tag">👑</span>' : ''}
          ${cr.initiative === p.id ? '<span class="tv-tag">🏰</span>' : ''}
          ${active ? '<span class="tv-tag turn">Their turn</span>' : ''}
          ${open ? `<span class="tv-mini">❤️ ${fmt(p.life)}</span>` : ''}
        </header>
        ${open ? drawer : tvLife(p.id, p.life, p.name) + heldStrip(heldBy(p), p)}
        ${out && !open ? `<div class="tv-out">☠️ Out: ${esc(out)}</div>` : ''}
        <footer class="tv-foot">
          <span class="tv-chip ${(c.poison || 0) >= 7 ? 'warn' : ''}" title="Poison">☠️ ${c.poison || 0}</span>
          <span class="tv-chip ${maxCmdr >= 15 ? 'warn' : ''}" title="Most commander damage from one opponent">⚔️ ${maxCmdr}</span>
          ${c.energy ? `<span class="tv-chip">⚡ ${c.energy}</span>` : ''}${c.experience ? `<span class="tv-chip">📘 ${c.experience}</span>` : ''}${c.rad ? `<span class="tv-chip">☢️ ${c.rad}</span>` : ''}
          <button class="tv-more ${open ? 'on' : ''}" data-action="tvTrack" data-id="${p.id}">${open ? '✓ Done' : 'Poison · Cmdr dmg'}</button>
        </footer>
      </div>
    </section>`;
  }
  function teamSeat() {
    const t = state.team;
    const h = state.horde;
    return `<section class="tv-seat team" style="--acc:var(--mg)">
      <div class="tv-inner">
        <header class="tv-head"><span class="tv-name">Team life</span><span class="tv-tag">👺 Horde: ${h.deck} cards left</span></header>
        ${tvLife('team', t.life, 'Team')}
        ${heldStrip(liveBoard(), null)}
        ${t.life <= 0 ? '<div class="tv-out">The Horde wins. Rematch?</div>' : ''}
      </div>
    </section>`;
  }
  function renderTable() {
    const ps = state.players;
    const flip = state.setup.tableFlip !== false;
    let rows;
    if (isCoop()) {
      rows = `<div class="tv-row">${teamSeat()}</div>`;
    } else if (flip) {
      // Turn order runs around the table: along the bottom left to right, then back along the top right to left
      const nBottom = Math.ceil(ps.length / 2);
      const bottom = ps.slice(0, nBottom).map((p, i) => tableSeat(p, i, false));
      const top = ps.slice(nBottom).map((p, i) => tableSeat(p, nBottom + i, true)).reverse();
      rows = `<div class="tv-row">${top.join('')}</div>`;
      rows += `__BAR__<div class="tv-row">${bottom.join('')}</div>`;
    } else {
      rows = `<div class="tv-grid n${ps.length}">${ps.map((p, i) => tableSeat(p, i, false)).join('')}</div>`;
    }
    const loose = looseStatuses();
    const effects = loose.length;
    const ribbon = effects ? `<div class="tv-effects">${loose.map((s) => {
      const d = statusDef(s);
      return `<button class="tv-effect" data-hold="status:${esc(s.key)}" data-action="effectInfo" data-key="${esc(s.key)}" title="${esc(d.text)}">${d.icon} ${esc(d.name)}${s.boss ? ` · ${s.boss.hp} HP` : ''} <small ${s.until ? `data-until-status="${esc(s.key)}"` : ''}>${statusLeftLabel(s)}</small></button>`;
    }).join('')}</div>` : '';
    const bar = `${ribbon}<nav class="tv-bar">
      <button class="tv-btn" data-action="view" data-v="chaos" title="${isPlain() ? 'Player cards and the game log' : 'Back to the board state'}">${isPlain() ? '📋 Player cards' : `🌀 Board state${effects ? ` <b>${effects}</b>` : ''}`}</button>
      ${isAuto() ? `<span class="tv-timer">Next chaos <b data-timer="event">${eventLabel()}</b></span>` : `<button class="tv-btn primary" data-action="nextTurn">Next turn ▸</button>`}
      ${state.wild ? `<span class="tv-timer gold">🃏 <b data-timer="wild">${wildLabel()}</b></span>` : ''}
      <button class="tv-btn" data-action="dice">🎲 Dice</button>
      <button class="tv-btn" data-action="lookup">🔎 Cards</button>
      ${!isCoop() ? `<button class="tv-btn" data-action="tvFlip" title="Turn the top row to face across the table, or show everyone upright">${flip ? '⇅ Upright' : '⇅ Face the table'}</button>` : ''}
      ${isAuto() ? `<button class="tv-btn" data-action="togglePause">${isPaused() ? '▶ Resume' : '⏸ Pause'}</button>` : ''}
      <button class="tv-btn" data-action="settings" title="Settings and themes" aria-label="Settings">⚙️</button>
    </nav>`;
    const many = ps.length > 4 ? 'many' : '';
    return `<div class="tv ${many} ${isPaused() ? 'paused' : ''}">
      ${rows.includes('__BAR__') ? rows.replace('__BAR__', () => bar) : rows + bar}
    </div>`;
  }

  function renderWidget(inst) {
    if (inst.action === 'pick_number') {
      if (inst.done) return `<pre class="result">${esc(inst.result)}</pre>`;
      return `<div class="widget">
        <div class="pick-grid">${state.players.map((p) => `
          <label>${esc(p.name)}<input type="number" min="0" max="99" inputmode="numeric" data-pick="${p.id}" value="${esc(ui.picks[p.id] || '')}" placeholder="0"></label>`).join('')}
        </div>
        <button class="primary" data-action="applyPicks">Reveal and apply damage</button>
      </div>`;
    }
    if (inst.action === 'alpha_vote') {
      if (inst.done) return `<div class="result">${esc(inst.result)}</div>`;
      return `<div class="widget">
        <div class="vote-grid">${state.players.map((p) => `
          <label><span>${esc(p.name)} votes for</span>
            <select data-vote="${p.id}">
              <option value="">(no vote)</option>
              ${state.players.filter((o) => o !== p).map((o) => `<option value="${o.id}" ${String(ui.votes[p.id]) === String(o.id) ? 'selected' : ''}>${esc(o.name)}</option>`).join('')}
            </select></label>`).join('')}
        </div>
        <button class="primary" data-action="revealVotes">Reveal the votes</button>
      </div>`;
    }
    if (inst.action === 'name_game') {
      if (inst.done) return `<div class="result">${esc(inst.result)}</div>${renderNgScores(inst.game)}`;
      if (!inst.game) {
        return `<div class="widget"><p class="hint">Each player gets <b>${level().nameGameSecs} seconds</b> per name. The table judges: real cards only, no repeats. Stumped or out of time means you're out.</p>
          <button class="primary" data-action="ngStart">Start the showdown</button></div>`;
      }
      const g = inst.game;
      const who = playerById(g.alive[g.idx]);
      const secsLeft = Math.max(0, Math.ceil(((ui.ngDeadline || Date.now() + g.secs * 1000) - Date.now()) / 1000));
      return `<div class="widget ng">
        <div class="ng-now">Name a card, <b>${esc(who.name)}</b>!</div>
        <div class="ng-timer" id="ng-timer">${secsLeft}</div>
        <div class="btn-row">
          <button class="primary" data-action="ngHit">✔ Named one</button>
          <button class="danger" data-action="ngMiss">✖ Stumped</button>
        </div>
        ${renderNgScores(g)}
      </div>`;
    }
    return '';
  }

  function renderNgScores(g) {
    if (!g) return '';
    return `<ul class="ng-scores">${g.order.map((id) => {
      const p = playerById(id);
      const out = !g.alive.includes(id);
      return `<li class="${out ? 'out' : ''}">${esc(p ? p.name : '?')} <b>${g.counts[id]}</b></li>`;
    }).join('')}</ul>`;
  }

  function alertSecs(inst) {
    const words = `${inst.name} ${inst.text}`.split(/\s+/).length;
    let s = 10 + words * 0.5;
    if (inst.kind === 'wild') s += 20;
    if (inst.card || inst.cardRef) s += 15;
    if (inst.id === 'chaos_draft') s += 40;
    if (inst.kind === 'info') s = Math.min(s, 20);
    return Math.round(Math.min(75, Math.max(12, s)));
  }

  function alertFoot(inst) {
    const total = alertSecs(inst);
    const elapsed = ui.alertUid === inst.uid ? (Date.now() - ui.alertStart) / 1000 : 0;
    return `<div class="alert-foot">
      <div class="alert-bar"><i style="animation-duration:${total}s;animation-delay:-${elapsed.toFixed(1)}s"></i></div>
      <span>🗳️ Unclear? The table votes and majority wins. · Tap anywhere to dismiss</span>
    </div>`;
  }

  function durationChip(rounds) {
    if (rounds === undefined) return '';
    if (rounds === null) return '<div class="duration">Lasts all game</div>';
    if (isAuto()) return `<div class="duration">Lasts about ${Math.round(rounds * CM.ROUND_SECS / 60)} minutes</div>`;
    return `<div class="duration">Lasts ${rounds} round${rounds === 1 ? '' : 's'}</div>`;
  }

  function renderEventModal(inst) {
    if (inst.kind === 'wild') return renderWildModal(inst);
    const auto = isAuto();
    const arcade = inst.action === 'tap_it';
    const choice = inst.kind === 'choice';
    const show = isShow(inst);
    const busy = ((arcade || show) && !inst.done) || choice; // a phone game or a royal decision shouldn't close on a stray tap
    const interactive = INTERACTIVE.includes(inst.action) || arcade || show || choice;
    const canClose = !interactive || inst.done;
    const more = state.queue.length - 1;
    const kicker = auto ? '👀 Look here'
      : inst.phase === 'start' ? 'Game start' : inst.kind === 'info' ? 'Update' : 'Chaos event';
    const foot = choice ? `<div class="modal-foot"><span class="hint">${auto ? 'No choice within 45 seconds? Fate picks one.' : ''}</span><button class="ghost small" data-action="godPick" data-id="">🎲 Let fate decide</button></div>`
      : show ? showFoot(inst) : arcade ? arcadeFoot(inst) : auto ? alertFoot(inst) : `<div class="modal-foot">${canClose
      ? `<button class="cta" data-action="resolve">${more ? 'Next ▸' : 'Got it'}</button>`
      : '<button class="ghost small" data-action="resolve">Skip this</button>'}</div>`;
    return `<div class="backdrop ${auto ? 'alerting' : ''}" ${auto && !busy ? 'data-action="resolve"' : ''}>
      <div class="modal event-modal ${arcade ? 'arcade-modal' : ''} ${show ? 'wide show-modal' : ''} ${inst.kaiju ? 'kaiju-modal' : ''}" role="alertdialog" aria-modal="true" aria-labelledby="ev-title" ${busy ? 'data-stop' : ''}>
        <div class="kicker">${kicker}${more ? ` · ${more} more coming` : ''}</div>
        <div class="ev-banner c-${(inst.color || 'M').toLowerCase()} ${inst.art && arts[inst.art] && arts[inst.art].img ? 'has-art' : ''}" ${inst.art ? `data-art="${esc(inst.art)}" ${artStyle(inst.art)}` : ''}>
          <span class="ev-icon" aria-hidden="true">${inst.icon}</span>
        </div>
        <h2 id="ev-title">${esc(inst.name)}</h2>
        <p class="ev-text">${symbols(inst.text)}</p>
        ${inst.flavor ? `<p class="ev-flavor">“${esc(inst.flavor)}”</p>` : ''}
        ${durationChip(inst.duration)}
        ${kwBox(`${inst.text} ${inst.refCard ? inst.refCard.text : ''}`)}
        ${inst.cardRef ? `<div class="card-wrap">${inst.refCard && inst.refCard.img
          ? `<img class="ref-img" src="${esc(inst.refCard.img)}" alt="${esc(inst.refCard.name)}: ${esc(inst.refCard.text)}">`
          : `<div class="ref-loading">Summoning ${esc(inst.cardRef)}…</div>`}</div>` : ''}
        ${inst.id === 'chaos_draft' ? `<div class="draft">${inst.draft
          ? inst.draft.map((c) => (c.img ? `<img src="${esc(c.img)}" alt="${esc(c.name)}: ${esc(c.text)}">` : renderCard(c.gen))).join('')
          : '<div class="ref-loading">Opening a pack from the multiverse…</div>'}</div>` : ''}
        ${inst.card ? `<div class="card-wrap">${renderCard(inst.card)}</div>` : ''}
        ${choice ? `<div class="god-choices">${inst.options.map((id) => {
          const c = choiceLabel(id);
          return `<button class="god-choice" data-action="godPick" data-id="${esc(id)}"><span class="gc-icon">${c.icon}</span><b>${esc(c.name)}</b><span>${symbols(c.text)}</span></button>`;
        }).join('')}</div>` : ''}
        ${inst.roll ? renderRoll(inst) : inst.kaiju ? renderKaiju(inst) : arcade ? renderArcade(inst) : renderWidget(inst)}
        ${foot}
      </div>
    </div>`;
  }

  function renderWildModal(inst) {
    const c = inst.wild;
    const auto = isAuto();
    const more = state.queue.length - 1;
    const visual = c.source === 'scryfall' && c.img
      ? `<a class="wild-img-link" href="${esc(c.uri)}" target="_blank" rel="noopener"><img class="wild-img" src="${esc(c.img)}" alt="${esc(c.name)}: ${esc(c.type)}. ${esc(c.text)}"></a>
         <div class="attrib">${c.artist ? `Illustrated by ${esc(c.artist)} · ` : ''}Card image via <a href="${esc(c.uri)}" target="_blank" rel="noopener">Scryfall</a></div>`
      : c.gen ? renderCard(c.gen) : '';
    const oracle = c.source === 'scryfall'
      ? `<details class="oracle"><summary>Rules text</summary><p><b>${esc(c.type)}</b>${c.pt ? ` · ${esc(c.pt)}` : ''}</p><p>${symbols(c.text)}</p></details>` : '';
    const foot = auto ? alertFoot(inst)
      : `<div class="modal-foot"><button class="cta" data-action="resolve">${more ? 'Next ▸' : 'Resolved'}</button></div>`;
    return `<div class="backdrop ${auto ? 'alerting' : ''}" ${auto ? 'data-action="resolve"' : ''}>
      <div class="modal wide event-modal wild-modal" role="alertdialog" aria-modal="true" aria-labelledby="ev-title">
        <div class="kicker">${auto ? '👀 Look here · ' : ''}Wild card · instant speed${more ? ` · ${more} more coming` : ''}</div>
        <div class="wild-layout">
          <div class="wild-visual">${visual}</div>
          <div class="wild-info">
            <h2 id="ev-title" class="${inst.fx ? `fx-${inst.fx.tone}` : ''}">${inst.fx ? `${inst.fx.icon} ${esc(inst.fx.title)}` : esc(c.name)}</h2>
            ${inst.fx && inst.fx.twist ? `<p class="fx-twist">${inst.fx.twist.icon} Twist: ${esc(inst.fx.twist.name)} <small>${esc(inst.fx.twist.tag)}</small></p>` : ''}
            ${inst.fx ? `<p class="fx-card">${esc(c.name)}${c.pt ? ` · ${esc(c.pt)}` : ''}</p>` : ''}
            <p class="ev-text">${symbols(inst.text)}</p>
            ${durationChip(inst.duration)}
            ${oracle}
            ${kwBox(`${c.type} ${c.text}`)}
            <div class="judge"><h3>⚖️ Judge's notes</h3><ul>${inst.notes.map((n) => `<li>${esc(n)}</li>`).join('')}</ul></div>
            ${AI_URL ? `<div class="ai-box">${inst.ai ? `<p>${esc(inst.ai)}</p>` : `<button class="ghost small" data-action="askAi" data-uid="${inst.uid}">🤖 Ask the AI judge how this fits</button>`}</div>` : ''}
          </div>
        </div>
        ${foot}
      </div>
    </div>`;
  }

  function renderChaosModal() {
    const p = playerById(ui.chaosFor);
    if (!p) { ui.modal = null; return ''; }
    const cards = p.chaos.length
      ? `<div class="card-grid">${p.chaos.map((c) => renderCard(c, `
          <div class="mc-actions">
            <button class="primary small" data-action="playCard" data-id="${p.id}" data-uid="${c.uid}">Cast it</button>
            <button class="ghost small" data-action="tossCard" data-id="${p.id}" data-uid="${c.uid}">Discard</button>
          </div>`)).join('')}</div>`
      : '<p class="muted">No Chaos Cards yet. They show up through events, or you can draw one below.</p>';
    return `<div class="backdrop" data-action="closeModal">
      <div class="modal wide" role="dialog" aria-modal="true" data-stop>
        <div class="kicker">Chaos Cards</div>
        <h2>${esc(p.name)}</h2>
        <p class="hint">Chaos Cards live outside your hand and don't count toward hand size. Cast one whenever you could cast that card type by paying its cost. Proxy it while it's on the battlefield. If it would leave the battlefield or the stack, it's gone for good.</p>
        ${cards}
        <div class="modal-foot">
          <button class="ghost" data-action="drawChaos" data-id="${p.id}">Draw a Chaos Card</button>
          <button class="cta" data-action="closeModal">Close</button>
        </div>
      </div>
    </div>`;
  }

  function renderRulesModal() {
    const modes = MODES.map((m) => `<li><b><i class="ms ${m.ms}"></i> ${esc(m.name)}</b>: ${esc(m.tagline)}</li>`).join('');
    const levels = LEVELS.map((l) => `<li><b><i class="ms ms-${l.level} ms-cost"></i> ${l.name}</b>: ${l.tagline} Autopilot: chaos about every ${avgMinutes(l.eventSecs)} minutes. Manual: ${Math.round(l.eventChance * 100)}% chance each turn.</li>`).join('');
    const roles = Object.values(ROLES).map((r) => `<li><b>${r.icon} ${r.name}</b>: ${esc(r.text)}</li>`).join('');
    const statuses = Object.values(STATUSES).map((s) => `<li><b>${s.icon} ${esc(s.name)}</b>: ${symbols(s.text)}</li>`).join('');
    return `<div class="backdrop" data-action="closeModal">
      <div class="modal wide rules" role="dialog" aria-modal="true" data-stop>
        <div class="kicker">How it works</div>
        <h2>ChaosMagic rules</h2>
        <ol class="howto">
          <li><b>🗳️ The golden rule: when anything is unclear, weird or disputed, the table votes and majority wins.</b> That's the final word on every event, effect and wild card.</li>
          <li>Put this screen where everyone can see it, pick a mode and a chaos level, and press <b>Unleash the chaos</b>.</li>
          <li><b>Autopilot</b> (recommended): just play Magic. Events, effects and wild cards fire on timers. Each one chimes, takes over the screen with a big <b>LOOK HERE</b>, gets read out loud, then clears itself. Effects count down in real minutes. Need a break? Press Pause.</li>
          <li><b>Manual</b>: press <b>Next turn</b> each turn. Events roll per turn, and the app tracks life and runs the mini-games.</li>
          <li><b>Wild cards</b> are real random cards pulled from Scryfall. When one hits, it applies to every player: spells become free copies everyone casts, creatures show up, do one of ${CMCreatures.LIST.length} things and leave (attack everyone, fight your creatures, hand out treasure, turn into a raid boss…), sometimes with a twist (giant, golden, cursed, two at once…), other permanents become token copies (a roll decides if everyone gets one or just some players), or the card becomes a timed emblem everyone shares. Judge's notes explain the odd cases.</li>
          <li><b>You don't have to remember them.</b> Wild permanents stay on the Board State, on each player's seat in the table view and on their phone, sorted into what happens every turn, what to watch for and what you can use. Tap a card to mark it tapped, count counters or say it's gone. <b>Press and hold</b> any card or effect to see it full screen.</li>
          <li><b>Roll events</b> make everyone roll a d20 on screen. Any d20 can break into a d100, and then something insane happens. A <b>Roll!</b> Chaos Card starts one whenever you cast it.</li>
          <li><b>Weather, time bombs, raid bosses and kaiju battles</b> change how the whole board looks while they last. Turn off moving effects in Settings if you only want the colors.</li>
          <li><b>Chaos Cards</b> are generated cards with real rules text. They sit outside your hand. Cast them by paying their cost.</li>
        </ol>
        <h3>Modes</h3><ul>${modes}</ul>
        <h3>Chaos levels</h3><ul>${levels}</ul>
        <h3>Classes <small>(Class Wars mode: everyone gets one at the start and keeps it all game)</small></h3><ul>${roles}</ul>
        <h3>Effects</h3><ul>${statuses}</ul>
        <div class="modal-foot"><button class="cta" data-action="closeModal">Let's go</button></div>
      </div>
    </div>`;
  }

  /* ------------------------------------------------------- the event browser */
  function eventTags(e) {
    const t = [];
    if (e.isCustom) t.push('<span class="evb-tag mine">Yours</span>');
    t.push(`<span class="evb-tag">Level ${e.minLevel}+</span>`);
    if (crowdMin(e) >= 3) t.push('<span class="evb-tag">3+ players</span>');
    if (!e.when.includes('turn')) t.push('<span class="evb-tag">Game start only</span>');
    if (e.modes) t.push(`<span class="evb-tag">${esc(e.modes.map((id) => (MODES.find((m) => m.id === id) || { name: id }).name).join(', '))} only</span>`);
    if (e.requires) t.push(`<span class="evb-tag">Needs ${esc((STATUSES[e.requires] || { name: e.requires }).name)}</span>`);
    return t.join('');
  }
  function customForm(c) {
    const v = c || { icon: '✨', level: 1, rounds: 0 };
    return `<div class="evb-form">
      <h3>${c ? 'Edit your event' : '➕ Make your own event'}</h3>
      <div class="evb-grid">
        <label class="evb-icon">Icon<input id="cf-icon" maxlength="4" value="${esc(v.icon || '✨')}"></label>
        <label class="evb-name">Name<input id="cf-name" maxlength="40" value="${esc(v.name || '')}" placeholder="Bass Boosted"></label>
      </div>
      <label>What happens<textarea id="cf-text" rows="3" maxlength="600" placeholder="{player} chooses a creature. It gains trample until end of turn.">${esc(v.text || '')}</textarea></label>
      <p class="hint">Use {player} and {player2} for random players still in the game, and {d6} or {d20} for a dice roll. Mana like {2} or {R} shows as symbols.</p>
      <label>Quote <small>(optional, shown in italics)</small><input id="cf-flavor" maxlength="140" value="${esc(v.flavor || '')}" placeholder="If you can still hear your thoughts, it ain't loud enough."></label>
      <label>Artwork <small>(optional: the name of any real Magic card, and its art is used)</small><input id="cf-art" maxlength="80" value="${esc(v.art || '')}" placeholder="Thunderous Wrath"></label>
      <div class="evb-grid">
        <label>Shows up from chaos level<select id="cf-level">${[1, 2, 3, 4, 5].map((n) => `<option value="${n}" ${Number(v.level) === n ? 'selected' : ''}>${n} ${LEVELS[n - 1].name}</option>`).join('')}</select></label>
        <label>How long it lasts<select id="cf-rounds">${Object.keys(LASTS).map((k) => `<option value="${k}" ${String(v.rounds) === k ? 'selected' : ''}>${LASTS[k]}</option>`).join('')}</select></label>
      </div>
      <label class="toggle"><input type="checkbox" id="cf-crowd" ${v.crowd ? 'checked' : ''}><span aria-hidden="true"></span>Needs 3+ players (votes, deals, alliances): skipped when it's down to two</label>
      <div class="modal-foot">
        <button class="ghost" data-action="evCancel">Cancel</button>
        <button class="cta" data-action="evSave" ${c ? `data-id="${esc(c.id)}"` : ''}>${c ? 'Save changes' : 'Add to the chaos'}</button>
      </div>
    </div>`;
  }
  function renderEventsModal() {
    const inGame = state.phase === 'game';
    const editing = ui.evEdit === 'new' ? null : prefs.custom.find((c) => c.id === ui.evEdit);
    const list = EVENTS.filter((e) => e.when.includes('turn') || e.when.includes('start'))
      .map((e) => ({ e, c: choiceLabel(e.id) }))
      .sort((a, b) => (b.e.isCustom ? 1 : 0) - (a.e.isCustom ? 1 : 0) || a.c.name.localeCompare(b.c.name));
    const offCount = list.filter(({ e }) => isOff(e.id)).length;
    const rows = list.map(({ e, c }) => `<li class="evb-row ${isOff(e.id) ? 'off' : ''}" data-search="${esc(`${c.name} ${c.text} ${e.flavor || ''}`.toLowerCase())}" data-kind="${e.isCustom ? 'mine' : 'built'}">
        <span class="evb-ico" aria-hidden="true">${c.icon}</span>
        <div class="evb-body">
          <b>${esc(c.name)}</b>
          <span class="evb-text">${symbols(c.text)}</span>
          ${e.flavor ? `<i class="evb-flavor">“${esc(e.flavor)}”</i>` : ''}
          <div class="evb-tags">${eventTags(e)}</div>
        </div>
        <div class="evb-actions">
          <label class="toggle small" title="On: it can show up in games"><input type="checkbox" data-evtoggle="${esc(e.id)}" ${isOff(e.id) ? '' : 'checked'}><span aria-hidden="true"></span></label>
          ${inGame ? `<button class="ghost small" data-action="evFire" data-id="${esc(e.id)}" title="Make it happen right now">⚡ Fire</button>` : ''}
          ${e.isCustom ? `<button class="ghost small" data-action="evEdit" data-id="${esc(e.id)}">Edit</button><button class="ghost small" data-action="evDelete" data-id="${esc(e.id)}">Delete</button>` : ''}
        </div>
      </li>`).join('');
    return `<div class="backdrop" data-action="closeModal">
      <div class="modal wide evb" role="dialog" aria-modal="true" aria-label="Event browser" data-stop>
        <div class="kicker">Event browser</div>
        <h2>Every chaos event <small>${list.length} events${offCount ? ` · ${offCount} turned off` : ' · all on'}</small></h2>
        ${ui.evEdit ? customForm(editing) : `
        <div class="evb-bar">
          <input type="search" id="evb-search" placeholder="Search events…" aria-label="Search events" value="${esc(ui.evSearch || '')}">
          <select id="evb-filter" aria-label="Show">
            <option value="all" ${ui.evFilter === 'all' ? 'selected' : ''}>All events</option>
            <option value="mine" ${ui.evFilter === 'mine' ? 'selected' : ''}>Your events (${prefs.custom.length})</option>
            <option value="off" ${ui.evFilter === 'off' ? 'selected' : ''}>Turned off (${offCount})</option>
          </select>
          <button class="primary small" data-action="evNew">➕ Make your own</button>
        </div>
        <p class="hint">Everything is on by default. Switch one off and it won't show up in your games. ${inGame ? '⚡ Fire makes it happen right now.' : 'Start a game to fire events by hand.'} Your events and switches are saved in this browser.</p>
        <ul class="evb-list">${rows}</ul>`}
        <div class="modal-foot">
          ${ui.evEdit ? '' : `<button class="ghost small" data-action="evExport" ${prefs.custom.length ? '' : 'disabled'}>⬇ Export your events</button>
          <label class="ghost small evb-import">⬆ Import<input type="file" id="evb-import" accept=".json,application/json" hidden></label>
          ${offCount ? '<button class="ghost small" data-action="evAllOn">Turn everything back on</button>' : ''}`}
          <button class="cta" data-action="closeModal">Done</button>
        </div>
      </div>
    </div>`;
  }
  // Search and filter without a re-render, so typing keeps focus and the list keeps its scroll
  function filterEventRows() {
    const q = (ui.evSearch || '').trim().toLowerCase();
    const f = ui.evFilter || 'all';
    document.querySelectorAll('.evb-row').forEach((li) => {
      const show = (!q || li.dataset.search.includes(q))
        && (f === 'all' || (f === 'mine' && li.dataset.kind === 'mine') || (f === 'off' && li.classList.contains('off')));
      li.hidden = !show;
    });
  }

  function renderModal() {
    const root = $('#modal-root');
    let html = '';
    if (state.phase === 'game' && state.queue.length) html = renderEventModal(state.queue[0]);
    else if (ui.modal === 'chaos') html = renderChaosModal();
    else if (ui.modal === 'rules') html = renderRulesModal();
    else if (ui.modal === 'phones') html = renderPhonesModal();
    else if (ui.modal === 'events') html = renderEventsModal();
    else if (ui.modal === 'settings') html = renderSettingsModal();
    else if (ui.modal === 'held') html = renderHeldModal();
    else if (ui.modal === 'effect') html = renderEffectModal();
    // Re-rendering the same alert (a phone joined, a score came in) shouldn't replay its entrance
    const key = !html ? null : state.phase === 'game' && state.queue.length ? `q${state.queue[0].uid}` : ui.modal;
    root.innerHTML = html;
    if (html && ui.modal === 'events' && !ui.evEdit) filterEventRows();
    if (key && key === ui.lastModalKey && root.firstElementChild) root.firstElementChild.classList.add('steady');
    ui.lastModalKey = key;
    document.body.classList.toggle('modal-open', !!html);
  }

  function announceHead() {
    const head = state.phase === 'game' ? state.queue[0] : null;
    if (!head) { ui.alertUid = null; return; }
    if (head.uid !== ui.alertUid) {
      closeZoom(); // a new alert must never be hidden behind a card
      ui.alertUid = head.uid;
      ui.alertStart = Date.now();
      announce(head);
    }
  }

  function render() {
    checkHeadsUp();
    pruneBoard();
    $('#app').innerHTML = state.phase === 'setup' ? renderSetup() : renderGame();
    document.body.classList.toggle('is-paused', isPaused());
    document.body.classList.toggle('table-mode', isTable());
    renderModal();
    syncTimer();
    announceHead();
    requestVisibleArt();
    syncPhones();
    syncStage();
    save();
  }

  /* ------------------------------------------------------ alerts: sound, voice */
  let actx = null;
  function unlockAudio() {
    try {
      actx = actx || new (window.AudioContext || window.webkitAudioContext)();
      if (actx.state === 'suspended') actx.resume();
    } catch (e) { /* no audio available */ }
  }
  function chime(kind) {
    if (!state.setup.sound) return;
    try {
      unlockAudio();
      if (!actx) return;
      const notes = kind === 'wild' ? [392, 523, 659, 784, 1047] : kind === 'info' ? [659, 880] : [523, 659, 784];
      notes.forEach((f, i) => {
        const o = actx.createOscillator();
        const g = actx.createGain();
        o.type = 'triangle';
        o.frequency.value = f;
        const t0 = actx.currentTime + i * 0.11;
        g.gain.setValueAtTime(0.0001, t0);
        g.gain.exponentialRampToValueAtTime(0.3, t0 + 0.02);
        g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.7);
        o.connect(g).connect(actx.destination);
        o.start(t0);
        o.stop(t0 + 0.75);
      });
    } catch (e) { /* ignore */ }
  }
  function speakable(text) {
    return String(text).replace(/\{T\}/g, 'tap').replace(/\{([^}]+)\}/g, '$1').replace(/\s+/g, ' ');
  }
  const VOICE_STYLES = {
    normal:   { label: 'Normal',          rate: 1,    pitch: 1 },
    epic:     { label: 'Epic announcer',  rate: 0.88, pitch: 0.45 },
    dramatic: { label: 'Slow and dramatic', rate: 0.75, pitch: 0.8 },
    goblin:   { label: 'Excited goblin',  rate: 1.25, pitch: 1.9 },
  };
  function voiceList() {
    try { return 'speechSynthesis' in window ? speechSynthesis.getVoices() : []; } catch (e) { return []; }
  }
  // Voices load late in some browsers; refresh the setup list when they arrive
  if ('speechSynthesis' in window) {
    speechSynthesis.addEventListener('voiceschanged', () => { if (state.phase === 'setup' && !document.activeElement.matches('input, select')) render(); });
  }
  function announce(inst) {
    if (inst.name && inst.kind !== 'sound') {
      net.lastAlert = { t: 'alert', icon: inst.icon || '⚡', name: String(inst.name), text: speakable(inst.text || '') };
      broadcast(net.lastAlert);
    }
    chime(inst.kind === 'wild' ? 'wild' : inst.kind === 'info' ? 'info' : 'event');
    if (!state.setup.speech || !('speechSynthesis' in window)) return;
    try {
      speechSynthesis.cancel();
      const u = new SpeechSynthesisUtterance(`${inst.name}. ${speakable(inst.text)}`);
      const style = VOICE_STYLES[state.setup.voiceStyle] || VOICE_STYLES.normal;
      u.rate = style.rate;
      u.pitch = style.pitch;
      const v = voiceList().find((x) => x.voiceURI === state.setup.voice);
      if (v) u.voice = v;
      speechSynthesis.speak(u);
    } catch (e) { /* ignore */ }
  }
  function hush() { try { if ('speechSynthesis' in window) speechSynthesis.cancel(); } catch (e) { /* ignore */ } }
  function sayShort(text) {
    if (!state.setup.speech || !('speechSynthesis' in window)) return;
    try {
      speechSynthesis.cancel();
      const u = new SpeechSynthesisUtterance(text);
      const style = VOICE_STYLES[state.setup.voiceStyle] || VOICE_STYLES.normal;
      u.rate = style.rate; u.pitch = style.pitch;
      const v = voiceList().find((x) => x.voiceURI === state.setup.voice);
      if (v) u.voice = v;
      speechSynthesis.speak(u);
    } catch (e) { /* ignore */ }
  }

  /* ------------------------------------------------------------- the dice tray
     Lives in its own #dice-root, so the main screen can re-render (timers, events) without
     interrupting a roll. Dice are thrown onto a felt tray, bounce, tumble and land on the result. */
  const DIE_TYPES = [4, 6, 8, 10, 12, 20];
  const dice = { open: false, sides: 20, count: 1, rolling: false, last: null, timers: [] };

  // Each die is drawn from its front: an outline plus the facet lines of the face pointing at you
  const ring = (n, r, rot, cx = 50, cy = 50) => Array.from({ length: n }, (_, k) => {
    const a = (rot + (360 / n) * k) * Math.PI / 180;
    return [+(cx + r * Math.cos(a)).toFixed(1), +(cy + r * Math.sin(a)).toFixed(1)];
  });
  const DIE_SHAPES = (() => {
    const d12o = ring(10, 47, -90);
    const d12i = ring(5, 27, -90, 50, 52);
    return {
      4: { outer: [[50, 5], [95, 88], [5, 88]], face: [[50, 5], [95, 88], [5, 88]], lines: [[50, 5, 50, 62], [95, 88, 50, 62], [5, 88, 50, 62]], num: [50, 66], fill: ['#7ff0a8', '#1f8a4c'] },
      8: { outer: [[50, 3], [95, 52], [50, 97], [5, 52]], face: [[50, 3], [84, 66], [16, 66]], lines: [[84, 66, 95, 52], [16, 66, 5, 52], [84, 66, 50, 97], [16, 66, 50, 97]], num: [50, 50], fill: ['#8fd0ff', '#1e5fa8'] },
      10: { outer: [[50, 3], [95, 44], [50, 97], [5, 44]], face: [[50, 3], [78, 56], [50, 72], [22, 56]], lines: [[78, 56, 95, 44], [22, 56, 5, 44], [50, 72, 50, 97]], num: [50, 46], fill: ['#d9a8ff', '#6a2fb8'] },
      12: { outer: d12o, face: d12i, lines: d12i.map((p, k) => [p[0], p[1], d12o[k * 2][0], d12o[k * 2][1]]), num: [50, 54], fill: ['#ff9d8a', '#b0281a'] },
      // The d100 a d20 can turn into when chaos takes over: a big percentile die, dark red
      100: { outer: [[50, 3], [95, 44], [50, 97], [5, 44]], face: [[50, 3], [78, 56], [50, 72], [22, 56]], lines: [[78, 56, 95, 44], [22, 56, 5, 44], [50, 72, 50, 97]], num: [50, 46], fill: ['#ff5d8f', '#3a0a2a'] },
      20: { outer: [[50, 3], [91, 26], [91, 74], [50, 97], [9, 74], [9, 26]], face: [[50, 24], [79, 70], [21, 70]],
        lines: [[50, 24, 50, 3], [50, 24, 91, 26], [50, 24, 9, 26], [79, 70, 91, 26], [79, 70, 91, 74], [79, 70, 50, 97], [21, 70, 9, 26], [21, 70, 9, 74], [21, 70, 50, 97]],
        num: [50, 57], fill: ['#ffe9a6', '#b8862a'] },
    };
  })();
  const pts = (a) => a.map((p) => p.join(',')).join(' ');
  function dieSvg(sides) {
    const s = DIE_SHAPES[sides];
    return `<svg viewBox="0 0 100 100" aria-hidden="true">
      <defs><linearGradient id="dg${sides}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${s.fill[0]}"/><stop offset="1" stop-color="${s.fill[1]}"/></linearGradient></defs>
      <polygon points="${pts(s.outer)}" fill="url(#dg${sides})" stroke="rgba(0,0,0,.55)" stroke-width="2.5" stroke-linejoin="round"/>
      <polygon points="${pts(s.face)}" fill="rgba(255,255,255,.18)" stroke="rgba(0,0,0,.35)" stroke-width="1.5" stroke-linejoin="round"/>
      ${s.lines.map((l) => `<line x1="${l[0]}" y1="${l[1]}" x2="${l[2]}" y2="${l[3]}" stroke="rgba(0,0,0,.35)" stroke-width="1.5"/>`).join('')}
    </svg>`;
  }
  const PIPS = { 1: [5], 2: [3, 7], 3: [3, 5, 7], 4: [1, 3, 7, 9], 5: [1, 3, 5, 7, 9], 6: [1, 3, 4, 6, 7, 9] };
  // Which way to turn the cube so a face points at you (face 1 front, 2 top, 3 right, 4 left, 5 bottom, 6 back)
  const CUBE_TURN = { 1: [0, 0], 2: [-90, 0], 3: [0, -90], 4: [0, 90], 5: [90, 0], 6: [0, 180] };
  const cubeFace = (n) => `<div class="face f${n}">${Array.from({ length: 9 }, (_, k) => `<i class="${PIPS[n].includes(k + 1) ? 'pip' : ''}"></i>`).join('')}</div>`;

  function dieRest(it) {
    if (it.sides === 6) { const [x, y] = CUBE_TURN[it.value]; return `rotateZ(${it.tilt}deg) rotateX(${x}deg) rotateY(${y}deg)`; }
    if (it.sides === 'coin') return `rotateZ(${it.tilt}deg) rotateX(${it.value === 'Heads' ? 0 : 180}deg)`;
    return `rotateZ(${it.tilt}deg) rotateY(0deg)`;
  }
  // Chaos breakout: during a game, a d20 can break free and become a d100 that multiplies whatever it was rolled for
  const BREAKOUT_CHANCE = [0.04, 0.06, 0.08, 0.12, 0.16]; // by chaos level
  const breakoutChance = () => (state.phase === 'game' && !isPlain() ? BREAKOUT_CHANCE[state.setup.level - 1] || 0.08 : 0);
  const breakoutMult = (v) => (v === 100 ? 10 : v > 75 ? 5 : v > 50 ? 4 : v > 25 ? 3 : 2);
  const shownDie = (it) => (it.broke ? Object.assign({}, it, { sides: 100, value: it.broke }) : it);
  function polyHtml(sides, value, rest) {
    const [nx, ny] = DIE_SHAPES[sides].num;
    return `<div class="poly" ${rest}>${dieSvg(sides)}<b class="poly-num ${sides === 4 || sides === 100 ? 'small' : ''}" style="left:${nx}%;top:${ny}%">${value}</b></div>`;
  }

  function dieHtml(raw, i, rolling) {
    const it = rolling ? raw : shownDie(raw);
    const rest = rolling ? '' : `style="transform:${dieRest(it)}"`;
    let body;
    if (it.sides === 6) body = `<div class="cube" ${rest}>${[1, 2, 3, 4, 5, 6].map(cubeFace).join('')}</div>`;
    else if (it.sides === 'coin') {
      body = `<div class="coin3d" ${rest}><div class="coin-face heads"><b>H</b><small>Heads</small></div><div class="coin-face tails"><b>T</b><small>Tails</small></div></div>`;
    } else {
      body = polyHtml(it.sides, rolling ? '' : it.value, rest);
    }
    const cls = !rolling && it.sides === 20 ? (it.value === 20 ? 'crit' : it.value === 1 ? 'fumble' : '') : !rolling && raw.broke ? 'broke' : '';
    return `<div class="die-slot ${rolling ? '' : 'landed'} ${cls} ${it.win && !rolling ? 'win' : ''}" data-die="${i}">
      <div class="die die-${it.sides}"><div class="die-tilt">${body}</div></div>
      ${it.label ? `<span class="die-label">${esc(it.label)}</span>` : ''}
      ${!rolling && raw.broke ? '<span class="die-label hot">d100</span>' : ''}
    </div>`;
  }

  function diceSummary(last) {
    const it = last.items;
    if (last.rollOff) {
      const top = Math.max(...it.map((x) => x.value));
      const w = it.filter((x) => x.value === top);
      if (w.length === 1) return { big: `🏆 ${esc(w[0].label)}`, small: `wins the roll-off with a ${top}`, say: `${w[0].label} wins with a ${top}`, log: `🏆 Roll-off: <b>${esc(w[0].label)}</b> wins with a ${top} (${it.map((x) => `${esc(x.label)} ${x.value}`).join(', ')}).` };
      const names = w.map((x) => x.label).join(' and ');
      return { big: 'Tie!', small: `${esc(names)} tied at ${top}. Roll off again.`, say: `Tie between ${names}. Roll again.`, log: `🎲 Roll-off tie at ${top}: ${esc(names)}.` };
    }
    if (it[0].sides === 'coin') {
      if (it.length === 1) return { big: it[0].value, small: 'Coin flip', say: it[0].value, log: `🪙 Coin flip: <b>${it[0].value}</b>` };
      const h = it.filter((x) => x.value === 'Heads').length;
      const txt = `${h} heads, ${it.length - h} tails`;
      return { big: txt, small: `${it.length} coins`, say: txt, log: `🪙 Flipped ${it.length} coins: <b>${txt}</b>` };
    }
    const s = it[0].sides;
    const broke = it.filter((x) => x.broke);
    if (broke.length) {
      const top = Math.max(...broke.map((x) => x.broke));
      const mult = breakoutMult(top);
      const vals = it.map((x) => (x.broke ? `<span class="hot">${x.broke}</span>` : x.value));
      const total = it.reduce((a, x) => a + (x.broke || x.value), 0);
      const what = it.length === 1 ? `The d20 broke free and became a d100: <b>${top}</b>.` : `${broke.length === 1 ? 'A d20 broke free into a d100' : `${broke.length} d20s broke free into d100s`} (${vals.join(' + ')} = <b>${total}</b>).`;
      return {
        big: `×${mult}`,
        small: `${what}`,
        surge: `🌀 <b>Chaos multiplier ×${mult}.</b> Multiply whatever this roll was for by ${mult}: damage, life, tokens, counters, cards. If there's nothing to multiply, the result is ${it.length === 1 ? top : total}. 🗳️ The table votes on anything unclear.`,
        say: `Chaos! The d20 broke free. It's a d100. ${top}. Times ${mult}!`,
        log: `🌀 <b>Chaos breakout!</b> ${what.replace(/<\/?span[^>]*>/g, '')} Multiplier <b>×${mult}</b>.`,
      };
    }
    const vals = it.map((x) => x.value);
    if (it.length === 1) {
      const v = vals[0];
      const small = s === 20 && v === 20 ? 'Natural 20!' : s === 20 && v === 1 ? 'Natural 1. Ouch.' : `on a d${s}`;
      return { big: String(v), small, say: s === 20 && (v === 20 || v === 1) ? small : String(v), log: `🎲 Rolled a d${s}: <b>${v}</b>` };
    }
    const total = vals.reduce((a, b) => a + b, 0);
    return { big: String(total), small: `${vals.join(' + ')} on ${it.length}d${s}`, say: `${total}`, log: `🎲 Rolled ${it.length}d${s}: ${vals.join(' + ')} = <b>${total}</b>` };
  }

  function paintDice() {
    const root = document.getElementById('dice-root');
    if (!root) return;
    document.body.classList.toggle('dice-open', dice.open);
    if (!dice.open) { root.innerHTML = ''; return; }
    const last = dice.last;
    const rolling = dice.rolling;
    const coin = dice.sides === 'coin';
    const sum = last && !rolling ? diceSummary(last) : null;
    const canRollOff = !isCoop() && state.phase === 'game' && state.players.length >= 2;
    const many = last && last.items.length > 4 ? 'many' : '';
    root.innerHTML = `<div class="backdrop dice-backdrop" data-action="diceClose">
      <div class="dice-box" role="dialog" aria-modal="true" aria-label="Dice tray" data-stop>
        <div class="dice-pick" role="group" aria-label="Pick a die">
          ${DIE_TYPES.map((s) => `<button class="die-type ${dice.sides === s ? 'on' : ''}" data-action="diceType" data-v="${s}" aria-pressed="${dice.sides === s}" ${rolling ? 'disabled' : ''}>
            ${s === 6 ? '<span class="mini-d6">⚅</span>' : dieSvg(s)}<span>d${s}</span></button>`).join('')}
          <button class="die-type ${coin ? 'on' : ''}" data-action="diceType" data-v="coin" aria-pressed="${coin}" ${rolling ? 'disabled' : ''}><span class="mini-coin">🪙</span><span>Coin</span></button>
        </div>
        <div class="dice-count">
          <button class="ghost small" data-action="diceCount" data-d="-1" ${dice.count <= 1 || rolling ? 'disabled' : ''} aria-label="One fewer">−</button>
          <b>${dice.count} ${coin ? (dice.count === 1 ? 'coin' : 'coins') : `× d${dice.sides}`}</b>
          <button class="ghost small" data-action="diceCount" data-d="1" ${dice.count >= 6 || rolling ? 'disabled' : ''} aria-label="One more">+</button>
        </div>
        <div class="dice-felt ${many}" data-action="diceRoll" title="Tap the tray to roll">
          ${last ? last.items.map((it, i) => dieHtml(it, i, rolling)).join('') : '<p class="felt-hint">Tap here to roll</p>'}
        </div>
        <div class="dice-result ${sum ? 'show' : ''}" aria-live="polite">
          ${sum ? `<div class="dr-big ${sum.surge ? 'surge' : ''}">${sum.big}</div><div class="dr-small">${sum.small}</div>${sum.surge ? `<div class="dr-surge">${sum.surge}</div>` : ''}` : rolling ? '<div class="dr-small">Rolling…</div>' : ''}
        </div>
        ${dice.sides === 20 && breakoutChance() ? `<p class="dice-note">🌀 Chaos is in the dice: each d20 has a ${Math.round(breakoutChance() * 100)}% chance to break free into a d100 that multiplies the effect.</p>` : ''}
        <div class="dice-foot">
          <button class="cta" data-action="diceRoll" ${rolling ? 'disabled' : ''}>${coin ? '🪙 Flip' : '🎲 Roll'}</button>
          ${canRollOff ? `<button class="ghost" data-action="diceRollOff" ${rolling ? 'disabled' : ''} title="Everyone rolls a d20, highest wins">🏆 Roll-off (d20 each)</button>` : ''}
          <button class="ghost" data-action="diceClose">Close</button>
        </div>
      </div>
    </div>`;
  }

  function clack(vol) {
    if (!state.setup.sound || !actx) return;
    try {
      const len = 0.06;
      const buf = actx.createBuffer(1, Math.floor(actx.sampleRate * len), actx.sampleRate);
      const data = buf.getChannelData(0);
      for (let k = 0; k < data.length; k++) data[k] = (Math.random() * 2 - 1) * Math.pow(1 - k / data.length, 4);
      const src = actx.createBufferSource();
      src.buffer = buf;
      const bp = actx.createBiquadFilter();
      bp.type = 'bandpass'; bp.frequency.value = 1800 + Math.random() * 1600; bp.Q.value = 1.2;
      const g = actx.createGain();
      g.gain.value = vol;
      src.connect(bp).connect(g).connect(actx.destination);
      src.start();
    } catch (e) { /* ignore */ }
  }

  // A low growl as the d20 cracks open
  function rumble() {
    if (!state.setup.sound || !actx) return;
    try {
      const o = actx.createOscillator();
      const g = actx.createGain();
      o.type = 'sawtooth';
      o.frequency.setValueAtTime(70, actx.currentTime);
      o.frequency.exponentialRampToValueAtTime(420, actx.currentTime + 0.7);
      g.gain.setValueAtTime(0.0001, actx.currentTime);
      g.gain.exponentialRampToValueAtTime(0.18, actx.currentTime + 0.1);
      g.gain.exponentialRampToValueAtTime(0.0001, actx.currentTime + 0.8);
      o.connect(g).connect(actx.destination);
      o.start();
      o.stop(actx.currentTime + 0.85);
    } catch (e) { /* ignore */ }
  }

  function openDice(sides, count, roll) {
    if (sides != null) dice.sides = sides;
    if (count != null) dice.count = count;
    dice.open = true;
    paintDice();
    if (roll) rollDice(false);
  }
  function closeDice() {
    dice.timers.forEach(clearTimeout);
    dice.timers = [];
    dice.rolling = false;
    dice.open = false;
    paintDice();
  }

  function rollDice(rollOff) {
    if (dice.rolling) return;
    unlockAudio();
    const tilt = () => rand(-14, 14);
    let items;
    if (rollOff) items = state.players.map((p) => ({ sides: 20, value: rand(1, 20), label: p.name, tilt: tilt() }));
    else if (dice.sides === 'coin') items = Array.from({ length: dice.count }, () => ({ sides: 'coin', value: Math.random() < 0.5 ? 'Heads' : 'Tails', tilt: tilt() }));
    else items = Array.from({ length: dice.count }, () => ({ sides: dice.sides, value: rand(1, dice.sides), tilt: tilt() }));
    if (!rollOff && dice.sides === 20) {
      items.forEach((it, k) => {
        if ((dice.forceBreak && k === 0) || Math.random() < breakoutChance()) it.broke = rand(1, 100);
      });
      dice.forceBreak = false;
    }
    if (rollOff) {
      const top = Math.max(...items.map((x) => x.value));
      items.forEach((x) => { x.win = x.value === top; });
    }
    dice.last = { items, rollOff: !!rollOff };
    dice.rolling = true;
    paintDice();

    const felt = document.querySelector('#dice-root .dice-felt');
    const reduce = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
    const dir = Math.random() < 0.5 ? -1 : 1; // thrown in from the left or the right
    const throwX = dir * ((felt ? felt.clientWidth : 600) * 0.75 + 140);
    const later = (fn, ms) => dice.timers.push(setTimeout(fn, ms));
    let lastEnd = 0;

    items.forEach((it, i) => {
      const slot = felt && felt.querySelector(`[data-die="${i}"]`);
      if (!slot) return;
      const die = slot.querySelector('.die');
      const spin = slot.querySelector('.cube, .coin3d, .poly');
      const num = slot.querySelector('.poly-num');
      const delay = i * 110 + rand(0, 60);
      const dur = reduce ? 500 : 1500 + rand(0, 250);
      lastEnd = Math.max(lastEnd, delay + dur);
      const x = throwX + rand(-40, 40);
      const y = rand(-30, 30);
      // Travel: fly in, hit the felt, bounce twice and settle
      die.animate([
        { transform: `translate(${x}px, ${y - 90}px) scale(1.25)`, offset: 0, easing: 'cubic-bezier(.45,0,.85,.5)' },
        { transform: `translate(${x * 0.38}px, ${y * 0.4}px) scale(1)`, offset: 0.36, easing: 'cubic-bezier(.2,.6,.4,1)' },
        { transform: `translate(${x * 0.18}px, ${y * 0.2 - 46}px) scale(1.1)`, offset: 0.54, easing: 'cubic-bezier(.6,0,.9,.6)' },
        { transform: `translate(${x * 0.06}px, 0px) scale(1)`, offset: 0.7, easing: 'cubic-bezier(.2,.6,.4,1)' },
        { transform: `translate(${x * 0.02}px, -12px) scale(1.03)`, offset: 0.8, easing: 'cubic-bezier(.6,0,.9,.6)' },
        { transform: 'translate(0px, 0px) scale(1)', offset: 0.88 },
        { transform: 'translate(0px, 0px) scale(1)', offset: 1 },
      ], { duration: dur, delay, fill: 'both' });
      // Tumble: several full turns, slowing down onto the face that was rolled
      const z0 = rand(-200, 200);
      const end = dieRest(it);
      let start;
      if (it.sides === 6) start = `rotateZ(${z0}deg) rotateX(${CUBE_TURN[it.value][0] + 360 * (2 + rand(0, 1)) * dir}deg) rotateY(${CUBE_TURN[it.value][1] - 360 * (2 + rand(0, 1)) * dir}deg)`;
      else if (it.sides === 'coin') start = `rotateZ(${z0}deg) rotateX(${(it.value === 'Heads' ? 0 : 180) + 360 * 5}deg)`;
      else start = `rotateZ(${z0 + 540 * dir}deg) rotateY(${720 * dir}deg)`;
      spin.animate([{ transform: start }, { transform: end }], { duration: dur * 0.9, delay, fill: 'both', easing: 'cubic-bezier(.12,.62,.28,1)' });
      // Numbers flicker while it tumbles, slowing down until it lands
      if (num) {
        let t = delay;
        let step = 45;
        while (t < delay + dur * 0.82) {
          later(() => { num.textContent = rand(1, it.sides); }, t);
          t += step;
          step *= 1.13;
        }
        later(() => { num.textContent = it.value; }, delay + dur * 0.84);
      }
      if (!reduce) [0.36, 0.7, 0.88].forEach((o, k) => later(() => clack([0.5, 0.3, 0.15][k]), delay + dur * o));
      later(() => {
        slot.classList.add('landed', 'pop');
        if (it.broke) return;
        if (it.sides === 20 && !rollOff && it.value === 20) slot.classList.add('crit');
        if (it.sides === 20 && !rollOff && it.value === 1) slot.classList.add('fumble');
      }, delay + dur * 0.9);

      // Chaos breakout: the d20 lands, shakes, cracks open and a d100 tumbles out
      if (it.broke) {
        const t0 = delay + dur + 250;
        later(() => {
          slot.classList.remove('pop');
          slot.classList.add('breaking');
          if (felt) felt.classList.add('surge');
          rumble();
        }, t0);
        later(() => {
          slot.classList.remove('breaking', 'landed');
          die.className = 'die die-100';
          const tiltEl = die.querySelector('.die-tilt');
          tiltEl.innerHTML = polyHtml(100, '', '');
          const poly = tiltEl.querySelector('.poly');
          const n100 = tiltEl.querySelector('.poly-num');
          const d2 = reduce ? 400 : 1500;
          poly.animate([
            { transform: `rotateZ(${900 * dir}deg) rotateY(${1080 * dir}deg) scale(.2)`, opacity: 0 },
            { transform: `rotateZ(${300 * dir}deg) rotateY(${360 * dir}deg) scale(1.5)`, opacity: 1, offset: 0.45 },
            { transform: `rotateZ(${it.tilt}deg) rotateY(0deg) scale(1)` },
          ], { duration: d2, fill: 'both', easing: 'cubic-bezier(.15,.65,.3,1)' });
          let t = 0;
          let step = 40;
          while (t < d2 * 0.85) { later(() => { n100.textContent = rand(1, 100); }, t); t += step; step *= 1.1; }
          later(() => {
            n100.textContent = it.broke;
            slot.classList.add('landed', 'pop', 'broke');
            slot.insertAdjacentHTML('beforeend', '<span class="die-label hot">d100</span>');
            clack(0.5);
          }, d2 * 0.88);
        }, t0 + 750);
        lastEnd = Math.max(lastEnd, t0 + 750 + (reduce ? 400 : 1500));
      }
    });

    later(() => {
      dice.rolling = false;
      const sum = diceSummary(dice.last);
      log(sum.log, 'dice');
      // Redraw the controls and result, but keep the felt that was just animated so the landing isn't cut short
      const oldFelt = document.querySelector('#dice-root .dice-felt');
      paintDice();
      const newFelt = document.querySelector('#dice-root .dice-felt');
      if (oldFelt && newFelt) {
        newFelt.replaceWith(oldFelt);
        dice.last.items.forEach((it, i) => { if (it.win) { const s = oldFelt.querySelector(`[data-die="${i}"]`); if (s) s.classList.add('win'); } });
      }
      if (state.phase === 'game') render();
      sayShort(sum.say);
      broadcast({ t: 'alert', icon: rollOff ? '🏆' : dice.sides === 'coin' ? '🪙' : '🎲', name: rollOff ? 'Roll-off' : 'Dice', text: speakable(`${sum.big}. ${sum.small}${sum.surge ? ` ${sum.surge}` : ''}`.replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/&#39;/g, "'")) });
    }, lastEnd + 120);
  }

  let wakeLock = null;
  async function keepAwake() {
    try {
      if ('wakeLock' in navigator && state.phase === 'game' && document.visibilityState === 'visible' && !wakeLock) {
        wakeLock = await navigator.wakeLock.request('screen');
        wakeLock.addEventListener('release', () => { wakeLock = null; });
      }
    } catch (e) { /* not supported or denied */ }
  }
  document.addEventListener('visibilitychange', keepAwake);

  /* ---------------------------------------- phones: Tap It! Cast It! Pass It! */
  // The main screen hosts a room. Phones open phone.html?room=CODE and link straight to this screen
  // (PeerJS: its public server only introduces the devices). No game server needed.
  const LOBBY_SECS = 40;
  const PLAY_SECS = 60;
  const RESULT_SECS = 25;
  const net = { peer: null, open: false, conns: new Map(), tries: 0, lastAlert: null };

  function arcadeState() {
    if (!state.arcade) state.arcade = { code: CMNet.makeCode(), roster: [], best: null };
    return state.arcade;
  }
  const phonesOn = () => state.setup.phones !== false && typeof window.Peer === 'function' && !!window.CMNet;
  const rosterById = (id) => arcadeState().roster.find((r) => r.id === id);
  const isLocalHost = () => location.protocol === 'file:' || /^(localhost|127\.|\[::1\])/.test(location.hostname);
  const onlineIds = () => new Set([...net.conns.values()].map((l) => l.rid));

  function phoneUrl() {
    const base = String(state.setup.phoneBase || '').trim();
    let u;
    try { u = new URL('phone.html', base ? (base.endsWith('/') ? base : `${base}/`) : location.href); } catch (e) { u = new URL('phone.html', location.href); }
    u.search = `?room=${arcadeState().code}`;
    u.hash = '';
    return u.href;
  }

  function startHost() {
    if (!phonesOn() || net.peer || state.phase !== 'game') return;
    const a = arcadeState();
    let peer;
    try { peer = new Peer(CMNet.PREFIX + a.code, { debug: 0 }); } catch (e) { return; }
    net.peer = peer;
    peer.on('open', () => { net.open = true; net.tries = 0; save(); refreshPhonesUi(); });
    peer.on('connection', (conn) => {
      conn.on('data', (msg) => onPhoneMsg(conn, msg));
      conn.on('close', () => dropConn(conn));
      conn.on('error', () => dropConn(conn));
    });
    peer.on('disconnected', () => {
      net.open = false;
      setTimeout(() => { if (net.peer === peer && !peer.destroyed) { try { peer.reconnect(); } catch (e) { /* retried below */ } } }, 3000);
    });
    peer.on('error', (err) => {
      if (err && err.type === 'peer-unavailable') return;
      net.open = false;
      if (net.peer !== peer) return;
      try { peer.destroy(); } catch (e) { /* already gone */ }
      net.peer = null;
      net.conns.clear();
      net.tries += 1;
      // Someone else holds this room code (or an old tab does): pick a new one after a few tries
      if (err && err.type === 'unavailable-id' && net.tries >= 4) { a.code = CMNet.makeCode(); net.tries = 0; save(); }
      if (!err || err.type !== 'browser-incompatible') setTimeout(startHost, Math.min(30000, 3000 * net.tries));
      refreshPhonesUi();
    });
  }

  function send(conn, msg) { try { if (conn.open) conn.send(msg); } catch (e) { /* dropped */ } }
  // Each phone mirrors what's in front of its player, plus the effects on everyone. Only sent when it changed.
  function syncPhones() {
    net.conns.forEach((link, conn) => {
      if (!conn.open) return;
      const r = rosterById(link.rid);
      const p = r && playerById(r.playerId);
      const playing = state.phase === 'game';
      const msg = {
        t: 'hand',
        auto: isAuto(),
        turn: !!(playing && p && !isAuto() && current() === p),
        cards: playing && p ? heldBy(p).map((b) => ({ uid: b.uid, name: b.name, type: b.type, pt: b.pt, img: b.img, text: b.text, cues: b.cues,
          grant: b.grant || '', temp: !!b.statusKey, tapped: b.have[p.id].tapped, n: b.have[p.id].n })) : [],
        effects: playing ? looseStatuses().map((s) => { const d = statusDef(s); return { icon: d.icon, name: d.name, text: `${s.boss ? `${s.boss.hp} of ${s.boss.max} HP left. ` : ''}${d.text}`, img: d.img || '' }; }) : [],
      };
      const json = JSON.stringify(msg);
      if (link.hand === json) return;
      link.hand = json;
      send(conn, msg);
    });
  }
  function broadcast(msg) { net.conns.forEach((l, conn) => send(conn, msg)); }
  function dropConn(conn) {
    if (net.conns.delete(conn)) refreshPhonesUi();
  }

  function phoneHello(conn, msg) {
    const a = arcadeState();
    const name = String(msg.name || '').replace(/\s+/g, ' ').trim().slice(0, 24) || 'Mystery Planeswalker';
    const dev = String(msg.dev || '').slice(0, 40);
    const live = onlineIds();
    // Same or close-enough name gets you back in, unless that name is being used right now by another phone
    const free = a.roster.filter((r) => !live.has(r.id) || r.dev === dev);
    let r = free.find((x) => x.dev === dev && CMNet.sameName(x.name, name)) || CMNet.bestMatch(name, free, (x) => x.name);
    const back = !!r;
    if (!r) {
      let nm = name;
      for (let n = 2; a.roster.some((x) => CMNet.norm(x.name) === CMNet.norm(nm)); n++) nm = `${name} ${n}`;
      const pl = CMNet.bestMatch(name, state.players, (p) => p.name);
      r = { id: nextId(), name: nm, dev, playerId: pl ? pl.id : null, best: 0 };
      a.roster.push(r);
    }
    r.dev = dev;
    net.conns.forEach((l, c) => { if (l.rid === r.id && c !== conn) { net.conns.delete(c); try { c.close(); } catch (e) { /* gone */ } } });
    net.conns.set(conn, { rid: r.id });
    const pl = playerById(r.playerId);
    send(conn, { t: 'welcome', name: r.name, player: pl ? pl.name : null, back, room: a.code });
    if (net.lastAlert) send(conn, net.lastAlert);
    if (ui.ballot && pl && ui.ballot.voters.includes(pl.id) && ui.ballot.votes[pl.id] == null) sendBallot(conn, pl); // rejoined mid-vote
    const head = state.queue[0];
    const g = head && head.action === 'tap_it' && !head.done ? head.arcade : null;
    if (g && g.phase === 'lobby') {
      joinRound(g, r);
      send(conn, { t: 'lobby', endsIn: g.lobbyEnds - Date.now() });
    } else if (g && g.phase === 'play') {
      const fresh = !g.scores[r.id];
      joinRound(g, r);
      const sc = g.scores[r.id];
      if (!sc.over) send(conn, { t: 'start', seed: g.seed, secs: Math.max(5, Math.round((g.playEnds - Date.now()) / 1000) - 1), resume: fresh ? 0 : sc.score });
    }
    toast(`📱 <b>${esc(r.name)}</b> ${back ? 'is back' : 'joined'}${pl && CMNet.norm(pl.name) !== CMNet.norm(r.name) ? ` as ${esc(pl.name)}` : ''}`);
    save();
    refreshPhonesUi();
  }

  function onPhoneMsg(conn, msg) {
    if (!msg || typeof msg !== 'object') return;
    if (msg.t === 'hello') { phoneHello(conn, msg); syncPhones(); return; }
    const link = net.conns.get(conn);
    if (!link) return;
    if (msg.t === 'vote') { castVote(conn, link, msg); return; }
    if (msg.t === 'perm' || msg.t === 'myturn') { // a player can only touch their own copies
      const r = rosterById(link.rid);
      if (state.phase !== 'game' || !r || !playerById(r.playerId)) return;
      if (msg.t === 'myturn') untapAll(r.playerId);
      else if (!['tap', 'n', 'gone'].includes(msg.act) || !setPerm(Number(msg.uid), r.playerId, msg.act, msg.d)) return;
      refreshPhonesUi();
      syncPhones();
      save();
      return;
    }
    const head = state.queue[0];
    if (!head || head.action !== 'tap_it' || head.done || head.arcade.phase !== 'play') return;
    const sc = head.arcade.scores[link.rid];
    if (!sc || sc.over) return;
    if (msg.t === 'score' || msg.t === 'over') {
      sc.score = Math.max(0, Math.min(999, Math.floor(Number(msg.score) || 0)));
      if (msg.t === 'over') sc.over = true;
      if (Object.values(head.arcade.scores).every((s) => s.over)) finishArcade(head);
      else paintArcade();
    }
  }

  /* ----------------------- secret votes and private messages (Secret Ballot, Whisper Network, Traitor) */
  // Players at the table whose phone is linked to them right now (one phone per player)
  function linkedPlayers() {
    const out = [];
    const seen = new Set();
    net.conns.forEach((l, conn) => {
      const r = rosterById(l.rid);
      const p = r && playerById(r.playerId);
      if (p && conn.open && !seen.has(p.id)) { seen.add(p.id); out.push({ conn, player: p }); }
    });
    return out;
  }
  const BALLOTS = {
    ballot: { title: '🗳️ Secret Ballot', prompt: 'Vote for one player. Most votes takes 3 damage per vote, and everyone who voted for them takes 1.' },
    whisper: { title: '🤫 Whisper Network', prompt: 'Pick one player to ally with. If they pick you too, you\'re allies for 2 rounds and each draw a card. If they don\'t, you lose 2 life.' },
  };
  function sendBallot(conn, p) {
    const b = ui.ballot;
    send(conn, { t: 'ballot', title: BALLOTS[b.kind].title, prompt: BALLOTS[b.kind].prompt, endsIn: b.endsAt - Date.now(),
      options: state.players.filter((o) => o !== p).map((o) => ({ id: o.id, name: o.name })) });
  }
  function startBallot(kind, voters) {
    ui.ballot = { kind, endsAt: Date.now() + 75000, voters: voters.map((v) => v.player.id), votes: {} };
    voters.forEach((v) => sendBallot(v.conn, v.player));
  }
  function castVote(conn, link, msg) {
    const b = ui.ballot;
    const r = rosterById(link.rid);
    const pid = r && r.playerId;
    if (!b || !b.voters.includes(pid)) return;
    const target = Number(msg.target);
    if (!playerById(target) || target === pid) return;
    b.votes[pid] = target;
    send(conn, { t: 'voted' });
    const n = Object.keys(b.votes).length;
    if (n >= b.voters.length) resolveBallot();
    else toast(`${b.kind === 'ballot' ? '🗳️' : '🤫'} ${n} of ${b.voters.length} secret picks are in`);
  }
  function hurt(p, n) { p.life -= n; noteDelta(String(p.id), -n); }
  function resolveBallot() {
    const b = ui.ballot;
    if (!b) return;
    ui.ballot = null;
    broadcast({ t: 'ballotDone' });
    const entries = Object.keys(b.votes).map((v) => [Number(v), b.votes[v]]).filter(([v, t]) => playerById(v) && playerById(t));
    const nm = (id) => playerById(id).name;
    if (b.kind === 'ballot') {
      if (!entries.length) { pushInfo('🗳️', 'Secret Ballot: no votes', 'Nobody voted. Democracy is dead. Nothing happens.'); render(); return; }
      const count = {};
      entries.forEach(([, t]) => { count[t] = (count[t] || 0) + 1; });
      const top = Math.max(...Object.values(count));
      const losers = Object.keys(count).filter((k) => count[k] === top).map(Number);
      losers.forEach((id) => hurt(playerById(id), 3 * top));
      const voters = entries.filter(([, t]) => losers.includes(t)).map(([v]) => playerById(v));
      voters.forEach((p) => hurt(p, 1));
      const tally = Object.keys(count).sort((a, c) => count[c] - count[a]).map((k) => `${nm(Number(k))} ${count[k]}`).join(', ');
      pushInfo('🗳️', 'Secret Ballot results',
        `${losers.map(nm).join(' and ')} got ${top} vote${top > 1 ? 's' : ''} and take${losers.length > 1 ? '' : 's'} ${3 * top} damage. `
        + `${voters.length ? `They were voted for by ${voters.map((p) => p.name).join(', ')}, who each take 1 damage. ` : ''}Tally: ${tally}. Life totals are already updated.`);
    } else {
      const done = new Set();
      const pairs = [];
      entries.forEach(([v, t]) => { if (!done.has(v) && !done.has(t) && b.votes[t] === v) { pairs.push([v, t]); done.add(v); done.add(t); } });
      const lonely = entries.filter(([v]) => !done.has(v)).map(([v]) => playerById(v));
      lonely.forEach((p) => hurt(p, 2));
      const rounds = 2 + level().bonusRounds;
      pairs.forEach(([a, c]) => {
        state.statuses.push(Object.assign(timing(rounds), { key: `allies_${nextId()}`, minPlayers: 3, custom: {
          name: `Allies: ${nm(a)} & ${nm(c)}`, icon: '🤫', art: '!Secret Rendezvous', color: 'U', subtype: 'Pact',
          text: `${nm(a)} and ${nm(c)} picked each other in secret. They can't attack each other. (Each drew a card when they allied.)`,
          onEnd: `The secret alliance between ${nm(a)} and ${nm(c)} is over.` } }));
      });
      pushInfo('🤫', 'Whisper Network results',
        `${pairs.length ? `${pairs.map(([a, c]) => `${nm(a)} & ${nm(c)}`).join(', ')} picked each other: allies for ${rounds} rounds, and each draws a card. ` : 'Nobody picked each other. Trust no one. '}`
        + `${lonely.length ? `Nobody picked ${lonely.map((p) => p.name).join(' or ')} back: they lose 2 life. ` : ''}Life totals are already updated.`);
    }
    render();
  }
  function ballotTick() { if (ui.ballot && Date.now() >= ui.ballot.endsAt) resolveBallot(); }
  // The Traitor is told in secret on their phone; everyone else with a phone is told they're loyal
  function assignTraitor() {
    const linked = linkedPlayers();
    if (linked.length < 2) return false;
    const t = pick(linked);
    linked.forEach(({ conn, player }) => send(conn, player === t.player
      ? { t: 'secret', icon: '🕵️', name: 'You are the TRAITOR', text: 'Tell no one. Deal the most damage to players this round, then reveal yourself to gain 15 life. If the table catches you when the round ends, you lose 15 life.' }
      : { t: 'secret', icon: '🛡️', name: 'You are loyal', text: 'You are not the Traitor. Watch who deals the most damage this round. When it ends, the table votes on who the Traitor was.' }));
    return true;
  }

  function joinRound(g, r) {
    if (r && !g.scores[r.id]) g.scores[r.id] = { name: r.name, score: 0, over: false };
  }

  function arcadeTick() {
    const head = state.queue[0];
    if (!head || head.action !== 'tap_it' || head.done) return;
    const g = head.arcade;
    const t = Date.now();
    if (g.phase === 'queued') {
      g.phase = 'lobby';
      g.lobbyEnds = t + LOBBY_SECS * 1000;
      startHost();
      net.conns.forEach((l, conn) => { joinRound(g, rosterById(l.rid)); send(conn, { t: 'lobby', endsIn: LOBBY_SECS * 1000 }); });
      render();
      return;
    }
    if (g.phase === 'lobby') {
      // Everyone at the table is in: start a few seconds early
      if (!g.allIn && Object.keys(g.scores).length >= state.players.length) { g.allIn = true; g.lobbyEnds = Math.min(g.lobbyEnds, t + 5000); }
      if (t >= g.lobbyEnds) startArcade(head); else paintArcade();
      return;
    }
    if (g.phase === 'play') {
      if (t >= g.playEnds) finishArcade(head); else paintArcade();
    }
  }

  function startArcade(head) {
    const g = head.arcade;
    if (!Object.keys(g.scores).length) {
      head.done = true;
      head.doneAt = Date.now();
      head.result = 'Nobody joined on a phone, so it\'s the old-fashioned way: everyone slap the table on three! The last hand down loses 2 life.';
      log(`📱 <b>Tap It!</b> ${esc(head.result)}`, 'event');
      announce({ kind: 'info', name: 'Analog version', text: head.result });
      render();
      return;
    }
    g.phase = 'play';
    g.playEnds = Date.now() + (PLAY_SECS + 5) * 1000; // a few seconds for the countdown on the phones
    net.conns.forEach((l, conn) => { if (g.scores[l.rid]) send(conn, { t: 'start', seed: g.seed, secs: PLAY_SECS }); });
    announce({ kind: 'info', name: 'Phones up', text: 'Three, two, one, go!' });
    render();
  }

  function finishArcade(head) {
    const g = head.arcade;
    const a = arcadeState();
    const ranking = Object.keys(g.scores).map((rid) => ({ rid: Number(rid), name: g.scores[rid].name, score: g.scores[rid].score }))
      .sort((x, y) => y.score - x.score);
    g.phase = 'done';
    g.ranking = ranking;
    head.done = true;
    head.doneAt = Date.now();
    const top = ranking[0].score;
    const winners = ranking.filter((r) => r.score === top);
    const low = ranking[ranking.length - 1].score;
    const losers = ranking.length > 1 && low < top ? ranking.filter((r) => r.score === low) : [];
    const names = (list) => list.map((r) => r.name).join(' and ');
    let text = `🏆 ${names(winners)} win${winners.length === 1 ? 's' : ''} with a chain of ${top}! Draw 2 cards and take a Chaos Card.`;
    winners.forEach((w) => { const pl = playerById((rosterById(w.rid) || {}).playerId); if (pl) giveChaosCard(pl); });
    if (losers.length) {
      text += ` 💥 ${names(losers)} (${low}) lose${losers.length === 1 ? 's' : ''} 3 life.`;
      if (!isCoop()) losers.forEach((l) => { const pl = playerById((rosterById(l.rid) || {}).playerId); if (pl) pl.life -= 3; });
    }
    ranking.forEach((r) => { const ro = rosterById(r.rid); if (ro) ro.best = Math.max(ro.best || 0, r.score); });
    if (!a.best || top > a.best.score) { a.best = { name: names(winners), score: top }; text += ' That\'s the best chain tonight!'; }
    head.result = text;
    log(`📱 <b>Tap It! results</b>: ${esc(text)}`, 'event');
    broadcast({ t: 'results', ranking: ranking.map((r) => ({ name: r.name, score: r.score })), text });
    announce({ kind: 'info', name: 'Tap It results', text });
    render();
  }

  function qrSvg(text) {
    try {
      const q = qrcode(0, 'M');
      q.addData(text);
      q.make();
      return q.createSvgTag({ cellSize: 6, margin: 2, scalable: true, alt: 'QR code: join this table on your phone' });
    } catch (e) { return ''; }
  }

  function qrBlock() {
    const url = phoneUrl();
    const needAddr = isLocalHost() && !String(state.setup.phoneBase || '').trim();
    return `<div class="qr">${qrSvg(url)}</div>
      <div class="qr-room">Room <b>${esc(arcadeState().code)}</b></div>
      <div class="qr-url">${esc(url)}</div>
      ${net.open ? '' : '<div class="qr-warn">Connecting to the phone relay…</div>'}
      ${isLocalHost() ? `<label class="qr-addr ${needAddr ? 'qr-warn' : ''}">${needAddr ? 'Phones can\'t open "localhost". Type this computer\'s network address:' : 'Address phones use:'}
        <input data-setup="phoneBase" placeholder="http://192.168.1.20:8080/" value="${esc(state.setup.phoneBase || '')}"></label>` : ''}`;
  }

  function arcadeRows(inst) {
    const g = inst.arcade;
    const live = onlineIds();
    const rows = (g.ranking || Object.keys(g.scores).map((rid) => ({ rid: Number(rid), name: g.scores[rid].name, score: g.scores[rid].score }))
      .sort((x, y) => y.score - x.score));
    if (!rows.length) return '<li class="muted">Waiting for phones…</li>';
    return rows.map((r, i) => {
      const sc = g.scores[r.rid] || {};
      const cls = [sc.over && g.phase === 'play' ? 'out' : '', live.has(r.rid) ? '' : 'offline', g.phase === 'done' && i === 0 ? 'win' : ''].join(' ');
      return `<li class="${cls}"><span>${g.phase === 'lobby' ? '✔' : i + 1}</span><b>${esc(r.name)}</b><em>${g.phase === 'lobby' ? 'ready' : r.score}</em></li>`;
    }).join('');
  }

  function arcadeClock(inst) {
    const g = inst.arcade;
    if (g.phase === 'lobby') return `Starts in ${Math.max(0, Math.ceil((g.lobbyEnds - Date.now()) / 1000))}s`;
    if (g.phase === 'play') return `${Math.max(0, Math.ceil((g.playEnds - Date.now()) / 1000))}s left`;
    return 'Get ready…';
  }

  function renderArcade(inst) {
    const g = inst.arcade;
    if (inst.done) return `<div class="result">${esc(inst.result)}</div>${g.ranking ? `<ol class="arcade-board">${arcadeRows(inst)}</ol>` : ''}`;
    const commands = '<ul class="arcade-cmds"><li>👆 <b>Tap it</b>: tap</li><li>⬆️ <b>Cast it</b>: swipe up</li><li>⬇️ <b>Discard it</b>: swipe down</li><li>↔️ <b>Pass it</b>: swipe sideways</li><li>✋ <b>Hold priority</b>: press and hold</li></ul>';
    return `<div class="arcade ${g.phase}">
      ${g.phase === 'play' ? '' : `<div class="arcade-join">${qrBlock()}</div>`}
      <div class="arcade-side">
        <div class="arcade-clock" id="arcade-clock">${arcadeClock(inst)}</div>
        <ol class="arcade-board" id="arcade-board">${arcadeRows(inst)}</ol>
        ${g.phase === 'play' ? '' : commands}
      </div>
    </div>`;
  }

  function arcadeFoot(inst) {
    if (inst.done) {
      if (!isAuto()) return '<div class="modal-foot"><button class="cta" data-action="resolve">Got it</button></div>';
      const elapsed = (Date.now() - inst.doneAt) / 1000;
      return `<div class="alert-foot"><div class="alert-bar"><i style="animation-duration:${RESULT_SECS}s;animation-delay:-${elapsed.toFixed(1)}s"></i></div><span>Tap anywhere to dismiss</span></div>`;
    }
    return `<div class="modal-foot">
      <button class="ghost small" data-action="resolve">Skip the mini-game</button>
      ${inst.arcade.phase === 'lobby' ? '<button class="primary" data-action="arcadeGo">Everyone\'s in. Go!</button>' : ''}
    </div>`;
  }

  // Cheap live updates (scores arrive many times a second) without rebuilding the page
  function paintArcade() {
    const head = state.queue[0];
    if (!head || head.action !== 'tap_it') return;
    const b = document.getElementById('arcade-board');
    const c = document.getElementById('arcade-clock');
    if (b) b.innerHTML = arcadeRows(head);
    if (c) c.textContent = arcadeClock(head);
  }

  function refreshPhonesUi() {
    const typing = document.activeElement && document.activeElement.matches && document.activeElement.matches('#modal-root input')
      || (ui.modal === 'events' && ui.evEdit); // don't wipe a half-written event
    if (state.phase !== 'game' || typing) { paintArcade(); return; }
    render();
  }

  function phonesButton() {
    if (!phonesOn()) return '';
    const n = onlineIds().size;
    return `<button class="ghost small phones-btn ${n ? 'on' : ''}" data-action="phones" title="Join on your phone">📱 ${n ? `${n} phone${n === 1 ? '' : 's'}` : 'Join on phone'}</button>`;
  }

  function renderPhonesModal() {
    const a = arcadeState();
    const live = onlineIds();
    const list = a.roster.length
      ? `<ul class="phone-list">${a.roster.map((r) => {
        const pl = playerById(r.playerId);
        return `<li class="${live.has(r.id) ? 'on' : ''}"><i class="dot"></i><b>${esc(r.name)}</b>${pl && CMNet.norm(pl.name) !== CMNet.norm(r.name) ? ` <small>playing as ${esc(pl.name)}</small>` : ''}${r.best ? ` <small>· best chain ${r.best}</small>` : ''}</li>`;
      }).join('')}</ul>`
      : '<p class="muted">No phones yet.</p>';
    return `<div class="backdrop" data-action="closeModal">
      <div class="modal wide phones-modal" role="dialog" aria-modal="true" data-stop>
        <div class="kicker">Phones</div>
        <h2>Join on your phone</h2>
        <p class="hint">Scan the code and type your name. If your phone drops out, rejoin with the same name (or close to it) and you're back. Phones show every alert, the wild cards in front of you and what they do, and run the Tap It! mini-game.</p>
        <div class="arcade"><div class="arcade-join">${qrBlock()}</div>
          <div class="arcade-side"><h3>At the table</h3>${list}
            ${a.best ? `<p class="hint">🏆 Best chain tonight: <b>${esc(a.best.name)}</b>, ${a.best.score}</p>` : ''}</div></div>
        <div class="modal-foot">
          <button class="ghost" data-action="tapItNow">📱 Start a Tap It! round now</button>
          <button class="cta" data-action="closeModal">Close</button>
        </div>
      </div>
    </div>`;
  }

  /* --------------------------------------------------------------- the clock */
  function autoTick() {
    const a = state.autoplay;
    const t = Date.now();
    let changed = false;
    state.statuses.slice().forEach((s) => {
      if (s.until && t >= s.until) {
        const d = statusDef(s);
        changed = true;
        if (s.bomb) { explodeBomb(s); return; }
        endHit(s);
        removeStatus(s.key);
        const back = s.key === 'ten_billion' ? 'Everyone goes back to the life total they wrote down.' : (d.onEnd || 'Back to normal… for now.');
        pushInfo('⌛', `${d.name} has ended`, back);
        changed = true;
      }
    });
    if (t >= a.nextEventAt) {
      rollChaos('turn');
      const [lo, hi] = level().eventSecs;
      a.nextEventAt = t + rand(lo, hi) * 1000;
      changed = true;
    }
    if (a.nextHordeAt && t >= a.nextHordeAt) {
      hordeTurn();
      a.nextHordeAt = t + CM.ROUND_SECS * 1000;
      changed = true;
    }
    (a.timers || []).forEach((tm) => {
      if (t >= tm.at) {
        const def = EVENTS.find((e) => e.id === tm.event);
        if (def) drawEvent(def, 'turn');
        tm.at = t + rand(tm.secs[0], tm.secs[1]) * 1000;
        changed = true;
      }
    });
    if (!a.nudgeAt) a.nudgeAt = t + NUDGE_SECS * 1000;
    // Wait for a quiet moment: no alert, window or dice on screen
    if (t >= a.nudgeAt && !state.queue.length && !ui.modal && !dice.open && !lookupOpen()) {
      a.nudgeAt = t + NUDGE_SECS * 1000;
      if (state.setup.nudge !== false) nudge();
    }
    const head = state.queue[0];
    if (head && head.kind === 'choice' && ui.alertUid === head.uid && t - ui.alertStart >= 45000) { godPick(''); return; }
    if (isShow(head) && !head.done && ui.alertUid === head.uid) {
      const el = document.getElementById('show-count');
      if (el) el.textContent = showLeft(head);
      const g = head.roll || head.kaiju;
      if ((g.phase === 'ready' || g.phase === 'bet') && showLeft(head) === '0:00') { startShow(head); return; }
    }
    const expired = head && (head.action === 'tap_it' || isShow(head)
      ? head.done && t - head.doneAt >= RESULT_SECS * 1000
      : t - ui.alertStart >= alertSecs(head) * 1000);
    if (head && ui.alertUid === head.uid && expired) {
      state.queue.shift();
      changed = true;
    }
    if (changed) render();
  }

  function tick() {
    if (state.phase !== 'game') return;
    syncStage();
    document.querySelectorAll('[data-timer]').forEach((el) => {
      const k = el.dataset.timer;
      if (k === 'event') el.textContent = eventLabel();
      else if (k === 'wild') el.textContent = wildLabel();
      else if (k === 'horde' && state.autoplay) el.textContent = mmss(state.autoplay.nextHordeAt - clock());
      else if (k.startsWith('mode') && state.autoplay && state.autoplay.timers) {
        const tm = state.autoplay.timers[Number(k.slice(4))];
        if (tm) el.textContent = mmss(tm.at - clock());
      }
      el.classList.toggle('soon', /^0:0\d$/.test(el.textContent));
    });
    document.querySelectorAll('[data-until-status]').forEach((el) => {
      const s = state.statuses.find((x) => x.key === el.dataset.untilStatus);
      if (s && s.until) el.textContent = mmss(s.until - clock());
    });
    document.querySelectorAll('[data-bar-status]').forEach((el) => {
      const s = state.statuses.find((x) => x.key === el.dataset.barStatus);
      if (s && s.until && s.total) el.style.width = `${Math.max(0, Math.min(100, ((s.until - clock()) / s.total) * 100)).toFixed(1)}%`;
    });
    const wl = document.getElementById('wild-left');
    if (wl) wl.textContent = wildLabel();
    arcadeTick(); // phone games run even while paused
    ballotTick();
    if (isPaused()) return;
    if (state.wild && state.wild.pausedLeft == null && Date.now() >= state.wild.at) fireWild();
    if (isAuto() && state.autoplay) autoTick();
  }
  setInterval(tick, 1000);

  /* ---------------------------------------------------------------- actions */
  const actions = {
    // setup
    setMode: (d) => {
      state.setup.mode = d.v;
      const m = mode();

      render();
    },
    setLevel: (d) => { state.setup.level = Number(d.v); render(); },
    setAuto: (d) => { state.setup.auto = d.v === '1'; render(); },
    togglePause: () => {
      const a = state.autoplay;
      if (!a) return;
      if (a.pausedAt) {
        // Shift every running clock forward by however long we were paused
        const d = Date.now() - a.pausedAt;
        a.nextEventAt += d;
        if (a.nextHordeAt) a.nextHordeAt += d;
        if (a.nudgeAt) a.nudgeAt += d;
        state.queue.forEach((q) => { if (q.kaiju && q.kaiju.readyAt) q.kaiju.readyAt += d; });
        (a.timers || []).forEach((tm) => { tm.at += d; });
        state.statuses.forEach((s) => { if (s.until) s.until += d; });
        if (state.wild && state.wild.pausedLeft == null) state.wild.at += d;
        ui.alertStart += d;
        a.pausedAt = null;
        log('▶️ Resumed.', 'info');
      } else {
        a.pausedAt = Date.now();
        hush();
        log('⏸️ Paused.', 'info');
      }
      render();
    },
    clearBoard: (d) => {
      const b = (state.board || []).find((x) => x.uid === Number(d.uid));
      if (b) b.have = {}; // render() clears cards nobody has, along with their timer
      render();
    },
    held: (d) => { ui.modal = 'held'; ui.heldUid = Number(d.uid); render(); },
    perm: (d) => { setPerm(Number(d.uid), Number(d.id), d.act, d.d); render(); },
    showGo: () => { const h = state.queue[0]; if (isShow(h)) startShow(h); },
    bet: (d) => {
      const h = state.queue[0];
      if (!h || !h.kaiju || h.kaiju.phase !== 'bet') return;
      const bets = h.kaiju.bets;
      const b = bets[d.id] || { on: pick(['a', 'b']), n: 5 };
      if (d.on && bets[d.id] && b.on === d.on) delete bets[d.id]; // tap your side again to back out
      else bets[d.id] = { on: d.on || b.on, n: Number(d.n) || b.n };
      render();
    },
    cutWire: (d) => { cutWire(d.key); render(); },
    rollNow: () => { const e = eventPool('turn').filter((x) => x.action === 'roll'); if (e.length) drawEvent(pick(e), 'turn'); else toast('Roll events are switched off or don\'t fit this mode.'); render(); },
    bossHit: (d) => { bossHit(d.key, Number(d.d)); render(); },
    effectInfo: (d) => { ui.modal = 'effect'; ui.effectKey = d.key; render(); },
    testSound: () => {
      unlockAudio();
      announce({ kind: 'sound', name: 'Sound check', text: 'This is what chaos sounds like.' });
    },
    setLife: (d) => { state.setup.baseLife = Number(d.v); render(); },
    addPlayer: () => { if (state.setup.names.length < 8) state.setup.names.push(`Player ${state.setup.names.length + 1}`); render(); },
    removePlayer: (d) => { if (state.setup.names.length > 2) state.setup.names.splice(Number(d.i), 1); render(); },
    start: () => startGame(),

    // game
    nextTurn: () => nextTurn(),
    life: (d) => {
      const target = d.target === 'team' ? state.team : playerById(Number(d.target));
      if (!target) return;
      target.life += Number(d.d);
      noteDelta(d.target, Number(d.d));
      render();
    },
    view: (d) => { state.setup.view = d.v === 'table' ? 'table' : 'chaos'; window.scrollTo(0, 0); render(); },
    tvFlip: () => { state.setup.tableFlip = state.setup.tableFlip === false; render(); },
    tvTrack: (d) => {
      const id = Number(d.id);
      if (ui.tableOpen.has(id)) ui.tableOpen.delete(id); else ui.tableOpen.add(id);
      render();
    },
    hordeDeck: (d) => { state.horde.deck = Math.max(0, state.horde.deck + Number(d.d)); render(); },
    hordeNow: () => { hordeTurn(); render(); },
    setActive: (d) => {
      state.active = Number(d.i);
      log(`↪️ Turn moved to <b>${esc(current().name)}</b>.`, 'turn');
      render();
    },
    forceEvent: () => {
      rollChaos('turn');
      render();
    },
    nameGame: () => { drawEvent(EVENTS.find((e) => e.id === 'name_showdown'), 'turn'); render(); },
    alphaVote: () => { drawEvent(EVENTS.find((e) => e.id === 'alpha_vote'), 'turn'); render(); },
    // settings and themes
    settings: () => { ui.modal = 'settings'; render(); },
    setTheme: (d) => {
      if (prefs.theme === d.v) return;
      prefs.theme = d.v;
      savePrefs();
      applyTheme();
      loadBackdropArt();
      render();
    },
    newArt: () => loadBackdropArt(true),
    // card lookup
    lookup: () => openLookup(),
    lookupClose: () => closeLookup(),
    lookupPick: (d) => { const i = document.getElementById('cl-q'); if (i) i.value = d.name; look.q = d.name; findCard(d.name); },
    lookupFlip: () => { look.face = look.face ? 0 : 1; paintLookup(); },
    lookupBig: () => { look.big = !look.big; paintLookup(); },
    lookupRulings: async () => {
      const c = look.card;
      if (!c || !c.rulings_uri) return;
      try {
        const res = await fetch(c.rulings_uri, { headers: { Accept: 'application/json' } });
        const data = await res.json();
        if (look.card === c) { look.rulings = (data.data || []).filter((r) => r.source === 'wotc' || r.source === 'scryfall'); paintLookup(); }
      } catch (e) { toast('Couldn\'t load the rulings.'); }
    },
    // event browser
    events: () => { ui.modal = 'events'; ui.evEdit = null; render(); },
    evNew: () => { ui.evEdit = 'new'; render(); },
    evEdit: (d) => { ui.evEdit = d.id; render(); },
    evCancel: () => { ui.evEdit = null; render(); },
    evSave: (d) => {
      const val = (id) => (document.getElementById(id) || {}).value || '';
      const name = val('cf-name').trim();
      const text = val('cf-text').trim();
      if (!name || !text) { toast('Give your event a name and say what happens.'); return; }
      const c = {
        id: d.id || `custom_${Date.now().toString(36)}${rand(10, 99)}`, name, text,
        icon: val('cf-icon').trim() || '✨', flavor: val('cf-flavor').trim().replace(/^["“]|["”]$/g, ''),
        art: val('cf-art').trim(), level: Number(val('cf-level')) || 1,
        rounds: val('cf-rounds') === 'all' ? 'all' : Number(val('cf-rounds')) || 0,
        crowd: !!(document.getElementById('cf-crowd') || {}).checked,
      };
      const i = prefs.custom.findIndex((x) => x.id === c.id);
      if (i >= 0) prefs.custom[i] = c; else prefs.custom.push(c);
      savePrefs();
      syncCustomEvents();
      ui.evEdit = null;
      ui.evFilter = 'mine';
      toast(`✨ <b>${esc(name)}</b> ${i >= 0 ? 'updated' : 'added to the chaos'}. It's saved.`);
      render();
    },
    evDelete: (d) => {
      const c = prefs.custom.find((x) => x.id === d.id);
      if (!c || !confirm(`Delete your event "${c.name}"?`)) return;
      prefs.custom = prefs.custom.filter((x) => x.id !== d.id);
      prefs.off = prefs.off.filter((x) => x !== d.id);
      savePrefs();
      syncCustomEvents();
      render();
    },
    evFire: (d) => {
      const def = EVENTS.find((e) => e.id === d.id);
      if (!def || state.phase !== 'game') return;
      ui.modal = null;
      drawEvent(def, 'turn');
      render();
    },
    evAllOn: () => { prefs.off = []; savePrefs(); render(); },
    evExport: () => {
      const blob = new Blob([JSON.stringify({ chaosmagic: 'events', events: prefs.custom }, null, 2)], { type: 'application/json' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = 'chaosmagic-my-events.json';
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    },
    roll: (d) => openDice(Number(d.sides), 1, true),
    coin: () => openDice('coin', 1, true),
    dice: () => openDice(),
    diceType: (d) => { if (dice.rolling) return; dice.sides = d.v === 'coin' ? 'coin' : Number(d.v); dice.last = null; paintDice(); },
    diceCount: (d) => { if (dice.rolling) return; dice.count = Math.max(1, Math.min(6, dice.count + Number(d.d))); dice.last = null; paintDice(); },
    diceRoll: () => rollDice(false),
    diceRollOff: () => rollDice(true),
    diceClose: () => { if (!dice.rolling) closeDice(); },
    statusInfo: (d) => {
      const st = state.statuses.find((x) => x.key === d.key);
      if (!st) return;
      const s = statusDef(st);
      toast(`${s.img ? `<img class="toast-img" src="${esc(s.img)}" alt="">` : ''}${s.icon} <b>${esc(s.name)}</b><br>${esc(s.text)}`);
    },
    wildNow: () => { fireWild(); },
    askAi: (d) => { askAi(Number(d.uid)); },
    wildPause: () => {
      const w = state.wild;
      if (!w) return;
      if (w.pausedLeft != null) { w.at = Date.now() + w.pausedLeft; w.pausedLeft = null; toast('🃏 Wild card timer resumed'); }
      else { w.pausedLeft = Math.max(0, w.at - Date.now()); toast('⏸️ Wild card timer paused'); }
      render();
    },
    removeStatus: (d) => { removeStatus(d.key); render(); },
    roleInfo: (d) => { const r = ROLES[d.role]; toast(`${r.icon} <b>${r.name}</b><br>${esc(r.text)}`); },
    newGame: () => {
      if (state.phase === 'game' && !confirm('End this game and go back to setup?')) return;
      stopTimer();
      const arcade = state.arcade;
      state = fresh(state.setup);
      state.arcade = arcade;
      ui.modal = null;
      render();
    },

    // modals
    resolve: () => {
      const h = state.queue[0];
      if (h && h.action === 'tap_it' && !h.done) { broadcast({ t: 'cancel' }); log('📱 Tap It! was skipped.', 'info'); }
      state.queue.shift(); ui.ngDeadline = 0; stopTimer(); hush(); render(); },
    applyPicks: () => applyPicks(),
    revealVotes: () => revealVotes(),
    ngStart: () => ngStart(),
    ngHit: () => ngHit(),
    ngMiss: () => ngMiss(),
    rules: () => { ui.modal = 'rules'; render(); },
    phones: () => { startHost(); ui.modal = 'phones'; render(); },
    tapItNow: () => { ui.modal = null; drawEvent(EVENTS.find((e) => e.id === 'tap_it'), 'turn'); render(); },
    godPick: (d) => godPick(d.id),
    ctr: (d) => {
      const p = playerById(Number(d.id));
      if (!p) return;
      p.counters = p.counters || {};
      p.counters[d.k] = Math.max(0, (p.counters[d.k] || 0) + Number(d.d));
      render();
    },
    cmdrDmg: (d) => {
      const p = playerById(Number(d.id));
      if (!p) return;
      p.cmdr = p.cmdr || {};
      const before = p.cmdr[d.from] || 0;
      p.cmdr[d.from] = Math.max(0, before + Number(d.d));
      p.life -= p.cmdr[d.from] - before; // commander damage is still damage
      noteDelta(String(p.id), before - p.cmdr[d.from]);
      render();
    },
    crown: (d) => {
      state.crowns = state.crowns || {};
      const id = Number(d.id);
      state.crowns[d.k] = state.crowns[d.k] === id ? null : id;
      const p = playerById(id);
      if (state.crowns[d.k]) log(`${d.k === 'monarch' ? '👑' : '🏰'} <b>${esc(p.name)}</b> ${d.k === 'monarch' ? 'is the monarch' : 'has the initiative'}.`, 'info');
      render();
    },
    kw: (d) => { if (CM.GLOSSARY[d.k]) toast(`📖 <b>${esc(d.k)}</b><br>${symbols(CM.GLOSSARY[d.k])}`); },
    arcadeGo: () => { const h = state.queue[0]; if (h && h.action === 'tap_it' && h.arcade.phase === 'lobby') startArcade(h); },
    chaosHand: (d) => { ui.modal = 'chaos'; ui.chaosFor = Number(d.id); render(); },
    closeModal: () => { ui.modal = null; render(); },
    drawChaos: (d) => {
      const p = playerById(Number(d.id));
      const c = giveChaosCard(p);
      log(`🃏 ${esc(p.name)} drew a Chaos Card: <b>${esc(c.name)}</b>.`, 'card');
      render();
    },
    playCard: (d) => {
      const p = playerById(Number(d.id));
      const i = p.chaos.findIndex((c) => c.uid === Number(d.uid));
      if (i < 0) return;
      const [c] = p.chaos.splice(i, 1);
      log(`✨ ${esc(p.name)} cast <b>${esc(c.name)}</b> (${c.cost.map((x) => `{${x}}`).join('')}): ${esc(c.text)}`, 'card');
      toast(`✨ ${esc(p.name)} cast <b>${esc(c.name)}</b>`);
      const roll = c.roll && EVENTS.find((e) => e.id === c.roll);
      if (roll) { ui.modal = null; drawEvent(roll, 'turn'); }
      render();
    },
    tossCard: (d) => {
      const p = playerById(Number(d.id));
      p.chaos = p.chaos.filter((c) => c.uid !== Number(d.uid));
      render();
    },
  };

  /* ------------------------------------------------- press and hold any card to see it full screen
     Lives in #zoom-root, so timers and phones re-rendering the page don't close it. */
  const HOLD = '[data-hold], .wild-img, .ref-img, .draft img, .mcard';
  const HOLD_MS = 450;
  let holdTimer = null;
  let holdAt = null;
  let swallowClick = false; // the click that ends a hold shouldn't also press the button under it
  function zoomHtml(el) {
    const [kind, id] = (el.dataset.hold || '').split(/:(.*)/);
    let img = '';
    let info = '';
    if (kind === 'board') {
      const b = (state.board || []).find((x) => x.uid === Number(id));
      if (!b) return '';
      const s = b.statusKey && state.statuses.find((x) => x.key === b.statusKey);
      img = b.img;
      info = `<h2>${esc(b.name)}</h2>${b.grant ? `<p class="hint">${esc(b.grant)}</p>` : ''}${cueList(b.cues)}${s ? zoomTimer(s) : ''}`;
    } else if (kind === 'status') {
      const s = state.statuses.find((x) => x.key === id);
      if (!s) return '';
      const d = statusDef(s);
      img = d.img || '';
      info = `<h2>${d.icon} ${esc(d.name)}</h2><p class="ev-text">${symbols(d.text)}</p>${zoomTimer(s)}`;
    } else if (el.tagName === 'IMG') img = el.src;
    else info = `<div class="zoom-card">${el.querySelector('.mc-frame').outerHTML}</div>`;
    return `<div class="zoom ${el.closest('.flipped') ? 'flipped' : ''}" role="dialog" aria-modal="true" aria-label="Card, full screen">
      <div class="zoom-in ${img && info ? 'both' : ''}">${img ? `<img src="${esc(img)}" alt="">` : ''}${info ? `<div class="zoom-info">${info}</div>` : ''}</div>
      <button class="cta zoom-x">✕ Close</button></div>`;
  }
  const zoomTimer = (s) => `<p class="duration">⌛ <span ${s.until ? `data-until-status="${esc(s.key)}"` : ''}>${statusLeftLabel(s)}</span>${s.left === null ? '' : ' left'}</p>`;
  function closeZoom() { const r = document.getElementById('zoom-root'); if (r) r.innerHTML = ''; }
  function stopHold() { clearTimeout(holdTimer); holdTimer = null; }
  document.addEventListener('pointerdown', (e) => {
    swallowClick = false;
    stopHold();
    const el = e.target.closest(HOLD);
    if (!el || e.button > 0 || e.target.closest('.effect-x, .board-x')) return;
    holdAt = { x: e.clientX, y: e.clientY };
    holdTimer = setTimeout(() => {
      const html = zoomHtml(el);
      if (!html) return;
      document.getElementById('zoom-root').innerHTML = html;
      swallowClick = true;
    }, HOLD_MS);
  });
  // Moving means scrolling, not holding
  document.addEventListener('pointermove', (e) => { if (holdTimer && Math.hypot(e.clientX - holdAt.x, e.clientY - holdAt.y) > 12) stopHold(); });
  document.addEventListener('pointerup', () => { stopHold(); setTimeout(() => { swallowClick = false; }, 60); });
  document.addEventListener('pointercancel', stopHold);
  document.addEventListener('contextmenu', (e) => { if (e.target.closest(HOLD) && (holdTimer || swallowClick)) e.preventDefault(); });
  document.addEventListener('dragstart', (e) => { if (e.target.closest && e.target.closest(HOLD)) e.preventDefault(); });
  document.addEventListener('click', (e) => {
    if (swallowClick) { swallowClick = false; e.preventDefault(); e.stopPropagation(); return; }
    if (e.target.closest('#zoom-root')) { e.stopPropagation(); closeZoom(); }
  }, true);

  /* ----------------------------------------------------------------- wiring */
  document.addEventListener('click', (e) => {
    if (actx && actx.state === 'suspended') actx.resume(); // browsers only allow audio after a tap
    // Links and "Rules text" toggles inside an alert shouldn't dismiss it
    if (e.target.closest('a, summary')) return;
    const el = e.target.closest('[data-action]');
    if (!el) return;
    // Clicks inside a modal box shouldn't trigger the backdrop's close action
    if (el.classList.contains('backdrop') && e.target.closest('[data-stop]')) return;
    const fn = actions[el.dataset.action];
    if (fn) fn(el.dataset, el);
  });

  document.addEventListener('input', (e) => {
    const t = e.target;
    if (t.dataset.name !== undefined) state.setup.names[Number(t.dataset.name)] = t.value;
    else if (t.dataset.setup) state.setup[t.dataset.setup] = t.value;
    else if (t.dataset.pick) ui.picks[t.dataset.pick] = t.value;
    else if (t.id === 'evb-search') { ui.evSearch = t.value; filterEventRows(); return; }
    else if (t.id === 'cl-q') { look.q = t.value; suggest(t.value); return; }
    else return;
    save();
  });

  document.addEventListener('change', (e) => {
    const t = e.target;
    if (t.dataset.opt) {
      state.setup[t.dataset.opt] = t.checked;
      if (t.dataset.opt === 'speech') render(); else save(); // show/hide the voice picker
    }
    if (t.dataset.setup === 'phoneBase') render(); // redraw the QR code with the new address
    if (t.dataset.setup === 'baseLife') { state.setup.baseLife = Math.max(1, Math.round(Number(t.value))) || 40; render(); }
    if (t.dataset.vote) ui.votes[t.dataset.vote] = t.value ? Number(t.value) : null;
    // Settings switches
    if (t.dataset.pref) {
      prefs[t.dataset.pref] = t.checked;
      savePrefs();
      if (t.dataset.pref === 'fx') fxStart();
      if (t.dataset.pref === 'bgArt') loadBackdropArt();
      render();
      return;
    }
    // Event browser: on/off switches, the filter and importing a saved events file
    if (t.dataset.evtoggle) {
      const id = t.dataset.evtoggle;
      prefs.off = prefs.off.filter((x) => x !== id);
      if (!t.checked) prefs.off.push(id);
      savePrefs();
      const row = t.closest('.evb-row');
      if (row) row.classList.toggle('off', !t.checked);
    }
    if (t.id === 'evb-filter') { ui.evFilter = t.value; filterEventRows(); }
    if (t.id === 'evb-import' && t.files && t.files[0]) {
      const reader = new FileReader();
      reader.onload = () => {
        try {
          const data = JSON.parse(reader.result);
          const incoming = (Array.isArray(data) ? data : data.events || []).filter((c) => c && c.name && c.text);
          incoming.forEach((c) => {
            const clean = { id: String(c.id || `custom_${Date.now().toString(36)}${rand(100, 999)}`).slice(0, 40), name: String(c.name).slice(0, 40), text: String(c.text).slice(0, 600),
              icon: String(c.icon || '✨').slice(0, 4), flavor: String(c.flavor || '').slice(0, 140), art: String(c.art || '').slice(0, 80),
              level: Math.min(5, Math.max(1, Number(c.level) || 1)), rounds: c.rounds === 'all' ? 'all' : Math.min(3, Math.max(0, Number(c.rounds) || 0)), crowd: !!c.crowd };
            if (!clean.id.startsWith('custom_')) clean.id = `custom_${clean.id}`;
            const i = prefs.custom.findIndex((x) => x.id === clean.id);
            if (i >= 0) prefs.custom[i] = clean; else prefs.custom.push(clean);
          });
          savePrefs();
          syncCustomEvents();
          toast(incoming.length ? `⬆ Imported ${incoming.length} event${incoming.length === 1 ? '' : 's'}.` : 'No events found in that file.');
          render();
        } catch (e) { toast('That file isn\'t a ChaosMagic events file.'); }
      };
      reader.readAsText(t.files[0]);
    }
  });

  // Remember which players' counter drawers are open across re-renders
  document.addEventListener('toggle', (e) => {
    const t = e.target;
    if (!t.dataset || !t.dataset.track) return;
    if (t.open) ui.openTrack.add(Number(t.dataset.track)); else ui.openTrack.delete(Number(t.dataset.track));
  }, true);

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && document.getElementById('zoom-root').innerHTML) { closeZoom(); return; }
    if (lookupOpen()) {
      if (e.key === 'Escape') { closeLookup(); return; }
      if (e.key === 'Enter' && e.target.id === 'cl-q' && e.target.value.trim()) { e.preventDefault(); lookupEnter(e.target.value.trim()); }
      return;
    }
    if (e.key === 'Escape' && dice.open) { if (!dice.rolling) closeDice(); return; }
    if (e.key === 'Escape' && ui.modal) { ui.modal = null; render(); }
  });

  applyTheme();
  render();
  keepAwake();
  loadBackdropArt();
  startHost(); // a reloaded game reopens its room so phones reconnect
  // For testing from the browser console: ChaosMagic.fire('god_king')
  window.ChaosMagic = {
    fire: (id) => { const def = EVENTS.find((e) => e.id === id); if (def && state.phase === 'game') { drawEvent(def, 'turn'); render(); } return !!def; },
    state: () => state,
    // The next creature wild card does this one, if it can: ChaosMagic.wildFx('raid_boss') or with a twist: wildFx('attack', 'giant')
    wildFx: (id, twist) => { ui.forceFx = id; ui.forceTwist = twist || 'none'; },
    wildWho: (kind) => { ui.forceWho = kind; }, // who gets noncreature wild cards: all, lucky, underdog, snub, roll ('' = random)
    breakout: (v) => { dice.forceBreak = v || true; }, // the next d20 roll breaks free into a d100
  };
})();
