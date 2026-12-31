import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  BOARD_SIZE,
  COORD_LETTERS,
  FLEET_TEMPLATE,
  GameSession,
  cellsFor,
  coord,
  fleetFromLayout,
  fromCoord,
  generateRandomFleet,
  isFleetComplete,
  isShipSunk,
  statsFrom,
  validatePlacement,
} from '../dist/engine.js';

const P1_LAYOUT = [
  { c: 0, r: 0, rot: 'h' }, // carrier  A1..E1
  { c: 5, r: 1, rot: 'h' }, // battleship F2..I2
  { c: 2, r: 3, rot: 'h' }, // cruiser  C4..E4
  { c: 7, r: 5, rot: 'h' }, // submarine H6..J6
  { c: 0, r: 9, rot: 'h' }, // patrol   A10..B10
];

const P2_LAYOUT = [
  { c: 0, r: 2, rot: 'v' }, // carrier  A3..A7
  { c: 4, r: 4, rot: 'v' }, // battleship E5..E8
  { c: 6, r: 6, rot: 'h' }, // cruiser  G7..I7
  { c: 1, r: 8, rot: 'h' }, // submarine B9..D9
  { c: 8, r: 9, rot: 'h' }, // patrol   I10..J10
];

function placeShip(type, c, r, rot) {
  const spec = FLEET_TEMPLATE.find((s) => s.type === type);
  return { ...spec, rot, cells: cellsFor(spec.len, c, r, rot) };
}

function readySession() {
  const session = new GameSession();
  assert.equal(session.placeFleet(1, fleetFromLayout(P1_LAYOUT)).ok, true);
  assert.equal(session.placeFleet(2, fleetFromLayout(P2_LAYOUT)).ok, true);
  session.phase = 'battle';
  session.currentPlayer = 1;
  return session;
}

test('coord / fromCoord 互逆', () => {
  assert.equal(coord(0, 0), 'A1');
  assert.equal(coord(9, 9), 'J10');
  assert.deepEqual(fromCoord('A1'), { c: 0, r: 0 });
  assert.deepEqual(fromCoord('J10'), { c: 9, r: 9 });
  for (let c = 0; c < BOARD_SIZE; c++) {
    for (let r = 0; r < BOARD_SIZE; r++) {
      assert.deepEqual(fromCoord(coord(c, r)), { c, r });
    }
  }
});

test('cellsFor 生成横向与纵向格子', () => {
  assert.deepEqual(cellsFor(3, 2, 2, 'h'), [
    { c: 2, r: 2 },
    { c: 3, r: 2 },
    { c: 4, r: 2 },
  ]);
  assert.deepEqual(cellsFor(3, 2, 2, 'v'), [
    { c: 2, r: 2 },
    { c: 2, r: 3 },
    { c: 2, r: 4 },
  ]);
});

test('validatePlacement 校验越界、重叠与相邻', () => {
  const carrier = placeShip('carrier', 0, 0, 'h');
  assert.equal(validatePlacement([], cellsFor(4, 0, 5, 'h')).valid, true);
  assert.equal(validatePlacement([], cellsFor(5, 8, 0, 'h')).valid, false); // 越界（超出右边界）
  assert.equal(validatePlacement([carrier], cellsFor(4, 3, 0, 'h')).valid, false); // 与航母重叠
  // 相邻规则关闭时，贴边即非法
  assert.equal(validatePlacement([carrier], cellsFor(2, 0, 1, 'h'), { adjacentShipsAllowed: false }).valid, false);
  // 相邻规则默认开启，贴边合法
  assert.equal(validatePlacement([carrier], cellsFor(2, 0, 1, 'h')).valid, true);
});

test('fleetFromLayout 与 isFleetComplete', () => {
  const fleet = fleetFromLayout(P1_LAYOUT);
  assert.equal(fleet.length, 5);
  assert.equal(isFleetComplete(fleet), true);
  assert.equal(isFleetComplete(fleet.slice(0, 4)), false);
});

test('placeFleet 拒绝不完整、重复与内部重叠', () => {
  const session = new GameSession();
  const full = fleetFromLayout(P1_LAYOUT);
  assert.equal(session.placeFleet(1, full.slice(0, 4)).ok, false); // 不完整
  assert.equal(session.placeFleet(1, full).ok, true);
  assert.equal(session.placeFleet(1, full).ok, false); // 重复布船
  assert.equal(session.placeFleet(2, full).ok, true); // 不同玩家可以各自布船
});

test('placeFleet 拒绝内部重叠的舰队', () => {
  const session = new GameSession();
  const bad = fleetFromLayout(P1_LAYOUT).map((ship, i) => (i === 1 ? { ...ship, cells: cellsFor(ship.len, 0, 0, 'h') } : ship));
  assert.equal(session.placeFleet(1, bad).ok, false);
});

