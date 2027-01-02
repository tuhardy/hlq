// 战斗页原型 v2：对抗配色 + 无大炮攻击表现（准星 → 发射点 → 弧线弹道 → 落点）。
// 棋盘尺寸：?board=10x7（列×行，7 到 10，默认 9×7）；配色：顶部切换条或 ?palette=rb|nt（仅原型用）。
// 尺寸只在进入页面和窗口尺寸变化时计算，对局中不缩放。规则和 AI 是原型自带的简化版，正式版改用引擎。
(() => {
  const params = new URLSearchParams(location.search);
  const m = /^(\d+)x(\d+)$/.exec(params.get('board') || '');
  const clamp = n => Math.max(7, Math.min(10, n));
  const COLS = m ? clamp(+m[1]) : 9, ROWS = m ? clamp(+m[2]) : 7; // 默认 9×7
  const LETTERS = 'ABCDEFGHIJ';
  const FRAME = 4, MID = 64, GAP = 8, MIN_CELL = 24, MAX_CELL = 42;
  const AI_DELAY = 1300, FLIGHT = 600;
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const $ = (s, el = document) => el.querySelector(s);
  const key = (c, r) => c + ',' + r;
  const coord = (c, r) => LETTERS[c] + (r + 1);
  const NS = 'http://www.w3.org/2000/svg';

  document.body.insertAdjacentHTML('afterbegin', `<svg width="0" height="0" style="position:absolute" aria-hidden="true"><defs>${SVG_DEFS}</defs></svg>`);

  // ---------- 规则（原型简化版） ----------
  function randomFleet() {
    for (let attempt = 0; attempt < 500; attempt++) {
      const used = new Set(), ships = [];
      let ok = true;
      for (const spec of FLEET_TEMPLATE) {
        let placed = false;
        for (let t = 0; t < 300 && !placed; t++) {
          const rot = Math.random() < .5 ? 'h' : 'v';
   const c0 = Math.floor(Math.random() * (rot === 'h' ? COLS - spec.len + 1 : COLS));
          const r0 = Math.floor(Math.random() * (rot === 'v' ? ROWS - spec.len + 1 : ROWS));
   const cells = Array.from({ length: spec.len }, (_, i) => ({ c: c0 + (rot === 'h' ? i : 0), r: r0 + (rot === 'v' ? i : 0) }));
          if (cells.some(p => used.has(key(p.c, p.r)))) continue;
   cells.forEach(p => used.add(key(p.c, p.r)));
   ships.push({ ...spec, rot, c: c0, r: r0, cells, hits: 0, sunk: false });
   placed = true;
        }
        if (!placed) { ok = false; break; }
      }
      if (ok) return ships;
    }
    throw new Error('无法在该棋盘放下舰队');
  }
  const makeSide = () => ({ ships: randomFleet(), shots: new Map() });
  const shipAt = (side, c, r) => side.ships.find(s => s.cells.some(p => p.c === c && p.r === r));
  function attack(side, c, r) {
    const ship = shipAt(side, c, r);
    if (!ship) { side.shots.set(key(c, r), 'miss'); return { result: 'miss' }; }
    ship.hits++;
    side.shots.set(key(c, r), 'hit');
    if (ship.hits === ship.len) {
      ship.sunk = true;
      ship.cells.forEach(p => side.shots.set(key(p.c, p.r), 'sunk'));
      return { result: 'sunk', ship, win: side.ships.every(s => s.sunk) };
    }
    return { result: 'hit', ship };
  }
  function aiPick(side) {
    const free = (c, r) => c >= 0 && r >= 0 && c < COLS && r < ROWS && !side.shots.has(key(c, r));
    const open = [];
    side.shots.forEach((v, k) => { if (v === 'hit') { const [c, r] = k.split(',').map(Number); open.push({ c, r }); } });
    let cand = [];
    if (open.length >= 2) {
      const sameRow = open.every(p => p.r === open[0].r), sameCol = open.every(p => p.c === open[0].c);
      if (sameRow) { const cs = open.map(p => p.c); cand = [{ c: Math.min(...cs) - 1, r: open[0].r }, { c: Math.max(...cs) + 1, r: open[0].r }]; }
      if (sameCol) { const rs = open.map(p => p.r); cand = [{ c: open[0].c, r: Math.min(...rs) - 1 }, { c: open[0].c, r: Math.max(...rs) + 1 }]; }
      cand = cand.filter(p => free(p.c, p.r));
    }
    if (!cand.length && open.length) open.forEach(p => [[1, 0], [-1, 0], [0, 1], [0, -1]].forEach(([dc, dr]) => { if (free(p.c + dc, p.r + dr)) cand.push({ c: p.c + dc, r: p.r + dr }); }));
    if (!cand.length) for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) if ((c + r) % 2 === 0 && free(c, r)) cand.push({ c, r });
    if (!cand.length) for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) if (free(c, r)) cand.push({ c, r });
    return cand[Math.floor(Math.random() * cand.length)];
  }

  // ---------- 界面 ----------
  const stage = $('#stage');
  const fxStage = $('#fx-stage');
  const seas = { enemy: $('#sea-enemy'), own: $('#sea-own') };
  let me, foe, turn, locked, timers = [], stats;

  function buildSea(el, isEnemy) {
    el.innerHTML = `<div class="frame"><div class="inner"><div class="grid" role="grid" aria-label="${isEnemy ? '对方海域' : '己方海域'}"></div><div class="ships"></div></div><div class="fx-layer"></div></div>`;
    const grid = $('.grid', el);
    for (let r = 0; r < ROWS; r++) {
      const row = document.createElement('div');
      row.setAttribute('role', 'row'); row.style.display = 'contents';
      for (let c = 0; c < COLS; c++) {
        const cell = document.createElement(isEnemy ? 'button' : 'div');
        cell.className = 'cell';
        cell.dataset.c = c; cell.dataset.r = r;
        cell.setAttribute('role', 'gridcell');
 cell.setAttribute('aria-label', coord(c, r));
 row.appendChild(cell);
      }
      grid.appendChild(row);
    }
  }
  const cellEl = (sea, c, r) => $(`.cell[data-c="${c}"][data-r="${r}"]`, seas[sea]);
  function addShip(sea, ship, cls = '') {
    const el = document.createElement('div');
    el.className = 'placed-ship ' + cls;
    const u = n => `calc(var(--cell) * ${n})`;
    el.style.width = u(ship.len); el.style.height = u(1);
    el.style.left = u(ship.c + (ship.rot === 'v' ? 1 : 0)); el.style.top = u(ship.r);
    if (ship.rot === 'v') el.style.transform = 'rotate(90deg)';
    el.dataset.type = ship.type;
    el.innerHTML = (cls.includes('wrecked') ? '<div class="oil-slick"></div>' : '') + shipSvg(ship.type, ship.len, ship.name, cls.includes('wrecked'));
    $('.ships', seas[sea]).appendChild(el);
    return el;
  }

  // 中间栏的小舰队图标：扁平剪影，用 currentColor 上色（己方红 / 敌方蓝，击沉变黑）
  function miniSvg(len) {
    const L = len * 12;
    return `<svg viewBox="0 0 ${L} 12" aria-hidden="true"><path d="M1.5 2H${L - 5}Q${L} 6 ${L - 5} 10H1.5Q.5 6 1.5 2Z" fill="currentColor" stroke="#fff" stroke-width="1"/><rect x="${L * .38}" y="4.5" width="${Math.max(5, L * .18)}" height="3" rx="1.5" fill="#fff" opacity=".6"/></svg>`;
  }
  function fleetRow(side) {
    return side.ships.map(s => `<span class="mini${s.sunk ? ' wrecked' : ''}" data-type="${s.type}" style="--len:${s.len}" title="${s.name}${s.sunk ? '（已击沉）' : ''}">${miniSvg(s.len)}</span>`).join('');
  }
  function renderMid(justSunk) {
    $('#fleet-enemy').innerHTML = fleetRow(foe);
    $('#fleet-own').innerHTML = fleetRow(me);
    if (justSunk) { const el = $(`${justSunk.side === 'enemy' ? '#fleet-enemy' : '#fleet-own'} .mini[data-type="${justSunk.type}"]`); if (el) el.classList.add('just'); }
    $('#score').innerHTML = `<b class="foe">${stats.aiHits}</b><hr><b class="me">${stats.myHits}</b>`;
    $('#score').setAttribute('aria-label', `命中比分 我方 ${stats.myHits}，对方 ${stats.aiHits}`);
  }
  function renderMarks(sea, side) {
    side.shots.forEach((v, k) => {
      const [c, r] = k.split(',').map(Number);
      const el = cellEl(sea, c, r);
      if (el.dataset.mark === v) return;
      el.dataset.mark = v;
      el.classList.add('done');
      el.classList.toggle('sunk', v === 'sunk');
      if (sea === 'enemy') el.setAttribute('aria-disabled', 'true');
      el.setAttribute('aria-label', coord(c, r) + ({ miss: '，未命中', hit: '，命中', sunk: '，已击沉' })[v]);
      el.innerHTML = v === 'miss'
        ? `<svg class="miss-x${reduced ? '' : ' new'}" viewBox="0 0 20 20" aria-hidden="true"><path d="M4 4l12 12M16 4 4 16"/></svg>`
        : markSvg(v, !reduced);
    });
  }
  function banner(t) {
    if (reduced) return;
    const old = $('.turn-banner', stage); if (old) old.remove();
    const el = document.createElement('div');
    el.className = 'turn-banner';
    el.style.setProperty('--c', t === 'me' ? 'var(--me)' : 'var(--foe)');
    el.innerHTML = t === 'me' ? '<div>你的回合<small>点对方海域开炮</small></div>' : '<div>对方回合</div>';
    stage.appendChild(el);
    later(() => el.remove(), 1000);
  }
  function setTurn(t, announce = true) {
    turn = t;
    stage.dataset.turn = t;
    seas.enemy.classList.toggle('active', t === 'me');
    seas.enemy.classList.toggle('dim', t !== 'me');
    seas.own.classList.toggle('active', t === 'ai');
    seas.own.classList.toggle('dim', t === 'me');
    $('#status').textContent = t === 'me' ? '你的回合，点对方海域开炮' : '对方回合';
    if (announce) banner(t);
    renderMid();
  }

  // ---------- 特效 ----------
  function later(fn, ms) { const id = setTimeout(fn, ms); timers.push(id); return id; }
  function fx(sea, c, r, html, life = 1200) {
    const s = $('.inner', seas[sea]).clientWidth / COLS;
    const el = document.createElement('div');
    el.className = 'fx';
    el.style.setProperty('--x', ((c + .5) * s) + 'px');
    el.style.setProperty('--y', ((r + .5) * s) + 'px');
    el.innerHTML = html;
    $('.fx-layer', seas[sea]).appendChild(el);
    later(() => el.remove(), life);
  }
  function blastFx(sea, c, r, small) {
    const sparks = Array.from({ length: 8 }, (_, i) => `<i class="spark" style="--angle:${i * 45}deg"></i>`).join('');
    fx(sea, c, r, `<span class="impact-ring"></span><svg class="blast${small ? ' small' : ''}" viewBox="0 0 100 100"><path d="m50 1 10 22 20-13-3 24 23 3-19 16 15 19-25 1-1 25-18-17-17 18-4-25-26 2 16-21L1 36l24-2-2-24 19 13Z" fill="url(#blast-fire)"/><circle cx="50" cy="50" r="19" fill="#fff4ad"/></svg>${sparks}`);
  }
  const waterFx = (sea, c, r) => fx(sea, c, r, `<svg class="water-plume" viewBox="0 0 80 90"><path d="M40 85C13 85 8 69 20 55 4 39 18 25 30 42 25 17 37 2 43 30 52 8 67 23 55 45 76 34 79 57 61 63 69 78 57 85 40 85Z" fill="#f4fbff" stroke="#8fa3ad" stroke-width="2"/><path d="M40 77c-12-8-11-22-3-39 1 18 12 19 8 34" fill="#c8dbe3"/></svg>`, 700);
  function shake(sea, chain) {
    if (reduced) return;
    const f = $('.frame', seas[sea]);
    f.classList.remove('impact', 'chain-impact'); void f.offsetWidth; f.classList.add(chain ? 'chain-impact' : 'impact');
  }
  function floatMsg(sea, text, cls) {
    const old = $('.float-msg', seas[sea]); if (old) old.remove();
    const el = document.createElement('div');
    el.className = 'float-msg ' + cls;
    el.textContent = text;
    $('.frame', seas[sea]).appendChild(el);
    later(() => el.remove(), 1400);
  }

  // 坐标换算：棋盘格子中心 / 棋盘边缘的发射点，换成舞台坐标
  function stagePoint(sea, c, r) {
    const s = stage.getBoundingClientRect(), g = $('.inner', seas[sea]).getBoundingClientRect();
    const cw = g.width / COLS;
    return { x: g.left - s.left + (c + .5) * cw, y: g.top - s.top + (r + .5) * cw };
  }
  function launchPoint(fromSea, c) {
    const s = stage.getBoundingClientRect(), f = $('.frame', seas[fromSea]).getBoundingClientRect(), g = $('.inner', seas[fromSea]).getBoundingClientRect();
    const x = g.left - s.left + (c + .5) * (g.width / COLS);
    // 己方向上打：从己方棋盘上边框发射；敌方向下打：从敌方棋盘下边框发射
    return { x, y: fromSea === 'own' ? f.top - s.top + 2 : f.bottom - s.top - 2 };
  }
  function svgEl(tag, attrs) { const el = document.createElementNS(NS, tag); for (const k in attrs) el.setAttribute(k, attrs[k]); return el; }

  // 一发炮弹：准星锁定 → 发射点亮起 → 弧线飞行 → 回调落点
  function fly(targetSea, c, r, done) {
    const attacker = targetSea === 'enemy' ? 'me' : 'foe';
    const color = `var(--${attacker})`;
    const cell = cellEl(targetSea, c, r);
    cell.style.setProperty('--attacker', color);
    cell.classList.add('locked');
    const ret = document.createElement('div');
    ret.className = 'reticle';
    ret.style.setProperty('--attacker', color);
    ret.innerHTML = '<svg viewBox="0 0 40 40" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round"><circle cx="20" cy="20" r="11"/><path d="M20 2v8M20 30v8M2 20h8M30 20h8"/><circle cx="20" cy="20" r="2.5" fill="currentColor" stroke="none"/></svg>';
    cell.appendChild(ret);
    const cleanup = () => { ret.remove(); cell.classList.remove('locked'); };
    if (reduced) return later(() => { cleanup(); done(); }, 80);

    const fromSea = targetSea === 'enemy' ? 'own' : 'enemy';
    const from = launchPoint(fromSea, c);
    const to = stagePoint(targetSea, c, r);
    const dir = fromSea === 'own' ? -1 : 1; // 己方向上打，敌方向下打
    const g = svgEl('g', {});
    g.style.color = color;
    fxStage.appendChild(g);

    // 1. 发射台：在攻击方棋盘边框上、目标列的位置弹出，蓄力闪烁
    const pad = svgEl('g', { transform: `translate(${from.x} ${from.y})` });
    pad.innerHTML = `<g class="pad-body"><ellipse rx="16" ry="9" fill="#fff"/><ellipse rx="12" ry="6" fill="currentColor"/><ellipse class="pad-core" rx="5" ry="2.6" fill="#fff"/></g>`;
    g.appendChild(pad);

    later(() => {
      // 2. 点火：炮口火光 + 冲击环，攻击方棋盘轻微后坐
      const burst = svgEl('g', { transform: `translate(${from.x} ${from.y})` });
      burst.innerHTML = `<g class="burst"><circle r="16" fill="none" stroke="currentColor" stroke-width="4" class="burst-ring"/>` +
        Array.from({ length: 8 }, (_, i) => `<path d="M0 -11V-21" stroke="${i % 2 ? '#fff' : 'currentColor'}" stroke-width="4" stroke-linecap="round" transform="rotate(${i * 45})"/>`).join('') +
 `<circle r="9" fill="#fff8d6"/></g>`;
      g.appendChild(burst);
      pad.querySelector('.pad-body').classList.add('fired');
      recoil(fromSea, dir);

      // 3. 火箭沿三次贝塞尔弧线飞行：先笔直升起，再从侧上方扎向目标
      const len = Math.hypot(to.x - from.x, to.y - from.y);
      const side = c < COLS / 2 ? -1 : 1;
      const p1 = { x: from.x + side * len * .1, y: from.y + dir * len * .5 };
      const p2 = { x: to.x + side * len * .3, y: to.y - dir * len * .12 };
      const bez = (t, a, b, cc, d) => { const u = 1 - t; return u * u * u * a + 3 * u * u * t * b + 3 * u * t * t * cc + t * t * t * d; };
      const at = t => ({ x: bez(t, from.x, p1.x, p2.x, to.x), y: bez(t, from.y, p1.y, p2.y, to.y) });
      const smoke = svgEl('g', {});
      const rocket = svgEl('g', {});
      const scale = Math.max(1, Math.min(1.4, cellPx() / 28));
      rocket.innerHTML =
 `<g class="flame"><path d="M-5.5 11Q0 32 5.5 11Z" fill="#ffad33"/><path d="M-3 11Q0 23 3 11Z" fill="#fff6c2"/></g>` +
        `<path d="M-5 2-12 14-5 11ZM5 2l7 12-7-3Z" fill="currentColor" stroke="#fff" stroke-width="1.4" stroke-linejoin="round"/>` +
        `<path d="M-6 11V-5Q-6-15 0-20Q6-15 6-5V11Z" fill="#fff" stroke="currentColor" stroke-width="2.4"/>` +
        `<path d="M-5-8Q-4.6-14 0-18.2Q4.6-14 5-8Z" fill="currentColor"/>` +
 `<circle cy="-1" r="2.4" fill="currentColor"/><path d="M-6 7h12" stroke="currentColor" stroke-width="2.2"/>`;
      g.append(smoke, rocket);
      let lastPuff = 0;
      const t0 = performance.now();
      const step = now => {
        const k = Math.min(1, (now - t0) / FLIGHT);
 const e = .3 * k + .7 * k * k; // 越飞越快
        const p = at(e), q = at(Math.min(1, e + .02));
        const ang = Math.atan2(q.y - p.y, q.x - p.x) * 180 / Math.PI + 90;
        const s = scale * (1 + Math.sin(k * Math.PI) * .3); // 中途最大，像飞得更高
        rocket.setAttribute('transform', `translate(${p.x} ${p.y}) rotate(${ang}) scale(${s})`);
        if (now - lastPuff > 16 && k < .95) { lastPuff = now; puff(smoke, p, ang, s); }
 if (k < 1) requestAnimationFrame(step);
 else { rocket.remove(); later(() => g.remove(), 450); cleanup(); done(); }
      };
      requestAnimationFrame(step);
    }, 280);
  }
  // 烟团：从火箭尾部一颗颗掉出，膨胀后淡出，不连成线
  function puff(layer, p, ang, s) {
    const rad = (ang + 90) * Math.PI / 180;
    const x = p.x + Math.cos(rad) * 16 * s, y = p.y + Math.sin(rad) * 16 * s;
    const el = svgEl('circle', { cx: x + (Math.random() - .5) * 6, cy: y + (Math.random() - .5) * 6, r: 2.5 + Math.random() * 2.5, fill: '#fff' });
    el.style.transformBox = 'fill-box'; el.style.transformOrigin = 'center';
    layer.appendChild(el);
    el.animate([{ transform: 'scale(1)', opacity: .9 }, { transform: 'scale(2.2)', opacity: 0 }], { duration: 300, easing: 'ease-out', fill: 'forwards' });
    setTimeout(() => el.remove(), 320);
  }
  function recoil(sea, dir) {
    if (reduced) return;
    $('.frame', seas[sea]).animate([{ transform: 'translateY(0)' }, { transform: `translateY(${-dir * 4}px)` }, { transform: 'translateY(0)' }], { duration: 220, easing: 'ease-out' });
  }
  const cellPx = () => $('.inner', seas.enemy).clientWidth / COLS;

  // 一次炮击的完整演出
  function resolveShot(sea, side, c, r, done) {
    fly(sea, c, r, () => {
      const out = attack(side, c, r);
      renderMarks(sea, side);
      if (out.result === 'miss') waterFx(sea, c, r);
      else if (out.result === 'hit') { blastFx(sea, c, r, true); shake(sea, false); }
      else {
        shake(sea, true);
        out.ship.cells.forEach((p, i) => later(() => blastFx(sea, p.c, p.r, i > 0), reduced ? 0 : i * 110));
 if (sea === 'enemy') { const el = addShip('enemy', out.ship, 'wrecked chain'); el.style.zIndex = 1; }
        else { const el = [...seas.own.querySelectorAll('.placed-ship')].find(n => n.dataset.type === out.ship.type); if (el) { el.classList.add('wrecked', 'chain'); el.innerHTML = '<div class="oil-slick"></div>' + shipSvg(out.ship.type, out.ship.len, out.ship.name, true); } }
      }
      done(out);
    });
  }

  function onEnemyTap(e) {
    const cell = e.target.closest('.cell');
    if (!cell || turn !== 'me' || locked) return;
    const c = +cell.dataset.c, r = +cell.dataset.r;
    if (foe.shots.has(key(c, r))) { cell.classList.remove('nudge'); void cell.offsetWidth; cell.classList.add('nudge'); return; }
    locked = true;
    stats.myShots++;
    resolveShot('enemy', foe, c, r, out => {
      if (out.result !== 'miss') stats.myHits++;
      renderMid(out.result === 'sunk' ? { side: 'enemy', type: out.ship.type } : null);
      if (out.result === 'sunk') floatMsg('enemy', `击沉 ${out.ship.name}`, 'me');
      else if (out.result === 'hit') floatMsg('enemy', '命中，继续', 'me');
      if (out.win) return later(() => finish(true), 1300);
      if (out.result === 'miss') {
        floatMsg('enemy', '没打中', 'plain');
        later(() => { setTurn('ai'); later(aiShot, AI_DELAY); }, 700);
      } else later(() => { locked = false; }, 250);
    });
  }
  function aiShot() {
    const p = aiPick(me);
    stats.aiShots++;
    resolveShot('own', me, p.c, p.r, out => {
      if (out.result !== 'miss') stats.aiHits++;
      renderMid(out.result === 'sunk' ? { side: 'own', type: out.ship.type } : null);
      if (out.result === 'sunk') floatMsg('own', `你的${out.ship.name}被击沉`, 'foe');
      else if (out.result === 'hit') floatMsg('own', '被命中', 'foe');
      if (out.win) return later(() => finish(false), 1300);
      if (out.result === 'miss') { floatMsg('own', '对方打空', 'plain'); later(() => { stats.rounds++; setTurn('me'); locked = false; }, 800); }
      else later(aiShot, AI_DELAY);
    });
  }
  function finish(won) {
    locked = true;
    turn = 'over';
    seas.enemy.classList.remove('dim', 'active'); seas.own.classList.remove('dim', 'active');
    foe.ships.filter(s => !s.sunk).forEach(s => addShip('enemy', s, 'revealed'));
    $('#status').textContent = won ? '胜利' : '舰队全灭';
    later(() => {
      const acc = stats.myShots ? Math.round(stats.myHits / stats.myShots * 100) : 0;
      stage.insertAdjacentHTML('beforeend', `<div class="result" id="result" style="--c:var(--${won ? 'me' : 'foe'})"><div class="card"><h2>${won ? '大获全胜' : '惜败一局'}</h2><p>${COLS}×${ROWS} 棋盘</p><div class="stats"><div>回合<strong>${stats.rounds}</strong></div><div>开炮<strong>${stats.myShots}</strong></div><div>命中率<strong>${acc}%</strong></div><div>对方开炮<strong>${stats.aiShots}</strong></div></div><div class="actions"><button class="btn-sub" id="peek">看棋盘</button><button class="btn-main" id="again">再来一局</button></div></div></div>`);
      $('#again').onclick = start;
      $('#peek').onclick = () => $('#result').remove();
    }, 900);
  }

  // ---------- 尺寸：进入时算一次 ----------
  function fit() {
    const cs = getComputedStyle(stage);
    const W = stage.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
    const H = stage.clientHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom);
    const avail = H - MID - GAP * 2 - FRAME * 4;
    let e = Math.floor(Math.min((W - FRAME * 2) / COLS, avail / (ROWS * 2), MAX_CELL));
    let o = e, layout = 'equal';
    if (e < MIN_CELL) { // 小屏兜底：己方固定缩成约 55%，整局不变
      e = Math.floor(Math.min((W - FRAME * 2) / COLS, avail / (ROWS * 1.55), MAX_CELL));
      o = Math.floor(e * .55); layout = 'compact';
    }
    seas.enemy.style.setProperty('--cell', e + 'px');
    seas.own.style.setProperty('--cell', o + 'px');
    stage.dataset.layout = layout;
    $('#size-info').textContent = `格子 ${e}px${layout === 'compact' ? ` / 己方 ${o}px` : ''}`;
  }

  function start() {
    timers.forEach(clearTimeout); timers = [];
    fxStage.innerHTML = '';
    const res = $('#result'); if (res) res.remove();
    me = makeSide(); foe = makeSide();
    stats = { myShots: 0, myHits: 0, aiShots: 0, aiHits: 0, rounds: 1 };
    locked = false;
    buildSea(seas.enemy, true); buildSea(seas.own, false);
    me.ships.forEach(s => addShip('own', s));
    setTurn('me');
  }

  // ---------- 原型切换条 ----------
  function setPalette(p) {
    stage.dataset.palette = p;
    document.querySelectorAll('#proto-bar [data-palette]').forEach(b => b.setAttribute('aria-pressed', b.dataset.palette === p));
    try { localStorage.setItem('proto-palette', p); } catch {}
  }
  document.querySelectorAll('#proto-bar [data-palette]').forEach(b => b.addEventListener('click', () => setPalette(b.dataset.palette)));
  try { const p = params.get('palette') || localStorage.getItem('proto-palette'); if (['rb', 'nt'].includes(p)) setPalette(p); } catch {}
  const sel = $('#size-select');
  for (let c = 10; c >= 7; c--) for (let r = 10; r >= 7; r--) sel.add(new Option(`${c}×${r}`, `${c}x${r}`, false, c === COLS && r === ROWS));
  sel.addEventListener('change', () => { params.set('board', sel.value); location.search = params.toString(); });

  stage.style.setProperty('--cols', COLS); stage.style.setProperty('--rows', ROWS);
  seas.enemy.addEventListener('click', onEnemyTap);
  $('#exit').addEventListener('click', start); // 原型里退出 = 重开，方便测试
  addEventListener('resize', fit);
  fit(); start();
})();
