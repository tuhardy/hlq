import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  BOARD_SIZE,
  FLEET_TEMPLATE,
  GameSession,
  coord,
  fleetFromLayout,
  fromCoord,
  generateRandomFleet,
  isShipSunk,
} from '../dist/engine.js';
import { createAi, aiContextFromView } from '../dist/ai.js';

const HUMAN_LAYOUT = [
  { c: 0, r: 0, rot: 'h' },
  { c: 5, r: 1, rot: 'h' },
  { c: 2, r: 3, rot: 'h' },
  { c: 7, r: 5, rot: 'h' },
  { c: 0, r: 9, rot: 'h' },
];

const AI_LAYOUT = [
  { c: 0, r: 2, rot: 'v' },
  { c: 4, r: 4, rot: 'v' },
  { c: 6, r: 6, rot: 'h' },
  { c: 1, r: 8, rot: 'h' },
  { c: 8, r: 9, rot: 'h' },
];

function seeded(seed) {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 0x100000000;
  };
}

function context(attacks, fleet = []) {
  return {
    cols: BOARD_SIZE,
    rows: BOARD_SIZE,
    attacks,
    enemyShips: fleet.map(ship => ({ len: ship.len, sunk: isShipSunk(ship, attacks) })),
  };
}

function simulate(fleet, seed) {
  const ai = createAi('normal', seeded(seed));
  const attacks = new Map();
  const sequence = [];
  while (!fleet.every(ship => isShipSunk(ship, attacks)) && attacks.size < 100) {
    const cell = ai.nextMove(context(attacks, fleet));
    assert.ok(cell, '未分出胜负且棋盘未满时必须给出目标');
    const key = coord(cell.c, cell.r);
    assert.equal(attacks.has(key), false, `重复攻击 ${key}`);
    const target = fleet.find(ship => ship.cells.some(sc => sc.c === cell.c && sc.r === cell.r));
    let result = 'miss';
    if (target) {
      attacks.set(key, 'hit');
      result = isShipSunk(target, attacks) ? 'sunk' : 'hit';
    }
    attacks.set(key, result);
    ai.onResult(key, result);
    sequence.push(key);
  }
  assert.equal(fleet.every(ship => isShipSunk(ship, attacks)), true, '100 格内必须击沉完整舰队');
  return { shots: attacks.size, sequence };
}

test('纯搜索阶段保持奇偶性，耗尽后回退到另一奇偶', () => {
  const ai = createAi('normal', seeded(7));
  const attacks = new Map();
  const first = ai.nextMove(context(attacks));
  const parity = (first.c + first.r) % 2;
  attacks.set(coord(first.c, first.r), 'miss');
  ai.onResult(coord(first.c, first.r), 'miss');
  for (let i = 1; i < 50; i += 1) {
    const cell = ai.nextMove(context(attacks));
    assert.equal((cell.c + cell.r) % 2, parity);
    const key = coord(cell.c, cell.r);
    attacks.set(key, 'miss');
    ai.onResult(key, 'miss');
  }
  const fallback = ai.nextMove(context(attacks));
  assert.equal((fallback.c + fallback.r) % 2, 1 - parity);
});

test('命中后按 LIFO 弹栈追击，击沉后保留队列直到耗尽', () => {
  const ai = createAi('normal', seeded(11));
  const attacks = new Map();
  ai.onResult('E5', 'hit');
  attacks.set('E5', 'hit');
  // 入栈顺序 上/右/下/左（E4,F5,E6,D5），LIFO 弹出最后入栈的 D5。
  const next = ai.nextMove(context(attacks));
  const hit = fromCoord('E5');
  assert.equal(Math.abs(next.c - hit.c) + Math.abs(next.r - hit.r), 1);
  assert.deepEqual(next, { c: 3, r: 4 });

  // 击沉不清空队列：相邻未沉船的目标仍然有效。保留 E5 的其它邻格与 A1，
  // 全棋盘只有这四格未被攻击；若队列被清空会直接回搜索到 A1。
  const retainingAi = createAi('normal', () => 0);
  const crowded = new Map();
  const reserved = new Set(['A1', 'D5', 'E6', 'F5']);
  for (let r = 0; r < BOARD_SIZE; r += 1) {
    for (let c = 0; c < BOARD_SIZE; c += 1) {
      const key = coord(c, r);
      if (!reserved.has(key)) crowded.set(key, 'miss');
    }
  }
  crowded.set('E5', 'hit');
  crowded.set('E4', 'sunk');
  retainingAi.onResult('E5', 'hit');
  retainingAi.onResult('E4', 'sunk');
  assert.deepEqual(retainingAi.nextMove(context(crowded)), { c: 3, r: 4 });
  // D5 未命中后继续弹栈，保留剩余目标：E6。
  crowded.set('D5', 'miss');
  retainingAi.onResult('D5', 'miss');
  assert.deepEqual(retainingAi.nextMove(context(crowded)), { c: 4, r: 5 });
});

