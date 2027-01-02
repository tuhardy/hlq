/** 默认棋盘边长（10×10），不传 board 配置时使用，保持旧行为。 */
export declare const BOARD_SIZE = 10;
export declare const COORD_LETTERS = "ABCDEFGHIJ";
/** 棋盘尺寸：列数 × 行数，各自取 MIN_BOARD_SIDE 到 MAX_BOARD_SIDE。 */
export interface BoardSpec {
    cols: number;
    rows: number;
}
export declare const MIN_BOARD_SIDE = 7;
export declare const MAX_BOARD_SIDE = 10;
export declare const DEFAULT_BOARD: Readonly<BoardSpec>;
/** 界面快捷尺寸，第一个是新 UI 的默认值。 */
export declare const BOARD_PRESETS: readonly Readonly<BoardSpec>[];
/** 校验棋盘尺寸；合法返回 null，否则返回原因。 */
export declare function checkBoard(board: BoardSpec): string | null;
export declare function inBoard(cell: Cell, board?: BoardSpec): boolean;
export type ShipType = 'carrier' | 'battleship' | 'cruiser' | 'submarine' | 'patrol';
export type Orientation = 'h' | 'v';
export type Player = 1 | 2;
export type Phase = 'placement' | 'handoff' | 'battle' | 'result';
export type AttackResult = 'miss' | 'hit' | 'sunk';
export interface Cell {
    c: number;
    r: number;
}
export interface ShipSpec {
    type: ShipType;
    name: string;
    short: string;
    len: number;
}
export interface Ship extends ShipSpec {
    rot: Orientation;
    cells: Cell[];
}
/** 标准舰队：5、4、3、3、2。 */
export declare const FLEET_TEMPLATE: readonly ShipSpec[];
export interface SessionConfig {
    /** 为 false 时，舰船之间不能相邻（含对角）。默认 true（与当前玩法一致）。 */
    adjacentShipsAllowed?: boolean;
    /** 棋盘尺寸，默认 10×10。 */
    board?: BoardSpec;
}
export interface Stats {
    attacks: number;
    hits: number;
    sunk: number;
}
export interface Handoff {
    /** 接下来接手手机的玩家。 */
    player: Player;
    /** 交接后进入的阶段。 */
    next: 'placement' | 'battle';
    reason: 'placement' | 'start' | 'miss';
}
/** 对手舰队在己方视角下的可见信息；坐标只在舰船被击沉后公开，未击沉的舰船绝不包含坐标。 */
export interface EnemyShipSummary {
    type: ShipType;
    name: string;
    short: string;
    len: number;
    sunk: boolean;
    /** 仅在 sunk 为 true 时存在。 */
    rot?: Orientation;
    /** 仅在 sunk 为 true 时存在。 */
    cells?: Cell[];
}
export interface PlayerView {
    player: Player;
    /** 双方棋盘尺寸相同。 */
    board: BoardSpec;
    ownFleet: Ship[];
    enemyFleet: EnemyShipSummary[];
    /** 我方发出的攻击及其结果。 */
    attacks: Map<string, AttackResult>;
    /** 对方打到我方的攻击及其结果。 */
    incoming: Map<string, AttackResult>;
}
export interface PlacementCheck {
    valid: boolean;
    reason?: string;
}
export interface ShipPlacement {
    c: number;
    r: number;
    rot: Orientation;
}
/** 由一组「锚点 + 朝向」生成完整舰队（顺序对应 FLEET_TEMPLATE）。 */
export declare function fleetFromLayout(layout: readonly ShipPlacement[]): Ship[];
export declare function coord(c: number, r: number): string;
export declare function fromCoord(value: string): Cell;
export declare function cellsFor(len: number, c: number, r: number, rot: Orientation): Cell[];
export declare function cloneFleet(fleet: readonly Ship[]): Ship[];
export declare function isShipSunk(ship: Ship, attacks: ReadonlyMap<string, AttackResult>): boolean;
export declare function statsFrom(attacks: ReadonlyMap<string, AttackResult>): Stats;
export declare function isFleetComplete(fleet: readonly Ship[]): boolean;
/**
 * 校验候选舰船格子是否合法。`others` 为棋盘上已放置的其它舰船（不含待校验舰船自身）。
 */
export declare function validatePlacement(others: readonly Ship[], cells: readonly Cell[], config?: SessionConfig): PlacementCheck;
/** 随机生成完整舰队；有界重试，失败时绝不返回残缺舰队。 */
export declare function generateRandomFleet(config?: SessionConfig, rng?: () => number): Ship[];
export interface AttackOutcome {
    ok: boolean;
    error?: string;
    result?: AttackResult;
    key?: string;
    cell?: Cell;
    shipName?: string;
    won?: boolean;
    nextPlayer?: Player;
    /** 击沉时返回被击沉舰船的公开信息；普通命中与未命中不返回。 */
    type?: ShipType;
    rot?: Orientation;
    cells?: Cell[];
}
/** 一局对战的状态容器 + 规则入口。 */
export declare class GameSession {
    readonly config: SessionConfig & {
        board: BoardSpec;
    };
    phase: Phase;
    fleets: Record<Player, Ship[] | null>;
    attacks: Record<Player, Map<string, AttackResult>>;
    stats: Record<Player, Stats>;
    currentPlayer: Player;
    turn: number;
    winner: Player | null;
    handoff: Handoff | null;
    /** 每次状态变更 +1，可用于拒绝「过期版本」的操作。 */
    version: number;
    constructor(config?: SessionConfig);
    /** 当前玩家有权看到的信息；对手舰船只给「是否击沉」，不给坐标。 */
    viewFor(player: Player): PlayerView;
    /** 记录一名玩家布好的舰队。要求处于布船阶段、该玩家尚未布船、且舰队完整合法。 */
    placeFleet(player: Player, fleet: readonly Ship[]): {
        ok: boolean;
        error?: string;
    };
    /** 双方布船完成后直接开战；双人隐私交接仍使用 prepareHandoff / confirmHandoff。 */
    startBattle(player?: Player): {
        ok: boolean;
        error?: string;
    };
    /** 进入交接阶段（由界面按流程触发，例如 P1 布完船、或战斗未命中换人）。 */
    prepareHandoff(handoff: Handoff): void;
    /** 完成交接，进入交接目标阶段。 */
    confirmHandoff(): {
        phase: Phase;
        player: Player;
    };
    /**
     * 执行一次攻击。命中继续（不换人）；未命中换人并进入交接；击沉全部对手舰船则胜利。
     * 传入 expectedVersion 时，若会话版本不一致则拒绝该次操作。
     */
    attack(player: Player, cell: Cell, expectedVersion?: number): AttackOutcome;
}
