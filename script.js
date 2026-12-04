/* =====================================================================
   TOWER DEFENSE — script.js
   ---------------------------------------------------------------------
   What this file does (top to bottom):
     1. Settings + small helpers (storage, sound, vibration)
     2. The maps: a winding road on a 10 x 10 grid
     3. Game state (gold, lives, towers, monsters, shots)
     4. Rules: building, upgrading, waves, towers shooting, monsters walking
     5. Drawing everything on the <canvas> (all the art is drawn with code)
     6. Input: mouse / touch taps on the grid, plus the keyboard
     7. Overlay card, HUD, shop, scoreboard, buttons, and start-up

   Coordinates: the play area is a fixed "logical" size of 600 x 600 units,
   split into a 10 x 10 grid of 60-unit squares ("cells"). The canvas is
   scaled to fit the screen, so the same numbers work on a phone and on a
   desktop.

   How the game works: monsters walk along the brown road toward your
   castle. Spend gold on towers (built on grass squares) to stop them.
   Each monster that reaches the castle costs lives. Between waves you can
   build and upgrade in peace; press "Send wave" when you are ready.
   Survive all 15 waves to win.
   ===================================================================== */
(() => {
  'use strict';

  /* ---------------------------------------------------------------
     1. SETTINGS
     --------------------------------------------------------------- */
  const W = 600, H = 600;            // logical play-area size
  const CELL = 60, N = 10;           // grid: N x N squares of CELL units
  const WAVES = 15;                  // waves to survive
  const SELL_BACK = 0.7;             // you get 70% of what you spent on a tower when you sell it
  const STEP = 1 / 60;               // the game advances in 1/60-second steps

  // Difficulty: gold/lives to start with, and a multiplier on monster health.
  const DIFFS = {
    easy:   { gold: 160, lives: 25, hp: 0.8,  label: 'Easy' },
    normal: { gold: 120, lives: 20, hp: 1.0,  label: 'Normal' },
    hard:   { gold: 110, lives: 14, hp: 1.2, label: 'Hard' }
  };

  // Towers. Each has 3 levels: arrays hold the value for level 1, 2 and 3.
  //  range = how far it can shoot · dmg = damage per shot · cd = seconds between shots
  const TOWERS = {
    archer: { name: 'Archer', icon: '🏹', cost: 50,  range: [100, 110, 120], dmg: [9, 15, 24],   cd: [0.55, 0.45, 0.36], color: '#4fae5b', info: 'Fast and cheap. Good all-rounder.' },
    cannon: { name: 'Cannon', icon: '💣', cost: 90,  range: [90, 98, 106],   dmg: [26, 42, 68],  cd: [1.6, 1.5, 1.4],    color: '#5b6070', splash: [36, 42, 50], info: 'Slow shots that blast groups.' },
    frost:  { name: 'Frost',  icon: '❄️', cost: 70,  range: [85, 93, 101],   dmg: [2, 4, 6],     cd: [0.9, 0.8, 0.7],    color: '#5ec8f2', slow: [0.4, 0.5, 0.6], hits: [2, 3, 4], info: 'Slows several monsters down.' },
    zap:    { name: 'Zap',    icon: '⚡', cost: 110, range: [92, 100, 108],  dmg: [14, 22, 34],  cd: [1.1, 1.0, 0.9],    color: '#b57bff', chain: [3, 4, 5], info: 'Lightning jumps between monsters.' }
  };
  const TOWER_ORDER = ['archer', 'cannon', 'frost', 'zap'];
  const upgradeCost = (type, lvl) => Math.round(TOWERS[type].cost * (lvl === 1 ? 0.7 : 1.1));   // cost to go from level lvl to lvl+1

  // Monsters. speed = units per second · reward = gold when defeated · life = lives lost if it reaches the castle.
  const MONSTERS = {
    slime:  { hp: 30,  speed: 48, reward: 5,  life: 1, r: 11, color: '#6fd05a' },
    runner: { hp: 20,  speed: 88, reward: 4,  life: 1, r: 9,  color: '#ffb340' },
    brute:  { hp: 130, speed: 34, reward: 13, life: 2, r: 15, color: '#d9604a' },
    boss:   { hp: 650, speed: 30, reward: 70, life: 5, r: 20, color: '#9b5de5' }
  };

  // The maps. wp = waypoints as [column, row]; the road runs in straight lines between them.
  // rocks = grass squares you can't build on. Monsters enter from the left edge at the first waypoint and the castle sits at the last one.
  const MAPS = [
    { name: 'Winding Road', wp: [[0, 1], [7, 1], [7, 4], [2, 4], [2, 7], [9, 7]], rocks: [[4, 2], [4, 6], [8, 3], [5, 9], [0, 8], [9, 5]] },
    { name: 'The Snake',    wp: [[0, 8], [3, 8], [3, 5], [0, 5], [0, 2], [6, 2], [6, 6], [9, 6]], rocks: [[8, 1], [4, 4], [1, 7], [5, 8], [8, 4], [9, 9]] },
    { name: 'Castle Spiral', wp: [[0, 0], [9, 0], [9, 9], [1, 9], [1, 2], [7, 2], [7, 7], [4, 7], [4, 4]], rocks: [[3, 5], [5, 5], [8, 8], [3, 8], [0, 6], [5, 3]] }
  ];

  /* ---------------------------------------------------------------
     Tiny helpers
     --------------------------------------------------------------- */
  const $ = id => document.getElementById(id);
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const rnd = (a, b) => a + Math.random() * (b - a);
  const dist = (ax, ay, bx, by) => Math.hypot(ax - bx, ay - by);
  const key = (c, r) => c + ',' + r;

  // Safe localStorage wrapper: private browsing or blocked storage must never break the game.
  const store = {
    get(k, d) { try { const v = localStorage.getItem(k); return v === null ? d : JSON.parse(v); } catch (e) { return d; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* ignore */ } }
  };

  // Build a DOM element in one line: el('div','cls','text').
  function el(tag, cls, text) {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined) n.textContent = text;
    return n;
  }

  /* ---------------------------------------------------------------
     SOUND — made with the Web Audio API (no sound files needed).
     The AudioContext is created lazily on the first tap/click, because
     browsers only allow audio after a user gesture.
     --------------------------------------------------------------- */
  let actx = null;
  let soundOn = true;
  function audio() {
    if (!actx) {
      try { actx = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { actx = null; }
    }
    if (actx && actx.state === 'suspended') actx.resume();
    return actx;
  }
  // Play one short beep: freq (Hz), dur (s), options for wave type, volume, delay and pitch slide.
  function tone(freq, dur, o = {}) {
    if (!soundOn) return;
    const a = audio(); if (!a) return;
    const t0 = a.currentTime + (o.delay || 0);
    const osc = a.createOscillator(), g = a.createGain();
    osc.type = o.type || 'square';
    osc.frequency.setValueAtTime(freq, t0);
    if (o.slide) osc.frequency.exponentialRampToValueAtTime(Math.max(30, o.slide), t0 + dur);
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(o.vol || 0.08, t0 + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    osc.connect(g); g.connect(a.destination);
    osc.start(t0); osc.stop(t0 + dur + 0.02);
  }
  // Shots fire a lot, so each kind of shot sound is limited to a few per second.
  const lastPlay = {};
  function limited(name, gap, fn) { const now = Date.now(); if (now - (lastPlay[name] || 0) < gap) return; lastPlay[name] = now; fn(); }
  const sfx = {
    build()   { tone(330, 0.08, { type: 'triangle', vol: 0.09 }); tone(495, 0.1, { type: 'triangle', vol: 0.09, delay: 0.07 }); },
    upgrade() { [392, 523, 659].forEach((f, i) => tone(f, 0.1, { type: 'triangle', vol: 0.09, delay: i * 0.07 })); },
    sell()    { tone(500, 0.12, { type: 'triangle', vol: 0.08, slide: 250 }); },
    deny()    { tone(150, 0.14, { type: 'sawtooth', vol: 0.06 }); },
    arrow()   { limited('arrow', 90, () => tone(900, 0.05, { type: 'triangle', vol: 0.025, slide: 500 })); },
    boom()    { limited('boom', 120, () => tone(110, 0.2, { type: 'sawtooth', vol: 0.07, slide: 45 })); },
    frost()   { limited('frost', 150, () => tone(1300, 0.12, { type: 'sine', vol: 0.03, slide: 800 })); },
    zap()     { limited('zap', 120, () => tone(700, 0.1, { type: 'sawtooth', vol: 0.03, slide: 200 })); },
    coin()    { limited('coin', 60, () => tone(1200, 0.07, { type: 'sine', vol: 0.04 })); },
    leak()    { tone(200, 0.3, { type: 'sawtooth', vol: 0.09, slide: 70 }); },
    horn()    { tone(220, 0.35, { type: 'sawtooth', vol: 0.06 }); tone(330, 0.4, { type: 'sawtooth', vol: 0.06, delay: 0.15 }); },
    clear()   { [523, 659, 784].forEach((f, i) => tone(f, 0.12, { type: 'triangle', delay: i * 0.09, vol: 0.09 })); },
    win()     { [523, 659, 784, 1047, 1319].forEach((f, i) => tone(f, 0.18, { type: 'triangle', delay: i * 0.11, vol: 0.1 })); },
    lose()    { [392, 330, 262, 196].forEach((f, i) => tone(f, 0.25, { type: 'triangle', delay: i * 0.18, vol: 0.09 })); }
  };
  // Short vibration on phones that support it (ignored elsewhere).
  const buzz = ms => { try { if (navigator.vibrate) navigator.vibrate(ms); } catch (e) { /* ignore */ } };
  // Unlock audio on the very first touch/click.
  document.addEventListener('pointerdown', () => audio(), { once: true });

  /* ---------------------------------------------------------------
     Saved data: your choices (difficulty, map, sound) and the scoreboard.
     Best wave is kept separately for each difficulty.
     --------------------------------------------------------------- */
  const prefs = Object.assign({ diff: 'normal', map: 0, sound: true }, store.get('td-prefs', {}));
  const data  = Object.assign({ best: {}, games: 0, wins: 0 }, store.get('td-data', {}));
  if (!DIFFS[prefs.diff]) prefs.diff = 'normal';
  if (!(prefs.map >= 0 && prefs.map < MAPS.length)) prefs.map = 0;
  soundOn = prefs.sound !== false;
  const savePrefs = () => store.set('td-prefs', prefs);
  const saveData  = () => store.set('td-data', data);
  const diff = () => DIFFS[prefs.diff];
  const bestWave = () => data.best[prefs.diff] || 0;

  /* ---------------------------------------------------------------
     2. THE MAPS
     buildMap() turns the waypoints into: the list of road squares, a set for quick "is this road?" checks,
     and the route (points the monsters walk through, with distances) — one point at the centre of each road square.
     --------------------------------------------------------------- */
  function buildMap(def) {
    const cells = [];
    const [c0, r0] = def.wp[0];
    cells.push([c0, r0]);
    for (let i = 1; i < def.wp.length; i++) {
      let [c, r] = def.wp[i - 1];
      const [tc, tr] = def.wp[i], dc = Math.sign(tc - c), dr = Math.sign(tr - r);
      while (c !== tc || r !== tr) { c += dc; r += dr; cells.push([c, r]); }
    }
    const road = new Set(cells.map(([c, r]) => key(c, r)));
    const rocks = new Set(def.rocks.map(([c, r]) => key(c, r)));
    // Route points: start just off the left edge, then the centre of every road square.
    const route = [{ x: -CELL / 2, y: r0 * CELL + CELL / 2 }].concat(cells.map(([c, r]) => ({ x: c * CELL + CELL / 2, y: r * CELL + CELL / 2 })));
    const cum = [0];
    for (let i = 1; i < route.length; i++) cum.push(cum[i - 1] + dist(route[i].x, route[i].y, route[i - 1].x, route[i - 1].y));
    return { name: def.name, cells, road, rocks, route, cum, length: cum[cum.length - 1], castle: cells[cells.length - 1] };
  }
  const MAP_DATA = MAPS.map(buildMap);
  let map = MAP_DATA[prefs.map];

  /* ---------------------------------------------------------------
     3. GAME STATE
     status: 'ready' (start card) → 'build' (between waves) ⇄ 'wave' (monsters walking) → 'over' (won or lost). 'paused' can happen during build/wave.
     --------------------------------------------------------------- */
  const S = {
    status: 'ready', resumeTo: 'build',
    gold: 0, lives: 0, wave: 1, cleared: 0, kills: 0,
    towers: [], mons: [], shots: [], fx: [], parts: [], popups: [],
    spawnList: [], waveT: 0, spawnI: 0,    // the monsters still to appear this wave, and the wave clock
    speed: 1,                              // 1× or 2× game speed
    build: null,                           // tower type chosen in the shop (or null)
    sel: null,                             // tower you tapped (to upgrade/sell)
    cur: { c: 0, r: 0, on: false },        // grid square under the mouse / keyboard cursor
    won: false, time: 0, shake: 0, flash: 0
  };

  const towerAt = (c, r) => S.towers.find(t => t.c === c && t.r === r);
  const canBuildAt = (c, r) => c >= 0 && r >= 0 && c < N && r < N && !map.road.has(key(c, r)) && !map.rocks.has(key(c, r)) && !towerAt(c, r);
  const stat = (t, name) => TOWERS[t.type][name][t.lvl - 1];

  /* ---------------------------------------------------------------
     4. RULES
     --------------------------------------------------------------- */
  // ----- building, upgrading, selling -----
  function tryBuild(type, c, r) {
    const def = TOWERS[type];
    if (!canBuildAt(c, r)) { sfx.deny(); return false; }
    if (S.gold < def.cost) { sfx.deny(); popup('Need ' + def.cost + ' gold', c * CELL + CELL / 2, r * CELL, '#ff8a80'); return false; }
    S.gold -= def.cost;
    S.towers.push({ type, c, r, x: c * CELL + CELL / 2, y: r * CELL + CELL / 2, lvl: 1, cool: 0.2, ang: -Math.PI / 2, spent: def.cost, flash: 0 });
    sfx.build(); burst(c * CELL + CELL / 2, r * CELL + CELL / 2, 8, '#e8f5c8');
    updateHud(); updateShop();
    return true;
  }
  function upgradeTower(t) {
    if (!t || t.lvl >= 3) return false;
    const cost = upgradeCost(t.type, t.lvl);
    if (S.gold < cost) { sfx.deny(); popup('Need ' + cost + ' gold', t.x, t.y - 30, '#ff8a80'); return false; }
    S.gold -= cost; t.spent += cost; t.lvl++; t.flash = 0.4;
    sfx.upgrade(); burst(t.x, t.y, 12, '#ffe27a'); popup('Level ' + t.lvl + '!', t.x, t.y - 30, '#ffe27a');
    updateHud(); updateShop(); updateInfo();
    return true;
  }
  function sellTower(t) {
    if (!t) return;
    const back = Math.floor(t.spent * SELL_BACK);
    S.gold += back; S.towers.splice(S.towers.indexOf(t), 1);
    if (S.sel === t) S.sel = null;
    sfx.sell(); popup('+' + back, t.x, t.y - 20, '#ffd54a'); burst(t.x, t.y, 8, '#cfd8dc');
    updateHud(); updateShop(); updateInfo();
  }

  // ----- waves -----
  // What appears in wave n: a list of { t: seconds after the wave starts, type }, sorted by time. Waves get bigger and add tougher monsters.
  function waveList(n) {
    const list = [];
    const add = (type, count, gap, start) => { for (let i = 0; i < count; i++) list.push({ t: start + i * gap, type }); };
    add('slime', 4 + n * 2, 0.75, 0);
    if (n >= 3) add('runner', 2 + n, 0.55, 3);
    if (n >= 5) add('brute', Math.floor((n - 3) / 2), 1.8, 5);
    if (n % 5 === 0) add('boss', n === WAVES ? 2 : 1, 6, 8);
    return list.sort((a, b) => a.t - b.t);
  }
  const hpFor = (type, n) => Math.round(MONSTERS[type].hp * (1 + 0.24 * (n - 1)) * diff().hp);

  function startWave() {
    if (S.status !== 'build') return;
    S.status = 'wave';
    S.spawnList = waveList(S.wave); S.spawnI = 0; S.waveT = 0;
    sfx.horn(); popup('Wave ' + S.wave, W / 2, H / 2 - 30, '#ffffff', 1.4);
    updateButtons(); updateHud(); startLoop();
  }
  function spawn(type) {
    const def = MONSTERS[type], hp = hpFor(type, S.wave);
    S.mons.push({ type, hp, max: hp, d: 0, seg: 1, x: map.route[0].x, y: map.route[0].y, slow: 0, slowF: 0, wob: rnd(0, 6), hit: 0 });
  }
  // Position of a monster after walking distance d along the route.
  function placeMonster(m) {
    const R = map.route, cum = map.cum;
    while (m.seg < R.length - 1 && m.d > cum[m.seg]) m.seg++;
    const a = R[m.seg - 1], b = R[m.seg], f = clamp((m.d - cum[m.seg - 1]) / ((cum[m.seg] - cum[m.seg - 1]) || 1), 0, 1);
    m.x = a.x + (b.x - a.x) * f; m.y = a.y + (b.y - a.y) * f;
  }

  // ----- damage -----
  function hurt(m, dmg) {
    if (m.dead) return;
    m.hp -= dmg; m.hit = 0.1;
    if (m.hp <= 0) {
      m.dead = true; S.kills++;
      const def = MONSTERS[m.type];
      S.gold += def.reward; sfx.coin();
      popup('+' + def.reward, m.x, m.y - def.r - 4, '#ffd54a');
      burst(m.x, m.y, m.type === 'boss' ? 24 : 8, def.color);
      if (m.type === 'boss') { S.shake = 0.5; buzz(60); }
      updateHud(); updateShop(); updateInfo();
    }
  }
  // Monsters in range of a tower, the furthest-along first (the ones closest to the castle).
  function targetsFor(t, n) {
    const range = stat(t, 'range');
    return S.mons.filter(m => !m.dead && dist(t.x, t.y, m.x, m.y) <= range + MONSTERS[m.type].r * 0.5).sort((a, b) => b.d - a.d).slice(0, n);
  }
  function fire(t) {
    const type = t.type, tg = targetsFor(t, 1)[0];
    if (!tg) return false;
    t.ang = Math.atan2(tg.y - t.y, tg.x - t.x);
    const dmg = stat(t, 'dmg');
    if (type === 'archer') { S.shots.push({ kind: 'arrow', x: t.x, y: t.y, tgt: tg, dmg, speed: 420 }); sfx.arrow(); }
    else if (type === 'cannon') { S.shots.push({ kind: 'shell', x: t.x, y: t.y, tgt: tg, tx: tg.x, ty: tg.y, dmg, splash: stat(t, 'splash'), speed: 250 }); sfx.boom(); }
    else if (type === 'frost') {
      const list = targetsFor(t, stat(t, 'hits'));
      list.forEach(m => { hurt(m, dmg); m.slow = 1.8; m.slowF = Math.max(m.slowF, stat(t, 'slow')); S.fx.push({ kind: 'beam', x1: t.x, y1: t.y, x2: m.x, y2: m.y, life: 0.18, max: 0.18, color: '#9be7ff' }); });
      S.fx.push({ kind: 'ring', x: t.x, y: t.y, r: 10, to: stat(t, 'range'), life: 0.3, max: 0.3, color: '#9be7ff' });
      sfx.frost();
    } else if (type === 'zap') {
      // Lightning: hit the target, then jump to the nearest other monster (within 70 units), up to the tower's chain length.
      const hit = [tg]; let from = tg;
      while (hit.length < stat(t, 'chain')) {
        const next = S.mons.filter(m => !m.dead && !hit.includes(m) && dist(from.x, from.y, m.x, m.y) <= 70).sort((a, b) => dist(from.x, from.y, a.x, a.y) - dist(from.x, from.y, b.x, b.y))[0];
        if (!next) break; hit.push(next); from = next;
      }
      let px = t.x, py = t.y;
      hit.forEach(m => { S.fx.push({ kind: 'beam', x1: px, y1: py, x2: m.x, y2: m.y, life: 0.2, max: 0.2, color: '#e0c2ff', jag: true }); hurt(m, dmg); px = m.x; py = m.y; });
      sfx.zap();
    }
    return true;
  }
  function explode(x, y, r, dmg) {
    S.fx.push({ kind: 'boom', x, y, r: 6, to: r, life: 0.3, max: 0.3 });
    S.mons.forEach(m => { if (!m.dead && dist(x, y, m.x, m.y) <= r + MONSTERS[m.type].r * 0.5) hurt(m, dmg); });
    burst(x, y, 10, '#ffb04a');
  }

  // ----- particles, popups -----
  function burst(x, y, n, color) { for (let i = 0; i < n; i++) S.parts.push({ x, y, vx: rnd(-80, 80), vy: rnd(-80, 80), life: rnd(0.25, 0.5), max: 0.5, r: rnd(1.5, 3), color }); }
  function popup(text, x, y, color, life) { S.popups.push({ text, x, y, color: color || '#fff', life: life || 0.9, max: life || 0.9 }); }

  // ----- one step of the game -----
  function step(dt) {
    // Visual-only timers always run.
    S.time += dt;
    if (S.status !== 'wave' && S.status !== 'build') return;
    // Towers cool down and fire.
    for (const t of S.towers) {
      t.cool -= dt; if (t.flash > 0) t.flash -= dt;
      if (t.cool <= 0 && S.mons.length && fire(t)) t.cool = stat(t, 'cd');
    }
    if (S.status === 'wave') {
      // Bring in monsters on schedule.
      S.waveT += dt;
      while (S.spawnI < S.spawnList.length && S.spawnList[S.spawnI].t <= S.waveT) spawn(S.spawnList[S.spawnI++].type);
    }
    // Monsters walk.
    for (const m of S.mons) {
      if (m.dead) continue;
      if (m.slow > 0) m.slow -= dt;
      if (m.hit > 0) m.hit -= dt;
      m.d += MONSTERS[m.type].speed * (m.slow > 0 ? 1 - m.slowF : 1) * dt;
      if (m.slow <= 0) m.slowF = 0;
      if (m.d >= map.length - CELL / 2) {                  // reached the castle
        m.dead = true; m.leaked = true;
        S.lives -= MONSTERS[m.type].life; S.flash = 0.35; S.shake = 0.3; sfx.leak(); buzz(80);
        popup('-' + MONSTERS[m.type].life + ' ❤', m.x, m.y - 14, '#ff6b6b');
      } else placeMonster(m);
    }
    // Shots fly.
    for (const s of S.shots) {
      if (s.tgt && !s.tgt.dead) { s.tx = s.tgt.x; s.ty = s.tgt.y; }
      const d = dist(s.x, s.y, s.tx !== undefined ? s.tx : s.tgt.x, s.ty !== undefined ? s.ty : s.tgt.y);
      const tx = s.tx !== undefined ? s.tx : s.tgt.x, ty = s.ty !== undefined ? s.ty : s.tgt.y;
      const move = s.speed * dt;
      if (d <= move + 4) {
        s.done = true;
        if (s.kind === 'arrow') { if (s.tgt && !s.tgt.dead) hurt(s.tgt, s.dmg); }
        else explode(tx, ty, s.splash, s.dmg);
      } else { s.ang = Math.atan2(ty - s.y, tx - s.x); s.x += Math.cos(s.ang) * move; s.y += Math.sin(s.ang) * move; }
    }
    S.shots = S.shots.filter(s => !s.done && (s.kind !== 'arrow' || (s.tgt && !s.tgt.dead)));
    S.mons = S.mons.filter(m => !m.dead);
    if (S.lives <= 0) { S.lives = 0; endGame(false); return; }
    // Wave finished: every monster has appeared and none are left.
    if (S.status === 'wave' && S.spawnI >= S.spawnList.length && S.mons.length === 0) waveCleared();
  }
  // Visual effects age (runs every frame, even when the game is paused or over, so they finish nicely).
  function stepFx(dt) {
    for (const p of S.parts) { p.x += p.vx * dt; p.y += p.vy * dt; p.life -= dt; }
    S.parts = S.parts.filter(p => p.life > 0);
    for (const p of S.popups) { p.y -= 24 * dt; p.life -= dt; }
    S.popups = S.popups.filter(p => p.life > 0);
    for (const f of S.fx) f.life -= dt;
    S.fx = S.fx.filter(f => f.life > 0);
    if (S.shake > 0) S.shake -= dt;
    if (S.flash > 0) S.flash -= dt;
  }

  function waveCleared() {
    S.cleared = S.wave;
    const bonus = 20 + S.wave * 5;
    S.gold += bonus;
    if (S.wave >= WAVES) { endGame(true); return; }
    S.wave++; S.status = 'build'; S.shots.length = 0;
    sfx.clear(); popup('Wave cleared! +' + bonus, W / 2, H / 2 - 30, '#ffe27a', 1.5);
    updateHud(); updateShop(); updateButtons();
  }

  function endGame(won) {
    S.status = 'over'; S.won = won;
    S.build = null; S.sel = null;
    data.games++; if (won) data.wins++;
    const reached = won ? WAVES : S.cleared;
    const isBest = reached > bestWave();
    if (isBest) data.best[prefs.diff] = reached;
    saveData();
    won ? sfx.win() : sfx.lose();
    updateHud(); updateStats(); updateButtons(); updateShop(); updateInfo();
    showOverlay(won ? 'You saved the castle! 🏰' : 'The castle fell!', [
      won ? 'All ' + WAVES + ' waves defeated with ' + S.lives + ' ' + (S.lives === 1 ? 'life' : 'lives') + ' left.' : 'You held out for ' + reached + ' of ' + WAVES + ' waves.',
      'Monsters defeated: ' + S.kills + (isBest && reached > 0 ? ' · new best! 🎉' : ''),
      'Best (' + diff().label + '): ' + bestWave() + ' / ' + WAVES + ' waves'
    ], [
      { label: 'Play again', fn: () => newGame(true) },
      { label: 'Change map', fn: () => newGame(false), alt: true }
    ]);
  }

  /* ---------------------------------------------------------------
     5. DRAWING
     The canvas is resized to fit its wrapper, and scaled by devicePixelRatio
     so lines stay crisp on retina/phone screens. In tests (no canvas support) ctx is null and we skip drawing.
     The grass, road and castle never change, so they are painted once onto a hidden "layer" canvas
     and just copied each frame (much faster, saves phone battery).
     --------------------------------------------------------------- */
  const canvas = $('board');
  const ctx = canvas && canvas.getContext ? canvas.getContext('2d') : null;
  const mapLayer = document.createElement('canvas');
  let scale = 1;       // canvas pixels per logical unit

  function resize() {
    const wrap = $('boardWrap');
    const cssW = wrap.clientWidth || 400;
    const cssH = Math.round(cssW * H / W);
    const dpr = Math.min(window.devicePixelRatio || 1, 3);
    canvas.style.height = cssH + 'px';
    canvas.width = Math.round(cssW * dpr);
    canvas.height = Math.round(cssH * dpr);
    scale = canvas.width / W;
    buildLayer();
    draw();
  }

  function roundRect(g, x, y, w, h, r) {
    g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath();
  }

  // Paint grass squares, the dirt road, rocks/trees, the monsters' gate and your castle onto the hidden layer.
  function buildLayer() {
    mapLayer.width = canvas.width; mapLayer.height = canvas.height;
    const g = mapLayer.getContext && mapLayer.getContext('2d');
    if (!g) return;
    g.setTransform(scale, 0, 0, scale, 0, 0);
    for (let r = 0; r < N; r++) for (let c = 0; c < N; c++) {                      // checkered grass
      g.fillStyle = (c + r) % 2 ? '#62b552' : '#69bd58'; g.fillRect(c * CELL, r * CELL, CELL, CELL);
    }
    for (let i = 0; i < 70; i++) {                                                   // tiny flowers and tufts (fixed pattern)
      const x = (i * 137 + 23) % W, y = (i * 211 + 41) % H;
      if (map.road.has(key(Math.floor(x / CELL), Math.floor(y / CELL)))) continue;
      g.fillStyle = ['#f8f4d0', '#ffd166', '#f4a6c0'][i % 3]; g.beginPath(); g.arc(x, y, 1.8, 0, 7); g.fill();
    }
    // Road: a darker edge, then the sandy middle, following the route.
    g.lineJoin = 'round'; g.lineCap = 'butt';
    const path = () => { g.beginPath(); map.route.forEach((p, i) => i ? g.lineTo(p.x, p.y) : g.moveTo(p.x, p.y)); };
    path(); g.lineWidth = 50; g.strokeStyle = '#8f6a3a'; g.stroke();
    path(); g.lineWidth = 42; g.strokeStyle = '#d8b878'; g.stroke();
    for (let i = 0; i < 90; i++) {                                                   // pebbles on the road
      const k = map.cells[(i * 7) % map.cells.length], x = k[0] * CELL + ((i * 29) % 44) + 8, y = k[1] * CELL + ((i * 53) % 44) + 8;
      g.fillStyle = i % 2 ? '#c4a265' : '#b08d53'; g.beginPath(); g.arc(x, y, 1.6 + (i % 3) * 0.6, 0, 7); g.fill();
    }
    // Rocks and trees on the squares you can't build on.
    [...map.rocks].forEach((k, i) => {
      const [c, r] = k.split(',').map(Number), x = c * CELL + CELL / 2, y = r * CELL + CELL / 2;
      if (i % 2 === 0) {                                                             // tree
        g.fillStyle = 'rgba(0,0,0,.2)'; g.beginPath(); g.ellipse(x + 3, y + 18, 18, 7, 0, 0, 7); g.fill();
        g.fillStyle = '#6b4a2b'; g.fillRect(x - 3, y + 2, 6, 15);
        g.fillStyle = '#2f7d3d'; g.beginPath(); g.arc(x, y - 4, 19, 0, 7); g.fill();
        g.fillStyle = '#3f9a4d'; g.beginPath(); g.arc(x - 5, y - 9, 11, 0, 7); g.fill();
      } else {                                                                        // rock pile
        g.fillStyle = 'rgba(0,0,0,.2)'; g.beginPath(); g.ellipse(x + 2, y + 15, 20, 7, 0, 0, 7); g.fill();
        g.fillStyle = '#8b9096'; g.beginPath(); g.ellipse(x - 5, y + 4, 15, 11, 0, 0, 7); g.fill();
        g.fillStyle = '#a7adb3'; g.beginPath(); g.ellipse(x + 8, y - 2, 12, 10, 0, 0, 7); g.fill();
        g.fillStyle = '#c3c8cd'; g.beginPath(); g.ellipse(x + 5, y - 5, 6, 4, 0, 0, 7); g.fill();
      }
    });
    // Castle on the last road square.
    const [cc, cr] = map.castle, cx = cc * CELL + CELL / 2, cy = cr * CELL + CELL / 2;
    g.fillStyle = 'rgba(0,0,0,.25)'; g.beginPath(); g.ellipse(cx + 3, cy + 22, 28, 9, 0, 0, 7); g.fill();
    g.fillStyle = '#9aa3ad'; g.fillRect(cx - 24, cy - 14, 48, 34);
    g.fillStyle = '#b6bec8'; [-24, -8, 8, 16].forEach(dx => g.fillRect(cx + dx, cy - 21, 8, 8));
    g.fillStyle = '#7c8691'; g.fillRect(cx - 24, cy + 12, 48, 8);
    g.fillStyle = '#5b3d22'; roundRect(g, cx - 8, cy + 0, 16, 20, 8); g.fill();
    g.fillStyle = '#e63946'; g.beginPath(); g.moveTo(cx, cy - 22); g.lineTo(cx + 16, cy - 28); g.lineTo(cx, cy - 34); g.fill();
    g.fillStyle = '#e6e6e6'; g.fillRect(cx - 1, cy - 34, 2, 14);
    // Monsters' gate on the left edge.
    const sy = map.route[0].y;
    g.fillStyle = '#3b2f2a'; roundRect(g, -6, sy - 26, 22, 52, 8); g.fill();
    g.fillStyle = '#16100e'; roundRect(g, -6, sy - 20, 16, 40, 7); g.fill();
  }

  // ----- tower and monster pictures -----
  function drawTowerBody(t, x, y, ghost) {
    const def = TOWERS[t.type], lvl = t.lvl || 1;
    ctx.save(); ctx.translate(x, y);
    ctx.fillStyle = 'rgba(0,0,0,.22)'; ctx.beginPath(); ctx.ellipse(2, 20, 21, 8, 0, 0, 7); ctx.fill();
    ctx.fillStyle = '#7d8590'; ctx.beginPath(); ctx.arc(0, 4, 22, 0, 7); ctx.fill();                  // stone base
    ctx.fillStyle = '#a2abb5'; ctx.beginPath(); ctx.arc(0, 2, 19, 0, 7); ctx.fill();
    const f = t.flash > 0 ? 1 : 0;
    ctx.rotate(t.ang === undefined ? -Math.PI / 2 : t.ang);
    if (t.type === 'archer') {
      ctx.fillStyle = def.color; ctx.beginPath(); ctx.arc(0, 0, 12, 0, 7); ctx.fill();
      ctx.strokeStyle = '#6b4a2b'; ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(6, 0, 12, -1.1, 1.1); ctx.stroke();    // bow
      ctx.strokeStyle = '#fff'; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(6 + 12 * Math.cos(1.1), 12 * Math.sin(1.1)); ctx.lineTo(6 + 12 * Math.cos(1.1), -12 * Math.sin(1.1)); ctx.stroke();
      ctx.fillStyle = '#e9c9a0'; ctx.beginPath(); ctx.arc(0, 0, 5, 0, 7); ctx.fill();
    } else if (t.type === 'cannon') {
      ctx.fillStyle = '#3a3f4a'; roundRect(ctx, -2, -7, 26, 14, 4); ctx.fill();                          // barrel
      ctx.fillStyle = '#272b33'; ctx.fillRect(20, -8, 5, 16);
      ctx.fillStyle = def.color; ctx.beginPath(); ctx.arc(0, 0, 13, 0, 7); ctx.fill();
      ctx.fillStyle = '#8a90a2'; ctx.beginPath(); ctx.arc(-2, -3, 5, 0, 7); ctx.fill();
    } else if (t.type === 'frost') {
      ctx.rotate(-(t.ang === undefined ? -Math.PI / 2 : t.ang));                                           // crystal doesn't spin
      ctx.fillStyle = '#bff1ff'; ctx.beginPath(); ctx.moveTo(0, -17); ctx.lineTo(11, 0); ctx.lineTo(0, 17); ctx.lineTo(-11, 0); ctx.closePath(); ctx.fill();
      ctx.fillStyle = def.color; ctx.beginPath(); ctx.moveTo(0, -17); ctx.lineTo(11, 0); ctx.lineTo(0, 4); ctx.closePath(); ctx.fill();
      ctx.strokeStyle = '#fff'; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.moveTo(0, -17); ctx.lineTo(0, 17); ctx.stroke();
    } else {
      ctx.rotate(-(t.ang === undefined ? -Math.PI / 2 : t.ang));
      ctx.fillStyle = '#3b2d57'; ctx.beginPath(); ctx.arc(0, 0, 13, 0, 7); ctx.fill();
      const pulse = 0.5 + 0.5 * Math.sin(S.time * 6);
      ctx.fillStyle = 'rgba(224,194,255,' + (0.55 + pulse * 0.4) + ')'; ctx.beginPath(); ctx.arc(0, 0, 8, 0, 7); ctx.fill();
      ctx.strokeStyle = def.color; ctx.lineWidth = 2;
      for (let k = 0; k < 3; k++) { const a = S.time * 3 + k * 2.09; ctx.beginPath(); ctx.moveTo(Math.cos(a) * 9, Math.sin(a) * 9); ctx.lineTo(Math.cos(a) * 17, Math.sin(a) * 17); ctx.stroke(); }
    }
    ctx.restore();
    if (f && !ghost) { ctx.fillStyle = 'rgba(255,255,255,.45)'; ctx.beginPath(); ctx.arc(x, y + 3, 22, 0, 7); ctx.fill(); }
    if (!ghost) {                                                                                          // level pips
      ctx.fillStyle = '#ffd54a'; for (let i = 0; i < lvl; i++) { ctx.beginPath(); ctx.arc(x - (lvl - 1) * 4 + i * 8, y + 25, 2.6, 0, 7); ctx.fill(); }
    }
  }

  function drawMonster(m) {
    const def = MONSTERS[m.type], r = def.r, bob = Math.sin(S.time * 8 + m.wob) * 1.6;
    ctx.save(); ctx.translate(m.x, m.y + bob);
    ctx.fillStyle = 'rgba(0,0,0,.22)'; ctx.beginPath(); ctx.ellipse(0, r * 0.8 - bob, r * 0.9, r * 0.35, 0, 0, 7); ctx.fill();
    let body = def.color;
    if (m.slow > 0) body = '#8ed8f5';
    if (m.hit > 0) body = '#ffffff';
    ctx.fillStyle = body;
    if (m.type === 'slime') {
      ctx.beginPath(); ctx.moveTo(-r, r * 0.6); ctx.quadraticCurveTo(-r, -r, 0, -r); ctx.quadraticCurveTo(r, -r, r, r * 0.6); ctx.closePath(); ctx.fill();
    } else if (m.type === 'runner') {
      ctx.beginPath(); ctx.ellipse(0, 0, r * 1.15, r * 0.85, 0, 0, 7); ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,.5)'; ctx.lineWidth = 1.5; for (let i = -1; i <= 1; i++) { ctx.beginPath(); ctx.moveTo(-r * 1.3, i * 4); ctx.lineTo(-r * 2, i * 4); ctx.stroke(); }
    } else if (m.type === 'brute') {
      ctx.beginPath(); ctx.arc(0, 0, r, 0, 7); ctx.fill();
      ctx.fillStyle = '#f1e7d0'; ctx.beginPath(); ctx.moveTo(-r * 0.8, -r * 0.5); ctx.lineTo(-r * 1.1, -r * 1.2); ctx.lineTo(-r * 0.3, -r * 0.8); ctx.fill();
      ctx.beginPath(); ctx.moveTo(r * 0.8, -r * 0.5); ctx.lineTo(r * 1.1, -r * 1.2); ctx.lineTo(r * 0.3, -r * 0.8); ctx.fill();
    } else {
      ctx.beginPath(); ctx.arc(0, 0, r, 0, 7); ctx.fill();
      ctx.fillStyle = '#ffd54a'; ctx.beginPath(); ctx.moveTo(-r * 0.7, -r * 0.8); ctx.lineTo(-r * 0.7, -r * 1.5); ctx.lineTo(-r * 0.3, -r * 1.1); ctx.lineTo(0, -r * 1.6); ctx.lineTo(r * 0.3, -r * 1.1); ctx.lineTo(r * 0.7, -r * 1.5); ctx.lineTo(r * 0.7, -r * 0.8); ctx.closePath(); ctx.fill();
    }
    ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(-r * 0.35, -r * 0.15, r * 0.25, 0, 7); ctx.arc(r * 0.35, -r * 0.15, r * 0.25, 0, 7); ctx.fill();   // eyes
    ctx.fillStyle = '#1b1b2b'; ctx.beginPath(); ctx.arc(-r * 0.3, -r * 0.1, r * 0.11, 0, 7); ctx.arc(r * 0.4, -r * 0.1, r * 0.11, 0, 7); ctx.fill();
    ctx.restore();
    if (m.hp < m.max) {                                                                                    // health bar
      const w = Math.max(18, r * 2);
      ctx.fillStyle = 'rgba(0,0,0,.55)'; ctx.fillRect(m.x - w / 2, m.y - r - 12, w, 4);
      ctx.fillStyle = m.hp / m.max > 0.5 ? '#6bd968' : m.hp / m.max > 0.25 ? '#ffd54a' : '#ff6b6b';
      ctx.fillRect(m.x - w / 2, m.y - r - 12, w * clamp(m.hp / m.max, 0, 1), 4);
    }
  }

  function rangeRing(x, y, r, color) {
    ctx.fillStyle = color; ctx.strokeStyle = 'rgba(255,255,255,.7)'; ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.fill(); ctx.stroke();
  }

  function draw() {
    if (!ctx) return;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    if (mapLayer.width) ctx.drawImage(mapLayer, 0, 0);
    const sh = S.shake > 0 ? S.shake * 14 : 0;
    ctx.setTransform(scale, 0, 0, scale, sh ? rnd(-sh, sh) * scale : 0, sh ? rnd(-sh, sh) * scale : 0);
    // Highlight the squares where the chosen tower can be built.
    if (S.build && (S.status === 'build' || S.status === 'wave')) {
      for (let r = 0; r < N; r++) for (let c = 0; c < N; c++) if (canBuildAt(c, r)) { ctx.fillStyle = 'rgba(255,255,255,.14)'; ctx.fillRect(c * CELL + 3, r * CELL + 3, CELL - 6, CELL - 6); }
    }
    // Range ring of the selected tower.
    if (S.sel) rangeRing(S.sel.x, S.sel.y, stat(S.sel, 'range'), 'rgba(255,255,255,.14)');
    // Towers (top to bottom so lower ones overlap higher ones correctly).
    S.towers.slice().sort((a, b) => a.y - b.y).forEach(t => {
      drawTowerBody(t, t.x, t.y, false);
      if (t === S.sel) { ctx.strokeStyle = '#ffd54a'; ctx.lineWidth = 3; roundRect(ctx, t.c * CELL + 3, t.r * CELL + 3, CELL - 6, CELL - 6, 8); ctx.stroke(); }
    });
    // Ghost tower under the cursor while choosing where to build.
    if (S.build && S.cur.on && S.cur.c >= 0 && S.cur.c < N && S.cur.r >= 0 && S.cur.r < N && S.status !== 'over') {
      const ok = canBuildAt(S.cur.c, S.cur.r) && S.gold >= TOWERS[S.build].cost, x = S.cur.c * CELL + CELL / 2, y = S.cur.r * CELL + CELL / 2;
      rangeRing(x, y, TOWERS[S.build].range[0], ok ? 'rgba(255,255,255,.16)' : 'rgba(255,80,80,.18)');
      ctx.globalAlpha = 0.7; drawTowerBody({ type: S.build, lvl: 1 }, x, y, true); ctx.globalAlpha = 1;
      if (!ok) { ctx.strokeStyle = '#ff6b6b'; ctx.lineWidth = 3; roundRect(ctx, S.cur.c * CELL + 3, S.cur.r * CELL + 3, CELL - 6, CELL - 6, 8); ctx.stroke(); }
    } else if (S.cur.on && !S.build && S.status !== 'over' && S.status !== 'ready') {
      ctx.strokeStyle = 'rgba(255,255,255,.55)'; ctx.lineWidth = 2; roundRect(ctx, S.cur.c * CELL + 3, S.cur.r * CELL + 3, CELL - 6, CELL - 6, 8); ctx.stroke();
    }
    S.mons.slice().sort((a, b) => a.y - b.y).forEach(drawMonster);
    // Shots.
    for (const s of S.shots) {
      if (s.kind === 'arrow') {
        ctx.save(); ctx.translate(s.x, s.y); ctx.rotate(s.ang || 0);
        ctx.strokeStyle = '#6b4a2b'; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(-7, 0); ctx.lineTo(6, 0); ctx.stroke();
        ctx.fillStyle = '#e8e8e8'; ctx.beginPath(); ctx.moveTo(8, 0); ctx.lineTo(3, -3); ctx.lineTo(3, 3); ctx.fill(); ctx.restore();
      } else { ctx.fillStyle = '#2b2d33'; ctx.beginPath(); ctx.arc(s.x, s.y, 5.5, 0, 7); ctx.fill(); ctx.fillStyle = '#6a6f7c'; ctx.beginPath(); ctx.arc(s.x - 1.5, s.y - 1.5, 2, 0, 7); ctx.fill(); }
    }
    // Beams, rings, explosions.
    for (const f of S.fx) {
      const k = clamp(f.life / f.max, 0, 1);
      ctx.globalAlpha = k;
      if (f.kind === 'beam') {
        ctx.strokeStyle = f.color; ctx.lineWidth = f.jag ? 3 : 2; ctx.beginPath(); ctx.moveTo(f.x1, f.y1);
        if (f.jag) { for (let i = 1; i < 5; i++) { const q = i / 5; ctx.lineTo(f.x1 + (f.x2 - f.x1) * q + rnd(-6, 6), f.y1 + (f.y2 - f.y1) * q + rnd(-6, 6)); } }
        ctx.lineTo(f.x2, f.y2); ctx.stroke();
      } else if (f.kind === 'ring') {
        ctx.strokeStyle = f.color; ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(f.x, f.y, f.r + (f.to - f.r) * (1 - k), 0, 7); ctx.stroke();
      } else {
        ctx.fillStyle = '#ffb04a'; ctx.beginPath(); ctx.arc(f.x, f.y, f.r + (f.to - f.r) * (1 - k), 0, 7); ctx.fill();
        ctx.fillStyle = '#fff3c4'; ctx.beginPath(); ctx.arc(f.x, f.y, (f.r + (f.to - f.r) * (1 - k)) * 0.55, 0, 7); ctx.fill();
      }
    }
    ctx.globalAlpha = 1;
    for (const p of S.parts) { ctx.globalAlpha = clamp(p.life / p.max, 0, 1); ctx.fillStyle = p.color; ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, 7); ctx.fill(); }
    ctx.globalAlpha = 1;
    // Popups ("+5", "Wave 3").
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    for (const p of S.popups) {
      ctx.globalAlpha = clamp(p.life / (p.max * 0.5), 0, 1);
      ctx.font = '900 ' + (p.text.length > 6 ? 30 : 18) + 'px Georgia, serif';
      ctx.lineWidth = 4; ctx.strokeStyle = 'rgba(0,0,0,.6)'; ctx.lineJoin = 'round'; ctx.strokeText(p.text, p.x, p.y);
      ctx.fillStyle = p.color; ctx.fillText(p.text, p.x, p.y);
    }
    ctx.globalAlpha = 1;
    if (S.flash > 0) { ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.fillStyle = 'rgba(255,40,40,' + clamp(S.flash, 0, 0.35) * 0.9 + ')'; ctx.fillRect(0, 0, canvas.width, canvas.height); }
  }

  /* ---------------------------------------------------------------
     Animation loop. It runs while the game is on screen and moving (game steps are always 1/60 s, run twice per frame at 2× speed).
     It stops on the menu, when paused and after the game ends, so the page uses no battery then.
     --------------------------------------------------------------- */
  let raf = 0, lastT = 0, acc = 0;
  function frame(t) {
    raf = 0;
    const dt = Math.min(0.05, (t - lastT) / 1000 || 0);    // cap dt so a lag spike can't skip ahead
    lastT = t;
    acc += dt * S.speed;
    while (acc >= STEP) { step(STEP); acc -= STEP; }
    stepFx(dt);
    draw();
    if (S.status === 'wave' || S.status === 'build' || S.parts.length || S.popups.length || S.fx.length || S.flash > 0 || S.shake > 0) raf = requestAnimationFrame(frame);
  }
  function startLoop() {
    if (raf || !window.requestAnimationFrame) return;
    lastT = performance.now();
    raf = requestAnimationFrame(frame);
  }

  /* ---------------------------------------------------------------
     6. INPUT
     --------------------------------------------------------------- */
  // Which grid square is a pointer over?
  function cellOf(e) {
    const r = canvas.getBoundingClientRect();
    return { c: Math.floor((e.clientX - r.left) / r.width * N), r: Math.floor((e.clientY - r.top) / r.height * N) };
  }
  // Press or tap on a square: select a tower there, or build the chosen tower, or clear the selection.
  function useCell(c, r) {
    if (S.status !== 'build' && S.status !== 'wave') return;
    const t = towerAt(c, r);
    if (t) { S.sel = t; S.build = null; }
    else if (S.build) tryBuild(S.build, c, r);
    else S.sel = null;
    updateShop(); updateInfo(); draw();
  }
  canvas.addEventListener('pointermove', e => {
    const p = cellOf(e); S.cur.c = p.c; S.cur.r = p.r; S.cur.on = e.pointerType !== 'touch';
    if (S.status !== 'wave' && S.status !== 'build') return;
    if (!raf) draw();
  });
  canvas.addEventListener('pointerleave', () => { S.cur.on = false; if (!raf) draw(); });
  canvas.addEventListener('pointerdown', e => {
    const p = cellOf(e); S.cur.c = p.c; S.cur.r = p.r; S.cur.on = e.pointerType !== 'touch';
    useCell(p.c, p.r);
  });
  canvas.addEventListener('contextmenu', e => { e.preventDefault(); S.build = null; S.sel = null; updateShop(); updateInfo(); draw(); });

  // Keyboard: 1-4 pick a tower · arrows move the cursor · Enter builds/selects · U upgrades · X sells · Esc cancels · Space starts / sends the next wave · P pauses.
  document.addEventListener('keydown', e => {
    const k = e.key.toLowerCase();
    const onButton = e.target.tagName === 'BUTTON';
    if ((k === ' ' || k === 'enter') && onButton) return;          // let a focused button handle its own press
    if (k === 'p') { e.preventDefault(); if (!e.repeat) togglePause(); return; }
    if (k === ' ') { e.preventDefault(); if (S.status === 'ready') startGame(); else if (S.status === 'build') startWave(); return; }
    if (S.status !== 'build' && S.status !== 'wave') return;
    if (k >= '1' && k <= '4') { selectTower(TOWER_ORDER[+k - 1]); return; }
    if (k === 'escape') { S.build = null; S.sel = null; updateShop(); updateInfo(); draw(); return; }
    if (k === 'u') { upgradeTower(S.sel); draw(); return; }
    if (k === 'x' || k === 'delete' || k === 'backspace') { sellTower(S.sel); draw(); return; }
    const dirs = { arrowleft: [-1, 0], arrowright: [1, 0], arrowup: [0, -1], arrowdown: [0, 1] };
    if (k in dirs) {
      e.preventDefault();
      S.cur.on = true; S.cur.c = clamp(S.cur.c + dirs[k][0], 0, N - 1); S.cur.r = clamp(S.cur.r + dirs[k][1], 0, N - 1);
      if (!raf) draw();
    } else if (k === 'enter') { e.preventDefault(); S.cur.on = true; useCell(S.cur.c, S.cur.r); }
  });
  // Pause automatically if the tab is hidden, so a phone call never costs you the castle.
  document.addEventListener('visibilitychange', () => { if (document.hidden) pauseGame(); });

  /* ---------------------------------------------------------------
     7. OVERLAY, HUD, SHOP, SCOREBOARD, BUTTONS
     --------------------------------------------------------------- */
  const overlay = $('overlay');
  function hideOverlay() { overlay.hidden = true; overlay.textContent = ''; }
  // Show a card over the play area. buttons: [{label, fn, alt}]
  function showOverlay(title, lines, buttons) {
    overlay.textContent = '';
    overlay.appendChild(el('h3', '', title));
    lines.forEach(l => overlay.appendChild(el('p', '', l)));
    const row = el('div', 'row');
    buttons.forEach(b => {
      const btn = el('button', 'btn' + (b.alt ? ' alt' : ''), b.label);
      btn.addEventListener('click', b.fn);
      row.appendChild(btn);
    });
    overlay.appendChild(row);
    overlay.hidden = false;
  }

  // The start card: pick a map, then Start.
  function showReady() {
    showOverlay('Defend the castle!', ['Monsters march along the road to your castle. Build towers on the grass to stop them, upgrade the best ones, and survive ' + WAVES + ' waves.'], [{ label: 'Start game', fn: startGame }]);
    const picker = el('div', 'chips');
    picker.setAttribute('role', 'group'); picker.setAttribute('aria-label', 'Map');
    MAPS.forEach((m, i) => {
      const b = el('button', 'chip-btn', m.name);
      b.setAttribute('aria-pressed', String(i === prefs.map));
      b.addEventListener('click', () => { prefs.map = i; savePrefs(); newGame(false); });
      picker.appendChild(b);
    });
    overlay.insertBefore(picker, overlay.querySelector('.row'));
  }
  function showPaused() {
    showOverlay('Paused', ['The monsters are frozen in place — take a breath.'], [
      { label: 'Resume', fn: resumeGame },
      { label: 'New game', fn: () => newGame(false), alt: true }
    ]);
  }

  // Shop buttons: one per tower, dimmed when you can't afford it.
  function buildShop() {
    const shop = $('shop'); shop.textContent = '';
    TOWER_ORDER.forEach((id, i) => {
      const def = TOWERS[id];
      const b = el('button', 'tower-btn'); b.dataset.tower = id;
      b.setAttribute('aria-label', def.name + ' tower, ' + def.cost + ' gold. ' + def.info + ' Key ' + (i + 1) + '.');
      b.appendChild(el('i', 'ico', def.icon)); b.appendChild(el('span', 'tn', def.name)); b.appendChild(el('b', 'tc', String(def.cost)));
      b.addEventListener('click', () => selectTower(id));
      shop.appendChild(b);
    });
  }
  function selectTower(id) {
    if (S.status !== 'build' && S.status !== 'wave') return;
    S.build = S.build === id ? null : id; S.sel = null;
    updateShop(); updateInfo(); draw();
  }
  function updateShop() {
    document.querySelectorAll('#shop .tower-btn').forEach(b => {
      const id = b.dataset.tower;
      b.setAttribute('aria-pressed', String(S.build === id));
      b.classList.toggle('poor', S.gold < TOWERS[id].cost);
    });
  }
  // The box under the shop: help text, the chosen tower's description, or the selected tower's upgrade/sell buttons.
  function updateInfo() {
    const box = $('tinfo'); box.textContent = '';
    if (S.sel && S.towers.includes(S.sel)) {
      const t = S.sel, def = TOWERS[t.type];
      const head = el('div', 'ti-head'); head.appendChild(el('b', '', def.icon + ' ' + def.name + ' · Level ' + t.lvl)); box.appendChild(head);
      let line = 'Damage ' + stat(t, 'dmg') + ' · Range ' + stat(t, 'range');
      if (def.splash) line += ' · Blast ' + stat(t, 'splash');
      if (def.slow) line += ' · Slow ' + Math.round(stat(t, 'slow') * 100) + '%';
      if (def.chain) line += ' · Jumps ' + stat(t, 'chain');
      box.appendChild(el('p', 'ti-line', line));
      const row = el('div', 'ti-row');
      const up = el('button', 'btn small' + (t.lvl >= 3 ? ' alt' : ''), t.lvl >= 3 ? 'Max level' : 'Upgrade ' + upgradeCost(t.type, t.lvl));
      up.disabled = t.lvl >= 3; up.addEventListener('click', () => { upgradeTower(t); draw(); });
      if (t.lvl < 3 && S.gold < upgradeCost(t.type, t.lvl)) up.classList.add('poor');
      const sell = el('button', 'btn alt small', 'Sell +' + Math.floor(t.spent * SELL_BACK));
      sell.addEventListener('click', () => { sellTower(t); draw(); });
      row.appendChild(up); row.appendChild(sell); box.appendChild(row);
    } else if (S.build) {
      const def = TOWERS[S.build];
      box.appendChild(el('p', 'ti-line', def.icon + ' ' + def.name + ' (' + def.cost + ' gold): ' + def.info + ' Tap a grass square to build it.'));
    } else {
      box.appendChild(el('p', 'ti-line', 'Pick a tower above, then tap a grass square. Tap a tower you built to upgrade or sell it.'));
    }
  }

  function updateHud() {
    $('gold').textContent = S.gold;
    $('lives').textContent = S.lives;
    $('wave').textContent = Math.min(S.wave, WAVES) + '/' + WAVES;
  }
  // Saved scoreboard tiles.
  function updateStats() {
    const box = $('stats'); box.textContent = '';
    [['Best (' + diff().label + ')', bestWave() + '/' + WAVES], ['Games', data.games], ['Wins', data.wins]].forEach(([label, val]) => {
      const t = el('div', 'stat'); t.appendChild(el('span', '', label)); t.appendChild(el('b', '', String(val))); box.appendChild(t);
    });
  }
  // Button labels and the pressed state of the pickers.
  function updateButtons() {
    const labels = { ready: 'Start', build: 'Send wave ' + Math.min(S.wave, WAVES), wave: 'Pause', paused: 'Resume', over: 'Start' };
    $('startBtn').textContent = labels[S.status] || 'Start';
    $('hintText').textContent = 'Keys: 1–4 choose a tower · arrows + Enter build · U upgrade · X sell · Esc cancel · Space sends the next wave · P pauses.';
    $('soundBtn').setAttribute('aria-pressed', String(soundOn));
    $('soundBtn').textContent = soundOn ? '🔊' : '🔇';
    $('speedBtn').textContent = S.speed + '×';
    document.querySelectorAll('#diffSeg button').forEach(x => x.setAttribute('aria-pressed', String(x.dataset.diff === prefs.diff)));
  }

  /* ---------------------------------------------------------------
     Game flow
     --------------------------------------------------------------- */
  // Reset everything for a fresh game on the chosen map. If autoStart is true, begin right away; otherwise show the start card.
  function newGame(autoStart) {
    map = MAP_DATA[prefs.map];
    S.gold = diff().gold; S.lives = diff().lives; S.wave = 1; S.cleared = 0; S.kills = 0;
    S.towers = []; S.mons = []; S.shots = []; S.fx = []; S.parts = []; S.popups = [];
    S.spawnList = []; S.spawnI = 0; S.waveT = 0; S.build = null; S.sel = null; S.won = false;
    S.shake = S.flash = 0; S.status = 'ready';
    buildLayer(); buildShop();
    updateHud(); updateShop(); updateInfo(); updateButtons(); updateStats(); draw();
    if (autoStart) startGame(); else showReady();
  }
  function startGame() {
    audio(); hideOverlay();
    S.status = 'build';
    updateButtons(); updateInfo(); startLoop();
  }
  function pauseGame() {
    if (S.status !== 'wave' && S.status !== 'build') return;
    S.resumeTo = S.status; S.status = 'paused';
    updateButtons(); showPaused(); draw();
  }
  function resumeGame() {
    if (S.status !== 'paused') return;
    S.status = S.resumeTo;
    hideOverlay(); updateButtons(); startLoop();
  }
  function togglePause() {
    if (S.status === 'paused') resumeGame();
    else pauseGame();
  }

  /* ---------------------------------------------------------------
     Button wiring
     --------------------------------------------------------------- */
  $('startBtn').addEventListener('click', () => {
    if (S.status === 'ready') startGame();
    else if (S.status === 'build') startWave();
    else if (S.status === 'over') newGame(true);
    else togglePause();
  });
  $('newBtn').addEventListener('click', () => newGame(false));
  $('speedBtn').addEventListener('click', () => { S.speed = S.speed === 1 ? 2 : 1; updateButtons(); });
  $('soundBtn').addEventListener('click', () => {
    soundOn = !soundOn; prefs.sound = soundOn; savePrefs(); updateButtons();
    if (soundOn) sfx.build();
  });
  // Difficulty picker: changing it starts a fresh game (starting gold, lives and monster health change).
  $('diffSeg').addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return;
    prefs.diff = b.dataset.diff; savePrefs(); newGame(false);
  });
  // Reset scoreboard (asks first so a stray tap can't wipe your record).
  $('resetScores').addEventListener('click', () => {
    if (!window.confirm('Reset your best waves, games played and wins?')) return;
    data.best = {}; data.games = data.wins = 0; saveData(); updateStats();
  });
  window.addEventListener('resize', resize);

  /* ---------------------------------------------------------------
     START-UP
     --------------------------------------------------------------- */
  newGame(false);
  resize();
})();