test('reset 清除旧追击状态，满棋盘返回 null，未开放难度明确报错', () => {
  const ai = createAi('normal', () => 0);
  ai.onResult('E5', 'hit');
  ai.reset();
  const attacks = new Map();
  for (let r = 0; r < BOARD_SIZE; r += 1) {
    for (let c = 0; c < BOARD_SIZE; c += 1) {
      if (!(c === 0 && r === 0)) attacks.set(coord(c, r), 'miss');
    }
  }
  assert.deepEqual(ai.nextMove(context(attacks)), { c: 0, r: 0 });
  attacks.set('A1', 'miss');
  assert.equal(ai.nextMove(context(attacks)), null);
  assert.throws(() => createAi('easy'), /尚未开放/);
  assert.throws(() => createAi('hard'), /尚未开放/);
});

test('固定种子可复现完整攻击序列', () => {
  const fleet = fleetFromLayout(HUMAN_LAYOUT);
  const first = simulate(fleet, 123456);
  const second = simulate(fleet, 123456);
  assert.deepEqual(first.sequence, second.sequence);
});

test('多种子与随机布局：不重复、有限步必胜，并记录实际最坏值', t => {
  let worst = 0;
  let total = 0;
  const runs = 300;
  for (let i = 0; i < runs; i += 1) {
    const fleet = i === 0
      ? fleetFromLayout(HUMAN_LAYOUT)
      : generateRandomFleet({}, seeded(9000 + i));
    const result = simulate(fleet, 40000 + i);
    worst = Math.max(worst, result.shots);
    total += result.shots;
  }
  assert.ok(worst <= 100);
  t.diagnostic(`${runs} 局：平均 ${(total / runs).toFixed(1)} 发，最坏 ${worst} 发（理论硬上限 100）`);
});

test('AI 上下文不携带对方舰船坐标', () => {
  const session = new GameSession();
  session.placeFleet(1, fleetFromLayout(HUMAN_LAYOUT));
  session.placeFleet(2, fleetFromLayout(AI_LAYOUT));
  assert.equal(session.startBattle(1).ok, true);
  const view = session.viewFor(2);
  const ctx = aiContextFromView(view);
  assert.deepEqual(Object.keys(ctx).sort(), ['attacks', 'cols', 'enemyShips', 'rows']);
  for (const ship of ctx.enemyShips) {
    assert.deepEqual(Object.keys(ship).sort(), ['len', 'sunk']);
    assert.equal(ship.cells, undefined);
  }
  assert.equal(ctx.attacks, view.attacks);
  assert.equal(ctx.enemyShips.length, FLEET_TEMPLATE.length);
});

test('真实 GameSession：AI 击沉非最终舰船后回合仍归 AI', () => {
  const session = new GameSession();
  session.placeFleet(1, fleetFromLayout(HUMAN_LAYOUT));
  session.placeFleet(2, fleetFromLayout(AI_LAYOUT));
  session.startBattle(2);
  const first = session.attack(2, { c: 0, r: 9 }, session.version); // A10 → 命中巡逻艇
  assert.equal(first.result, 'hit');
  assert.equal(session.currentPlayer, 2);
  const second = session.attack(2, { c: 1, r: 9 }, session.version); // B10 → 击沉巡逻艇（非终局）
  assert.equal(second.result, 'sunk');
  assert.equal(second.won, false);
  assert.equal(session.phase, 'battle');
  assert.equal(session.currentPlayer, 2);
  const next = session.attack(2, { c: 5, r: 0 }, session.version); // AI 仍可继续行动
  assert.equal(next.ok, true);
});

test('真实 GameSession：单人自动确认交接后，AI 与玩家可以轮流行动', () => {
  const session = new GameSession();
  session.placeFleet(1, fleetFromLayout(HUMAN_LAYOUT));
  session.placeFleet(2, fleetFromLayout(AI_LAYOUT));
  assert.equal(session.startBattle(1).ok, true);
  const ai = createAi('normal', seeded(99));

  const humanMiss = session.attack(1, { c: 9, r: 0 }, session.version);
  assert.equal(humanMiss.result, 'miss');
  assert.equal(session.phase, 'handoff');
  session.confirmHandoff();
  assert.equal(session.phase, 'battle');
  assert.equal(session.currentPlayer, 2);
  assert.equal(session.handoff, null);

  const cell = ai.nextMove(aiContextFromView(session.viewFor(2)));
  const aiAttack = session.attack(2, cell, session.version);
  assert.equal(aiAttack.ok, true);
  ai.onResult(aiAttack.key, aiAttack.result);
  if (aiAttack.result === 'miss') {
    session.confirmHandoff();
    assert.equal(session.phase, 'battle');
    assert.equal(session.currentPlayer, 1);
    assert.equal(session.handoff, null);
  } else {
    assert.equal(session.currentPlayer, 2);
  }
});
