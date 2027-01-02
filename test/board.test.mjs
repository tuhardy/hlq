import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  BOARD_PRESETS, GameSession, checkBoard, coord, generateRandomFleet, isShipSunk, validatePlacement, cellsFor,
} from '../dist/engine.js';
import { createAi, aiContextFromView } from '../dist/ai.js';

const SIZES = [{ cols: 7, rows: 7 }, { cols: 9, rows: 7 }, { cols: 10, rows: 7 }, { cols: 10, rows: 10 }, { cols: 7, rows: 10 }];

function seeded(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 0x100000000;
  };
}

test('快捷尺寸第一个是 9×7，且全部合法', () => {
  assert.deepEqual({ ...BOARD_PRESETS[0] }, { cols: 9, rows: 7 });
  for (const b of BOARD_PRESETS) assert.equal(checkBoard(b), null);
});

test('尺寸超出 7 到 10 或非整数时报错', () => {
  for (const board of [{ cols: 6, rows: 7 }, { cols: 11, rows: 7 }, { cols: 9, rows: 6 }, { cols: 9.5, rows: 7 }]) {
    assert.notEqual(checkBoard(board), null);
    assert.throws(() => new GameSession({ board }), RangeError);
  }
});

test('不传尺寸时默认 10×10', () => {
  const session = new GameSession();
  assert.deepEqual(session.config.board, { cols: 10, rows: 10 });
  assert.deepEqual(session.viewFor(1).board, { cols: 10, rows: 10 });
});

for (const board of SIZES) {
  const label = `${board.cols}×${board.rows}`;

  test(`${label}：随机布船全部在界内且不重叠`, () => {
    const rng = seeded(board.cols * 31 + board.rows);
    for (let i = 0; i < 200; i += 1) {
      const fleet = generateRandomFleet({ board }, rng);
      const seen = new Set();
      for (const ship of fleet) {
        for (const cell of ship.cells) {
          assert.ok(cell.c >= 0 && cell.c < board.cols && cell.r >= 0 && cell.r < board.rows, `${label} 越界`);
          const key = coord(cell.c, cell.r);
   assert.equal(seen.has(key), false);
          seen.add(key);
        }
      }
      assert.equal(new GameSession({ board }).placeFleet(1, fleet).ok, true);
    }
  });

  test(`${label}：越界布船和越界攻击被拒`, () => {
    assert.equal(validatePlacement([], cellsFor(2, board.cols - 1, 0, 'h'), { board }).valid, false);
    assert.equal(validatePlacement([], cellsFor(2, 0, board.rows - 1, 'v'), { board }).valid, false);
    assert.equal(validatePlacement([], cellsFor(2, board.cols - 2, board.rows - 1, 'h'), { board }).valid, true);
    const session = new GameSession({ board });
    session.placeFleet(1, generateRandomFleet({ board }, seeded(1)));
    session.placeFleet(2, generateRandomFleet({ board }, seeded(2)));
    session.startBattle(1);
    assert.equal(session.attack(1, { c: board.cols, r: 0 }).ok, false);
    assert.equal(session.attack(1, { c: 0, r: board.rows }).ok, false);
    assert.equal(session.attack(1, { c: board.cols - 1, r: board.rows - 1 }).ok, true);
  });

  test(`${label}：AI 对 AI 打完整局，不出界、不重复，分出胜负`, () => {
    for (let seed = 1; seed <= 20; seed += 1) {
      const session = new GameSession({ board });
      session.placeFleet(1, generateRandomFleet({ board }, seeded(seed)));
      session.placeFleet(2, generateRandomFleet({ board }, seeded(seed + 1000)));
      session.startBattle(1);
      const ais = { 1: createAi('normal', seeded(seed * 7)), 2: createAi('normal', seeded(seed * 13)) };
      let guard = 0;
      while (session.phase !== 'result') {
        if (session.phase === 'handoff') session.confirmHandoff();
 const p = session.currentPlayer;
 const cell = ais[p].nextMove(aiContextFromView(session.viewFor(p)));
 assert.ok(cell);
        assert.ok(cell.c >= 0 && cell.c < board.cols && cell.r >= 0 && cell.r < board.rows, `${label} AI 选了界外格`);
        const out = session.attack(p, cell, session.version);
        assert.equal(out.ok, true, out.error);
 ais[p].onResult(out.key, out.result);
        assert.ok((guard += 1) <= board.cols * board.rows * 2);
      }
      const winner = session.winner;
      const loser = winner === 1 ? 2 : 1;
      assert.ok(session.fleets[loser].every(ship => isShipSunk(ship, session.attacks[winner])));
    }
  });
}
