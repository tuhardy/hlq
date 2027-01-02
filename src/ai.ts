// 晴海舰队 · 单人 AI
// 决策输入只含 AI 自己的公开战报与对手舰队摘要，不接收任何隐藏坐标。

import { coord, fromCoord } from './engine.js';
import type { AttackResult, Cell, PlayerView } from './engine.js';

export type Difficulty = 'easy' | 'normal' | 'hard';

export interface AiContext {
  cols: number;
  rows: number;
  /** AI 自己发出的攻击及公开结果。 */
  attacks: ReadonlyMap<string, AttackResult>;
  /** 仅长度与是否击沉，不含坐标。 */
  enemyShips: ReadonlyArray<{ len: number; sunk: boolean }>;
}

export interface AiPlayer {
  /** 没有合法目标时返回 null；正常对局在分出胜负前必有目标。 */
  nextMove(ctx: AiContext): Cell | null;
  onResult(key: string, result: AttackResult): void;
  reset(): void;
}

const DIRECTIONS: readonly Cell[] = [
  { c: 0, r: -1 },
  { c: 1, r: 0 },
  { c: 0, r: 1 },
  { c: -1, r: 0 },
];

class HuntTargetAi implements AiPlayer {
  private mode: 'hunt' | 'target' = 'hunt';
  private queue: Cell[] = [];
  private queued = new Set<string>();
  private attacked = new Set<string>();
  private parity: 0 | 1;
  /** 最近一次 nextMove 看到的棋盘尺寸；onResult 总在 nextMove 之后调用。 */
  private board = { cols: 10, rows: 10 };

  constructor(private readonly rng: () => number) {
    this.parity = this.randomParity();
  }

  /** 只重置策略状态；注入的 rng 流不会回卷。需要复现开局请用同一种子新建实例。 */
  reset(): void {
    this.mode = 'hunt';
    this.queue = [];
    this.queued.clear();
    this.attacked.clear();
    this.parity = this.randomParity();
  }

  nextMove(ctx: AiContext): Cell | null {
    this.board = { cols: ctx.cols, rows: ctx.rows };
    if (this.mode === 'target') {
      while (this.queue.length) {
        const cell = this.queue.pop()!;
        const key = coord(cell.c, cell.r);
        this.queued.delete(key);
        if (!ctx.attacks.has(key)) return cell;
      }
      this.mode = 'hunt';
    }

    const preferred = this.huntCandidates(ctx, this.parity);
    if (preferred.length) return this.pick(preferred);

    const otherParity = (1 - this.parity) as 0 | 1;
    const fallback = this.huntCandidates(ctx, otherParity);
    if (fallback.length) {
      this.parity = otherParity;
      return this.pick(fallback);
    }
    return null;
  }

  onResult(key: string, result: AttackResult): void {
    this.attacked.add(key);
    if (result === 'sunk') {
      // 击沉后保留队列：相邻未沉船的目标仍然有效，耗尽后自然回到搜索。
      this.mode = this.queue.length ? 'target' : 'hunt';
      return;
    }
    if (result !== 'hit') return;

    this.mode = 'target';
    const cell = fromCoord(key);
    for (const direction of DIRECTIONS) {
      const next = { c: cell.c + direction.c, r: cell.r + direction.r };
      if (next.c < 0 || next.c >= this.board.cols || next.r < 0 || next.r >= this.board.rows) continue;
      const nextKey = coord(next.c, next.r);
      if (this.attacked.has(nextKey) || this.queued.has(nextKey)) continue;
      this.queue.push(next);
      this.queued.add(nextKey);
    }
  }

  private randomParity(): 0 | 1 {
    return this.rng() < 0.5 ? 0 : 1;
  }

  private huntCandidates(ctx: AiContext, parity: 0 | 1): Cell[] {
    const cells: Cell[] = [];
    for (let r = 0; r < ctx.rows; r += 1) {
      for (let c = 0; c < ctx.cols; c += 1) {
        if ((c + r) % 2 !== parity) continue;
        if (!ctx.attacks.has(coord(c, r))) cells.push({ c, r });
      }
    }
    return cells;
  }

  private pick(cells: readonly Cell[]): Cell {
    return { ...cells[Math.floor(this.rng() * cells.length)] };
  }
}

export function createAi(difficulty: Difficulty, rng: () => number = Math.random): AiPlayer {
  if (difficulty === 'normal') return new HuntTargetAi(rng);
  throw new Error(`${difficulty} 难度尚未开放`);
}

/** 从公开玩家视角裁剪 AI 上下文；生产路径与测试共用，保证不泄露隐藏坐标。 */
export function aiContextFromView(view: PlayerView): AiContext {
  return {
    cols: view.board.cols,
    rows: view.board.rows,
    attacks: view.attacks,
    enemyShips: view.enemyFleet.map(ship => ({ len: ship.len, sunk: ship.sunk })),
  };
}
