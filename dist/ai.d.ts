import type { AttackResult, Cell, PlayerView } from './engine.js';
export type Difficulty = 'easy' | 'normal' | 'hard';
export interface AiContext {
    cols: number;
    rows: number;
    /** AI 自己发出的攻击及公开结果。 */
    attacks: ReadonlyMap<string, AttackResult>;
    /** 仅长度与是否击沉，不含坐标。 */
    enemyShips: ReadonlyArray<{
        len: number;
        sunk: boolean;
    }>;
}
export interface AiPlayer {
    /** 没有合法目标时返回 null；正常对局在分出胜负前必有目标。 */
    nextMove(ctx: AiContext): Cell | null;
    onResult(key: string, result: AttackResult): void;
    reset(): void;
}
export declare function createAi(difficulty: Difficulty, rng?: () => number): AiPlayer;
/** 从公开玩家视角裁剪 AI 上下文；生产路径与测试共用，保证不泄露隐藏坐标。 */
export declare function aiContextFromView(view: PlayerView): AiContext;
