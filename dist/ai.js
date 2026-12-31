// 晴海舰队 · 单人 AI
// 决策输入只含 AI 自己的公开战报与对手舰队摘要，不接收任何隐藏坐标。
import { BOARD_SIZE, coord, fromCoord } from './engine.js';
const DIRECTIONS = [
    { c: 0, r: -1 },
    { c: 1, r: 0 },
    { c: 0, r: 1 },
    { c: -1, r: 0 },
];
class HuntTargetAi {
    constructor(rng) {
        this.rng = rng;
        this.mode = 'hunt';
        this.queue = [];
        this.queued = new Set();
        this.attacked = new Set();
        this.parity = this.randomParity();
    }
    /** 只重置策略状态；注入的 rng 流不会回卷。需要复现开局请用同一种子新建实例。 */
    reset() {
        this.mode = 'hunt';
        this.queue = [];
        this.queued.clear();
        this.attacked.clear();
        this.parity = this.randomParity();
    }
    nextMove(ctx) {
        if (this.mode === 'target') {
            while (this.queue.length) {
                const cell = this.queue.pop();
                const key = coord(cell.c, cell.r);
                this.queued.delete(key);
                if (!ctx.attacks.has(key))
                    return cell;
            }
            this.mode = 'hunt';
        }
        const preferred = this.huntCandidates(ctx, this.parity);
        if (preferred.length)
            return this.pick(preferred);
        const otherParity = (1 - this.parity);
        const fallback = this.huntCandidates(ctx, otherParity);
        if (fallback.length) {
            this.parity = otherParity;
            return this.pick(fallback);
        }
        return null;
    }
    onResult(key, result) {
        this.attacked.add(key);
        if (result === 'sunk') {
            // 击沉后保留队列：相邻未沉船的目标仍然有效，耗尽后自然回到搜索。
            this.mode = this.queue.length ? 'target' : 'hunt';
            return;
        }
        if (result !== 'hit')
            return;
        this.mode = 'target';
        const cell = fromCoord(key);
        for (const direction of DIRECTIONS) {
            const next = { c: cell.c + direction.c, r: cell.r + direction.r };
            if (next.c < 0 || next.c >= BOARD_SIZE || next.r < 0 || next.r >= BOARD_SIZE)
                continue;
            const nextKey = coord(next.c, next.r);
            if (this.attacked.has(nextKey) || this.queued.has(nextKey))
                continue;
            this.queue.push(next);
            this.queued.add(nextKey);
        }
    }
    randomParity() {
        return this.rng() < 0.5 ? 0 : 1;
    }
    huntCandidates(ctx, parity) {
        const cells = [];
        for (let r = 0; r < ctx.boardSize; r += 1) {
            for (let c = 0; c < ctx.boardSize; c += 1) {
                if ((c + r) % 2 !== parity)
                    continue;
                if (!ctx.attacks.has(coord(c, r)))
                    cells.push({ c, r });
            }
        }
        return cells;
    }
    pick(cells) {
        return { ...cells[Math.floor(this.rng() * cells.length)] };
    }
}
export function createAi(difficulty, rng = Math.random) {
    if (difficulty === 'normal')
        return new HuntTargetAi(rng);
    throw new Error(`${difficulty} 难度尚未开放`);
}
/** 从公开玩家视角裁剪 AI 上下文；生产路径与测试共用，保证不泄露隐藏坐标。 */
export function aiContextFromView(view) {
    return {
        boardSize: BOARD_SIZE,
        attacks: view.attacks,
        enemyShips: view.enemyFleet.map(ship => ({ len: ship.len, sunk: ship.sunk })),
    };
}