test('attack：未命中换人并进入交接，命中不换人', () => {
  const session = readySession();
  // A1 是 P2 航母的一格 → 命中，不换人
  const hit = session.attack(1, { c: 0, r: 2 });
  assert.equal(hit.ok, true);
  assert.equal(hit.result, 'hit');
  assert.equal(session.currentPlayer, 1);
  assert.equal(session.phase, 'battle');
  // F1 是空位 → 未命中，换人 + 交接
  const miss = session.attack(1, { c: 5, r: 0 });
  assert.equal(miss.result, 'miss');
  assert.equal(session.currentPlayer, 2);
  assert.equal(session.turn, 2);
  assert.equal(session.phase, 'handoff');
  assert.deepEqual(session.handoff, { player: 2, next: 'battle', reason: 'miss' });
});

test('attack：拒绝越界、重复、非当前回合', () => {
  const session = readySession();
  assert.equal(session.attack(1, { c: -1, r: 0 }).ok, false);
  assert.equal(session.attack(1, { c: 10, r: 0 }).ok, false);
  assert.equal(session.attack(2, { c: 0, r: 0 }).ok, false); // 轮到 P1
  const first = session.attack(1, { c: 0, r: 2 });
  assert.equal(first.ok, true);
  assert.equal(session.attack(1, { c: 0, r: 2 }).ok, false); // 重复攻击
});

test('attack：拒绝非整数与非有限坐标', () => {
  const session = readySession();
  const version = session.version;
  assert.equal(session.attack(1, { c: NaN, r: 0 }).ok, false);
  assert.equal(session.attack(1, { c: 0.5, r: 0 }).ok, false);
  assert.equal(session.attack(1, { c: 0, r: Infinity }).ok, false);
  assert.equal(session.attack(1, { c: 0, r: -0.5 }).ok, false);
  assert.equal(session.attacks[1].size, 0);
  assert.equal(session.version, version);
});

test('attack：过期版本被拒绝', () => {
  const session = readySession();
  const stale = session.version;
  session.attack(1, { c: 0, r: 2 });
  assert.equal(session.attack(1, { c: 0, r: 3 }, stale).ok, false);
  assert.equal(session.attack(1, { c: 0, r: 3 }, session.version).ok, true);
});

test('viewFor 不向对手暴露坐标', () => {
  const session = readySession();
  const view = session.viewFor(1);
  assert.equal(view.ownFleet.length, 5);
  assert.ok(view.ownFleet[0].cells.length > 0); // 己方可见坐标
  assert.equal(view.enemyFleet.length, 5);
  for (const ship of view.enemyFleet) {
    assert.equal(ship.cells, undefined); // 对手坐标绝不暴露
    assert.equal(typeof ship.sunk, 'boolean');
  }
});

test('isShipSunk 与 statsFrom', () => {
  const ship = placeShip('cruiser', 2, 3, 'h');
  const attacks = new Map([
    ['C4', 'hit'],
    ['D4', 'hit'],
    ['E4', 'hit'],
  ]);
  assert.equal(isShipSunk(ship, attacks), true);
  assert.deepEqual(statsFrom(attacks), { attacks: 3, hits: 3, sunk: 0 });
  attacks.set('E4', 'sunk');
  assert.deepEqual(statsFrom(attacks), { attacks: 3, hits: 3, sunk: 1 });
});

test('完整一局：击沉全部对手舰船即获胜', () => {
  const session = readySession();
  const enemyFleet = session.fleets[2];
  const allCells = enemyFleet.flatMap((ship) => ship.cells);
  let won = false;
  for (const cell of allCells) {
    const outcome = session.attack(1, cell);
    assert.equal(outcome.ok, true);
    assert.ok(outcome.result === 'hit' || outcome.result === 'sunk');
    won = outcome.won === true;
  }
  assert.equal(won, true);
  assert.equal(session.phase, 'result');
  assert.equal(session.winner, 1);
  assert.equal(session.stats[1].sunk, 5);
});

test('交接流程：布船→交接→战斗', () => {
  const session = new GameSession();
  session.placeFleet(1, fleetFromLayout(P1_LAYOUT));
  session.prepareHandoff({ player: 2, next: 'placement', reason: 'placement' });
  assert.equal(session.phase, 'handoff');
  const after1 = session.confirmHandoff();
  assert.deepEqual(after1, { phase: 'placement', player: 2 });
  session.placeFleet(2, fleetFromLayout(P2_LAYOUT));
  session.prepareHandoff({ player: 1, next: 'battle', reason: 'start' });
  const after2 = session.confirmHandoff();
  assert.deepEqual(after2, { phase: 'battle', player: 1 });
});

test('默认配置：相邻舰船允许', () => {
  const session = new GameSession();
  assert.equal(session.config.adjacentShipsAllowed, true);
});

