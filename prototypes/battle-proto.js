// 战斗页原型（方案 A / C 共用）。
// 页面通过 window.PROTO = { cols, rows, label } 指定棋盘规格；C 方案可用 ?board=8x8 之类的参数覆盖。
// 尺寸只在进入页面和窗口尺寸变化时计算，对局中不缩放。
(() => {
  const cfg = Object.assign({ cols: 10, rows: 10, label: '' }, window.PROTO || {});
  const override = /^(\d+)x(\d+)$/.exec(new URLSearchParams(location.search).get('board') || '');
  if (override && cfg.allowOverride) { cfg.cols = +override[1]; cfg.rows = +override[2]; }
  const COLS = cfg.cols, ROWS = cfg.rows;
  const LETTERS = 'ABCDEFGHIJKLMNOP';
  const FRAME = 5, MID = 60, GAP = 8, MIN_CELL = 24, MAX_CELL = 42;
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const $ = (s, el = document) => el.querySelector(s);
  const key = (c, r) => c + ',' + r;
  const coord = (c, r) => LETTERS[c] + (r + 1);

  document.body.insertAdjacentHTML('afterbegin', `<svg width="0" height="0" style="position:absolute" aria-hidden="true"><defs>${SVG_DEFS}</defs></svg>`);

  // ---------- 规则 ----------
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
          if (c0 < 0 || r0 < 0) continue;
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
  function makeSide(name) { return { name, ships: randomFleet(), shots: new Map() }; }
  function shipAt(side, c, r) { return side.ships.find(s => s.cells.some(p => p.c === c && p.r === r)); }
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

  // 普通 AI：奇偶搜索 + 命中后沿线追击（与正式版 Hunt/Target 思路一致）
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
        cell.className = 'cell' + ((c + r) % 2 ? ' alt' : '') + (c === COLS - 1 ? ' edge-r' : '') + (r === ROWS - 1 ? ' edge-b' : '');
        cell.dataset.c = c; cell.dataset.r = r;
        cell.setAttribute('role', 'gridcell');
 cell.setAttribute('aria-label', coord(c, r));
 row.appendChild(cell);
      }
      grid.appendChild(row);
    }
  }
  function cellEl(sea, c, r) { return $(`.cell[data-c="${c}"][data-r="${r}"]`, seas[sea]); }
  function addShip(sea, ship, cls = '') {
    const el = document.createElement('div');
    el.className = 'placed-ship ' + cls;
    // 船按横放画（长 len 格、高 1 格），竖放时以左上角为轴顺时针转 90°，所以左边要右移一格。
    const u = n => `calc(var(--cell) * ${n})`;
    el.style.width = u(ship.len);
    el.style.height = u(1);
    el.style.left = u(ship.c + (ship.rot === 'v' ? 1 : 0));
    el.style.top = u(ship.r);
    if (ship.rot === 'v') el.style.transform = 'rotate(90deg)';
    el.dataset.type = ship.type;
    el.innerHTML = (cls.includes('wrecked') ? '<div class="oil-slick"></div>' : '') + shipSvg(ship.type, ship.len, ship.name, cls.includes('wrecked'));
    $('.ships', seas[sea]).appendChild(el);
    return el;
  }

  function fleetRow(side, who) {
    return `<span class="who">${who}</span>` + side.ships.map(s => `<span class="mini${s.sunk ? ' wrecked' : ''}" style="--len:${s.len}" title="${s.name}${s.sunk ? '（已击沉）' : ''}">${shipSvg(s.type, s.len, s.name + (s.sunk ? '，已击沉' : ''), s.sunk)}</span>`).join('');
  }
  function renderMid() {
    $('#fleet-enemy').innerHTML = fleetRow(foe, '对方');
    $('#fleet-own').innerHTML = fleetRow(me, '我方');
    $('#score').innerHTML = `命中<b><span class="me">${stats.myHits}</span>:${stats.aiHits}</b>`;
    $('#pill').textContent = turn === 'me' ? '轮到你 · 点对方海域开炮' : 'AI 瞄准中…';
  }
  function renderMarks(sea, side) {
    side.shots.forEach((v, k) => {
      const [c, r] = k.split(',').map(Number);
      const el = cellEl(sea, c, r);
      if (el.dataset.mark === v) return;
      const isNew = el.dataset.mark === undefined || el.dataset.mark !== v;
      el.dataset.mark = v;
      el.classList.add('done');
      el.classList.toggle('sunk', v === 'sunk');
      if (sea === 'enemy') el.setAttribute('aria-disabled', 'true');
      el.setAttribute('aria-label', coord(c, r) + ({ miss: '，未命中', hit: '，命中', sunk: '，已击沉' })[v]);
      el.innerHTML = markSvg(v === 'sunk' ? 'sunk' : v, isNew && !reduced);
    });
  }
  function setTurn(t) {
    turn = t;
    stage.dataset.turn = t;
    seas.enemy.classList.toggle('active', t === 'me');
    seas.enemy.classList.toggle('dim', t !== 'me');
    seas.own.classList.toggle('active', t === 'ai');
    seas.own.classList.toggle('dim', t === 'me');
    const flashing = t === 'me' ? seas.enemy : seas.own;
    flashing.classList.remove('flash'); void flashing.offsetWidth; flashing.classList.add('flash');
    renderMid();
  }

  // ---------- 特效 ----------
  function cellSize(sea) { return $('.inner', seas[sea]).clientWidth / COLS; }
  function fx(sea, c, r, html, life = 1200) {
    const s = cellSize(sea);
    const el = document.createElement('div');
    el.className = 'fx';
    el.style.setProperty('--x', ((c + .5) * s) + 'px');
    el.style.setProperty('--y', ((r + .5) * s) + 'px');
    el.innerHTML = html;
    $('.fx-layer', seas[sea]).appendChild(el);
    later(() => el.remove(), life);
  }
  const shellFx = (sea, c, r) => fx(sea, c, r, '<span class="shell"></span>', 500);
  function blastFx(sea, c, r, small) {
    const sparks = Array.from({ length: 8 }, (_, i) => `<i class="spark" style="--angle:${i * 45}deg"></i>`).join('');
    fx(sea, c, r, `<span class="impact-ring"></span><svg class="blast${small ? ' small' : ''}" viewBox="0 0 100 100"><path d="m50 1 10 22 20-13-3 24 23 3-19 16 15 19-25 1-1 25-18-17-17 18-4-25-26 2 16-21L1 36l24-2-2-24 19 13Z" fill="url(#blast-fire)"/><circle cx="50" cy="50" r="19" fill="#fff4ad"/></svg>${sparks}`);
  }
  const waterFx = (sea, c, r) => fx(sea, c, r, `<svg class="water-plume" viewBox="0 0 80 90"><path d="M40 85C13 85 8 69 20 55 4 39 18 25 30 42 25 17 37 2 43 30 52 8 67 23 55 45 76 34 79 57 61 63 69 78 57 85 40 85Z" fill="#dffff4" stroke="#287f93" stroke-width="2"/><path d="M40 77c-12-8-11-22-3-39 1 18 12 19 8 34" fill="#62cbd0"/></svg>`);
  function shake(sea, chain) {
    if (reduced) return;
    const f = $('.frame', seas[sea]);
    f.classList.remove('impact', 'chain-impact'); void f.offsetWidth; f.classList.add(chain ? 'chain-impact' : 'impact');
  }
  function floatMsg(sea, text, bad = false) {
    const old = $('.float-msg', seas[sea]); if (old) old.remove();
    const el = document.createElement('div');
    el.className = 'float-msg' + (bad ? ' bad' : '');
    el.textContent = text;
    $('.frame', seas[sea]).appendChild(el);
    later(() => el.remove(), 1400);
  }
  function later(fn, ms) { const id = setTimeout(fn, ms); timers.push(id); return id; }

  // 一次炮击的完整演出：炮弹 → 结果标记 + 特效
  function resolveShot(sea, side, c, r, done) {
    shellFx(sea, c, r);
    later(() => {
      const out = attack(side, c, r);
      renderMarks(sea, side);
      if (out.result === 'miss') { waterFx(sea, c, r); }
      else if (out.result === 'hit') { blastFx(sea, c, r, true); shake(sea, false); }
      else {
        shake(sea, true);
        out.ship.cells.forEach((p, i) => later(() => blastFx(sea, p.c, p.r, i > 0), reduced ? 0 : i * 110));
 if (sea === 'enemy') { const el = addShip('enemy', out.ship, 'wrecked chain'); el.style.zIndex = 1; }
        else { const el = [...seas.own.querySelectorAll('.placed-ship')].find(n => n.dataset.type === out.ship.type); if (el) { el.classList.add('wrecked', 'chain'); el.innerHTML = '<div class="oil-slick"></div>' + shipSvg(out.ship.type, out.ship.len, out.ship.name, true); } }
      }
      done(out);
    }, reduced ? 60 : 380);
  }

  function onEnemyTap(e) {
    const cell = e.target.closest('.cell');
    if (!cell) return;
    if (turn !== 'me' || locked) return;
    const c = +cell.dataset.c, r = +cell.dataset.r;
    if (foe.shots.has(key(c, r))) { cell.classList.remove('nudge'); void cell.offsetWidth; cell.classList.add('nudge'); return; }
    locked = true;
    stats.myShots++;
    resolveShot('enemy', foe, c, r, out => {
      if (out.result !== 'miss') stats.myHits++;
      renderMid();
      if (out.result === 'sunk') floatMsg('enemy', `击沉 ${out.ship.name}！`);
      else if (out.result === 'hit') floatMsg('enemy', '命中！再来一炮');
      if (out.win) return later(() => finish(true), 1300);
      if (out.result === 'miss') {
        floatMsg('enemy', '没打中', true);
        later(() => { setTurn('ai'); later(aiShot, 650); }, 650);
      } else later(() => { locked = false; }, 250);
    });
  }
  function aiShot() {
    const p = aiPick(me);
    stats.aiShots++;
    resolveShot('own', me, p.c, p.r, out => {
      if (out.result !== 'miss') stats.aiHits++;
      renderMid();
      if (out.result === 'sunk') floatMsg('own', `你的${out.ship.name}被击沉`, true);
      else if (out.result === 'hit') floatMsg('own', `AI 命中 ${coord(p.c, p.r)}`, true);
      if (out.win) return later(() => finish(false), 1300);
      if (out.result === 'miss') { floatMsg('own', `AI 打空 ${coord(p.c, p.r)}`); later(() => { stats.rounds++; setTurn('me'); locked = false; }, 700); }
      else later(aiShot, 800);
    });
  }
  function finish(won) {
    locked = true;
    turn = 'over';
    seas.enemy.classList.remove('dim', 'active'); seas.own.classList.remove('dim', 'active');
    foe.ships.filter(s => !s.sunk).forEach(s => addShip('enemy', s, 'revealed'));
    $('#pill').textContent = won ? '胜利！' : '舰队全灭';
    later(() => {
      const acc = stats.myShots ? Math.round(stats.myHits / stats.myShots * 100) : 0;
      stage.insertAdjacentHTML('beforeend', `<div class="result" id="result"><div class="card"><h2>${won ? '大获全胜' : '惜败一局'}</h2><p>${cfg.label} · ${COLS}×${ROWS} 棋盘</p><div class="stats"><div>回合<strong>${stats.rounds}</strong></div><div>开炮<strong>${stats.myShots}</strong></div><div>命中率<strong>${acc}%</strong></div><div>AI 开炮<strong>${stats.aiShots}</strong></div></div><div class="actions"><button class="btn-sub" id="peek">看棋盘</button><button class="btn-main" id="again">再来一局</button></div></div></div>`);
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
    stage.style.setProperty('--cell', e + 'px');
    seas.enemy.style.setProperty('--cell', e + 'px');
    seas.own.style.setProperty('--cell', o + 'px');
    stage.dataset.layout = layout;
    const info = $('#size-info'); if (info) info.textContent = `${COLS}×${ROWS} · 格子 ${e}px${layout === 'compact' ? ` / 己方 ${o}px` : ''}`;
  }

  function start() {
    timers.forEach(clearTimeout); timers = [];
    const res = $('#result'); if (res) res.remove();
    me = makeSide('me'); foe = makeSide('foe');
    stats = { myShots: 0, myHits: 0, aiShots: 0, aiHits: 0, rounds: 1 };
    locked = false;
    buildSea(seas.enemy, true); buildSea(seas.own, false);
    me.ships.forEach(s => addShip('own', s));
    setTurn('me');
  }

  stage.style.setProperty('--cols', COLS); stage.style.setProperty('--rows', ROWS);
  seas.enemy.addEventListener('click', onEnemyTap);
  $('#restart').addEventListener('click', start);
  addEventListener('resize', fit);
  fit(); start();
})();
