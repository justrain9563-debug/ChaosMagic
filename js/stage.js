/* ChaosMagic: what the board looks like while something big is happening.
   CMStage.set({ weather, bomb, boss, motion }) keeps the scene in step with the game; CMStage.flash(kind, label) plays a one-off.
   Draws above the board and below alerts, never catches taps. Without motion it only changes the colors. */
(function () {
  'use strict';
  const stage = document.getElementById('stage');
  const canvas = document.getElementById('stage-fx');
  const ctx = canvas.getContext('2d');
  const now = { weather: '', bomb: '', boss: '', motion: true };
  let parts = [];
  let raf = 0;
  let last = 0;
  let W = 0;
  let H = 0;
  let bolt = null;
  let nextBolt = 0;
  const R = (a, b) => a + Math.random() * (b - a);

  // Particles per weather: how many, and how to make one
  const KINDS = {
    storm: [330, () => ({ x: R(-50, W + 250), y: R(-H, H), vx: -190, vy: R(800, 1150), len: R(12, 24), w: 1.3, c: 'rgba(170,205,255,.45)' })],
    snow: [130, () => ({ x: R(0, W), y: R(-20, H), vx: R(-35, 10), vy: R(35, 110), r: R(1.2, 4), sway: R(10, 40), c: 'rgba(255,255,255,.8)' })],
    heat: [60, () => ({ x: R(0, W), y: R(0, H), vx: R(-12, 12), vy: R(-110, -40), r: R(1, 3), sway: R(10, 30), c: `rgba(255,${Math.round(R(110, 200))},60,.75)` })],
    blood: [40, () => ({ x: R(0, W), y: R(0, H), vx: R(-8, 8), vy: R(-26, -8), r: R(1, 3.2), sway: R(10, 30), c: 'rgba(255,60,50,.55)' })],
    fog: [16, () => ({ x: R(-200, W + 200), y: R(0, H), vx: R(8, 34) * (Math.random() < 0.5 ? -1 : 1), vy: 0, puff: R(170, 380), a: R(0.06, 0.14) })],
    meteor: [8, () => ({ x: R(W * 0.1, W * 1.5), y: R(-H * 1.4, -40), vx: R(-620, -430), vy: R(420, 600), len: R(90, 190), w: R(2, 4), c: '#ffb45e', fire: true })],
    tornado: [300, () => ({ swirl: R(0, 6.28), y: R(0, H), spin: R(2.4, 5), lift: R(-70, -25), r: R(1.5, 4), c: ['#9fb58a', '#c9b98a', '#7f8f70'][Math.floor(R(0, 3))] })],
    rainbow: [36, () => ({ x: R(0, W), y: R(0, H), vx: 0, vy: R(8, 28), r: R(1, 2.6), sway: R(5, 20), twinkle: R(0, 6), c: `hsl(${Math.round(R(0, 360))} 95% 75%)` })],
    eclipse: [30, () => ({ x: R(0, W), y: R(0, H), vx: 0, vy: 0, r: R(0.6, 1.8), sway: 0, twinkle: R(0, 6), c: '#fff' })],
    aurora: [24, () => ({ x: R(0, W), y: R(0, H * 0.6), vx: 0, vy: 0, r: R(0.6, 1.7), sway: 0, twinkle: R(0, 6), c: '#dfffee' })],
  };

  function size() {
    W = canvas.width = window.innerWidth;
    H = canvas.height = window.innerHeight;
  }
  window.addEventListener('resize', size);

  function drawAurora(t) {
    [[150, 0.16], [175, 0.13], [280, 0.1]].forEach(([hue, alpha], k) => {
      const base = H * (0.16 + k * 0.09);
      const g = ctx.createLinearGradient(0, base - 60, 0, base + H * 0.34);
      g.addColorStop(0, `hsla(${hue},90%,65%,0)`);
      g.addColorStop(0.25, `hsla(${hue},90%,62%,${alpha * 2})`);
      g.addColorStop(1, `hsla(${hue},90%,55%,0)`);
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.moveTo(0, H);
      for (let x = 0; x <= W + 30; x += 30) ctx.lineTo(x, base + Math.sin(x / 190 + t * 0.5 + k * 2) * 42 + Math.sin(x / 70 - t * 0.8) * 10);
      ctx.lineTo(W + 30, H);
      ctx.fill();
    });
  }
  // Lightning: a bolt with a soft glow, many seconds apart, so it never strobes
  function drawBolt(t) {
    if (!nextBolt) nextBolt = t + R(2, 5);
    if (t > nextBolt) {
      let x = R(W * 0.15, W * 0.85);
      let y = 0;
      const pts = [[x, y]];
      while (y < H * 0.7) { x += R(-45, 45); y += R(25, 60); pts.push([x, y]); }
      bolt = { pts, at: t };
      nextBolt = t + R(8, 15);
    }
    if (!bolt) return;
    const a = 1 - (t - bolt.at) / 0.7;
    if (a <= 0) { bolt = null; return; }
    ctx.fillStyle = `rgba(190,210,255,${0.13 * a})`;
    ctx.fillRect(0, 0, W, H);
    ctx.strokeStyle = `rgba(235,242,255,${a})`;
    ctx.shadowColor = '#9fc3ff';
    ctx.shadowBlur = 22;
    ctx.lineWidth = 3;
    ctx.beginPath();
    bolt.pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    ctx.stroke();
    ctx.shadowBlur = 0;
  }

  function frame(ms) {
    raf = requestAnimationFrame(frame);
    if (ms - last < 30) return; // about 30 frames a second is plenty, and kind to tablets
    const dt = Math.min(0.1, (ms - last) / 1000);
    last = ms;
    const t = ms / 1000;
    ctx.clearRect(0, 0, W, H);
    if (now.weather === 'aurora') drawAurora(t);
    const make = KINDS[now.weather][1];
    parts.forEach((p, i) => {
      if (p.swirl !== undefined) { // around the funnel, wider at the top
        p.swirl += p.spin * dt;
        p.y += p.lift * dt;
        if (p.y < -10) p.y = H + 10;
        const wide = 30 + (1 - p.y / H) * W * 0.28;
        const cx = W / 2 + Math.sin(t * 0.4) * W * 0.18;
        ctx.globalAlpha = Math.cos(p.swirl) > 0 ? 0.8 : 0.35;
        ctx.fillStyle = p.c;
        ctx.beginPath();
        ctx.arc(cx + Math.sin(p.swirl) * wide, p.y, p.r, 0, 7);
        ctx.fill();
        ctx.globalAlpha = 1;
        return;
      }
      p.x += (p.vx + (p.sway ? Math.sin(t * 1.4 + i) * p.sway : 0)) * dt;
      p.y += p.vy * dt;
      if (p.puff) {
        if (p.x < -p.puff || p.x > W + p.puff) p.vx *= -1;
        const g = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, p.puff);
        g.addColorStop(0, `rgba(215,225,230,${p.a})`);
        g.addColorStop(1, 'rgba(215,225,230,0)');
        ctx.fillStyle = g;
        ctx.fillRect(p.x - p.puff, p.y - p.puff, p.puff * 2, p.puff * 2);
        return;
      }
      if (p.y > H + 200 || p.y < -H * 1.5 || (p.vy < 0 && p.y < -20) || p.x < -260) {
        parts[i] = Object.assign(make(), p.fire ? {} : { y: p.vy < 0 ? H + 10 : -20 });
        return;
      }
      if (p.len) {
        const sp = Math.hypot(p.vx, p.vy);
        const tx = p.x - (p.vx / sp) * p.len;
        const ty = p.y - (p.vy / sp) * p.len;
        if (p.fire) {
          const g = ctx.createLinearGradient(p.x, p.y, tx, ty);
          g.addColorStop(0, '#fff3cf');
          g.addColorStop(0.2, p.c);
          g.addColorStop(1, 'rgba(255,90,30,0)');
          ctx.strokeStyle = g;
        } else ctx.strokeStyle = p.c;
        ctx.lineWidth = p.w;
        ctx.beginPath();
        ctx.moveTo(p.x, p.y);
        ctx.lineTo(tx, ty);
        ctx.stroke();
        return;
      }
      ctx.globalAlpha = p.twinkle !== undefined ? 0.35 + 0.45 * Math.abs(Math.sin(t * 0.9 + p.twinkle)) : 1;
      ctx.fillStyle = p.c;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.r, 0, 7);
      ctx.fill();
      ctx.globalAlpha = 1;
    });
    if (now.weather === 'storm') drawBolt(t);
  }

  function restart() {
    cancelAnimationFrame(raf);
    raf = 0;
    bolt = null;
    nextBolt = 0;
    size();
    const k = now.motion && KINDS[now.weather];
    if (!k) { parts = []; return; }
    parts = Array.from({ length: Math.round(k[0] * Math.min(1, Math.max(0.5, W / 1200))) }, k[1]);
    last = performance.now();
    raf = requestAnimationFrame(frame);
  }

  function set(next) {
    const body = document.body;
    if (next.weather !== now.weather || next.motion !== now.motion) {
      if (now.weather) body.classList.remove(`wx-${now.weather}`);
      if (next.weather) body.classList.add(`wx-${next.weather}`);
      now.weather = next.weather;
      now.motion = next.motion;
      body.classList.toggle('wx', !!now.weather);
      body.classList.toggle('still', !now.motion);
      restart();
    }
    ['bomb', 'boss'].forEach((k) => {
      if (next[k] === now[k]) return;
      if (now[k]) body.classList.remove(`${k}-${now[k]}`);
      if (next[k]) body.classList.add(`${k}-${next[k]}`);
      now[k] = next[k];
    });
  }

  // One-off full-screen moments: boom, rage, insane, win, crack
  let flashTimer = null;
  function flash(kind, label) {
    const el = document.getElementById('flash');
    clearTimeout(flashTimer);
    const bits = now.motion ? Array.from({ length: 26 }, () => `<i style="--a:${Math.round(R(0, 360))}deg;--d:${Math.round(R(25, 75))}vmax;--s:${R(6, 20).toFixed(0)}px;--t:${R(0, 0.15).toFixed(2)}s"></i>`).join('') : '';
    el.className = `flash k-${kind}`;
    el.innerHTML = `<span class="fl-ring"></span>${bits}<b></b>`;
    el.querySelector('b').textContent = label || '';
    document.body.classList.remove('quake');
    if (now.motion && kind !== 'win') { void document.body.offsetWidth; document.body.classList.add('quake'); }
    flashTimer = setTimeout(() => { el.className = ''; el.innerHTML = ''; document.body.classList.remove('quake'); }, kind === 'crack' ? 900 : 2000);
  }

  window.CMStage = { set, flash, state: () => Object.assign({ running: !!raf, parts: parts.length }, now) };
  if (!stage) window.CMStage = { set() {}, flash() {}, state: () => ({}) };
})();