test('placeFleet 执行相邻规则：adjacentShipsAllowed=false 拒绝相邻舰队', () => {
  const session = new GameSession({ adjacentShipsAllowed: false });
  const touching = fleetFromLayout([
    { c: 0, r: 0, rot: 'h' }, // 航母 A1-E1
    { c: 0, r: 1, rot: 'h' }, // 战列 A2-D2 与航母贴边
    { c: 5, r: 5, rot: 'h' },
    { c: 5, r: 7, rot: 'h' },
    { c: 0, r: 9, rot: 'h' },
  ]);
  assert.equal(session.placeFleet(1, touching).ok, false);
  const spaced = fleetFromLayout([
    { c: 0, r: 0, rot: 'h' },
    { c: 0, r: 2, rot: 'h' },
    { c: 5, r: 5, rot: 'h' },
    { c: 5, r: 7, rot: 'h' },
    { c: 0, r: 9, rot: 'h' },
  ]);
  assert.equal(session.placeFleet(1, spaced).ok, true);
});

test('startBattle：双方布船后才可开战，且不经过交接页', () => {
  const session = new GameSession();
  assert.equal(session.startBattle().ok, false);
  session.placeFleet(1, fleetFromLayout(P1_LAYOUT));
  assert.equal(session.startBattle().ok, false);
  session.placeFleet(2, fleetFromLayout(P2_LAYOUT));
  assert.equal(session.startBattle(1).ok, true);
  assert.equal(session.phase, 'battle');
  assert.equal(session.currentPlayer, 1);
  assert.equal(session.handoff, null);
  assert.equal(session.startBattle(1).ok, false);
});

test('generateRandomFleet：完整、合法、可复现，失败不返回残缺舰队', () => {
  const rng = (() => {
    let state = 123;
    return () => {
      state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
      return state / 0x100000000;
    };
  })();
  const fleet = generateRandomFleet({}, rng);
  assert.equal(isFleetComplete(fleet), true);
  const session = new GameSession();
  assert.equal(session.placeFleet(1, fleet).ok, true);

  const seeded = seed => () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 0x100000000;
  };
  assert.deepEqual(generateRandomFleet({}, seeded(55)), generateRandomFleet({}, seeded(55)));
  for (let i = 0; i < 100; i += 1) {
    const generated = generateRandomFleet({ adjacentShipsAllowed: false }, seeded(1000 + i));
    for (let s = 0; s < generated.length; s += 1) {
      assert.equal(validatePlacement(generated.slice(0, s), generated[s].cells, { adjacentShipsAllowed: false }).valid, true);
    }
  }
  assert.throws(() => generateRandomFleet({}, () => 0), /无法为.*生成合法位置/);
});

test('viewFor：只在舰船被击沉后公开其坐标，未击沉舰船绝不泄露', () => {
  const session = readySession();
  const before = session.viewFor(1).enemyFleet;
  const p2Cruiser = before.find((ship) => ship.type === 'cruiser');
  assert.equal(p2Cruiser.sunk, false);
  assert.equal(p2Cruiser.cells, undefined);
  assert.equal(p2Cruiser.rot, undefined);
  // P1 依次命中并击沉 P2 的巡洋舰（G7..I7）
  ['G7', 'H7', 'I7'].forEach((key) => session.attack(1, fromCoord(key)));
  const after = session.viewFor(1).enemyFleet;
  const sunkCruiser = after.find((ship) => ship.type === 'cruiser');
  assert.equal(sunkCruiser.sunk, true);
  assert.deepEqual(sunkCruiser.cells, [{ c: 6, r: 6 }, { c: 7, r: 6 }, { c: 8, r: 6 }]);
  assert.equal(sunkCruiser.rot, 'h');
  // 尚未击沉的舰船仍然没有坐标
  const alive = after.find((ship) => ship.type === 'battleship');
  assert.equal(alive.sunk, false);
  assert.equal(alive.cells, undefined);
  // 公开的坐标是副本，修改不会污染会话
  sunkCruiser.cells[0].c = 9;
  assert.deepEqual(session.viewFor(1).enemyFleet.find((ship) => ship.type === 'cruiser').cells[0], { c: 6, r: 6 });
});

test('attack：击沉结果携带被击沉舰船的公开信息，普通命中与未命中不携带', () => {
  const session = readySession();
  ['G7', 'H7'].forEach((key) => session.attack(1, fromCoord(key)));
  const outcome = session.attack(1, fromCoord('I7'));
  assert.equal(outcome.ok, true);
  assert.equal(outcome.result, 'sunk');
  assert.equal(outcome.shipName, '巡洋舰');
  assert.equal(outcome.type, 'cruiser');
  assert.equal(outcome.rot, 'h');
  assert.deepEqual(outcome.cells, [{ c: 6, r: 6 }, { c: 7, r: 6 }, { c: 8, r: 6 }]);
  // 命中继续攻击，普通命中不携带坐标
  const hit = session.attack(1, fromCoord('E5'));
  assert.equal(hit.result, 'hit');
  assert.equal(hit.cells, undefined);
  // 未命中也不携带（C1 是 P2 海域的空格，未命中后换人）
  const miss = session.attack(1, fromCoord('C1'));
  assert.equal(miss.result, 'miss');
  assert.equal(miss.cells, undefined);
});
