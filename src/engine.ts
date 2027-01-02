// 晴海舰队 · 海战棋 纯规则引擎
// 无 DOM、无浏览器 API、无网络依赖。可供浏览器、测试，以及后续 Cocos Creator 复用。
//
// 只负责：坐标系、布船合法性、攻击结算、胜负判定，以及一局对战的会话状态与玩家视角。
// 界面只通过 PlayerView 读取「当前玩家有权看到」的数据，绝不暴露对方隐藏的舰船坐标。

/** 默认棋盘边长（10×10），不传 board 配置时使用，保持旧行为。 */
export const BOARD_SIZE = 10;
export const COORD_LETTERS = 'ABCDEFGHIJ';

/** 棋盘尺寸：列数 × 行数，各自取 MIN_BOARD_SIDE 到 MAX_BOARD_SIDE。 */
export interface BoardSpec {
  cols: number;
  rows: number;
}

export const MIN_BOARD_SIDE = 7;
export const MAX_BOARD_SIDE = 10;
export const DEFAULT_BOARD: Readonly<BoardSpec> = Object.freeze({ cols: BOARD_SIZE, rows: BOARD_SIZE });
/** 界面快捷尺寸，第一个是新 UI 的默认值。 */
export const BOARD_PRESETS: readonly Readonly<BoardSpec>[] = Object.freeze([
  { cols: 9, rows: 7 },
  { cols: 10, rows: 7 },
  { cols: 10, rows: 10 },
  { cols: 8, rows: 8 },
]);

/** 校验棋盘尺寸；合法返回 null，否则返回原因。 */
export function checkBoard(board: BoardSpec): string | null {
  for (const side of [board.cols, board.rows]) {
    if (!Number.isInteger(side) || side < MIN_BOARD_SIDE || side > MAX_BOARD_SIDE) {
      return `棋盘行列需为 ${MIN_BOARD_SIDE} 到 ${MAX_BOARD_SIDE} 的整数`;
    }
  }
  return null;
}

export function inBoard(cell: Cell, board: BoardSpec = DEFAULT_BOARD): boolean {
  return Number.isInteger(cell.c) && Number.isInteger(cell.r) &&
    cell.c >= 0 && cell.c < board.cols && cell.r >= 0 && cell.r < board.rows;
}

function boardOf(config: SessionConfig): BoardSpec {
  return config.board ?? DEFAULT_BOARD;
}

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
export const FLEET_TEMPLATE: readonly ShipSpec[] = [
  { type: 'carrier', name: '航空母舰', short: '航母', len: 5 },
  { type: 'battleship', name: '战列舰', short: '战列', len: 4 },
  { type: 'cruiser', name: '巡洋舰', short: '巡洋', len: 3 },
  { type: 'submarine', name: '潜艇', short: '潜艇', len: 3 },
  { type: 'patrol', name: '巡逻艇', short: '巡逻', len: 2 },
];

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
export function fleetFromLayout(layout: readonly ShipPlacement[]): Ship[] {
  return FLEET_TEMPLATE.map((spec, index) => {
    const pos = layout[index];
    return { ...spec, rot: pos.rot, cells: cellsFor(spec.len, pos.c, pos.r, pos.rot) };
  });
}

export function coord(c: number, r: number): string {
  return COORD_LETTERS[c] + (r + 1);
}

export function fromCoord(value: string): Cell {
  return { c: COORD_LETTERS.indexOf(value[0]), r: Number(value.slice(1)) - 1 };
}

export function cellsFor(len: number, c: number, r: number, rot: Orientation): Cell[] {
  return Array.from({ length: len }, (_, i) => ({
    c: c + (rot === 'h' ? i : 0),
    r: r + (rot === 'v' ? i : 0),
  }));
}

export function cloneFleet(fleet: readonly Ship[]): Ship[] {
  return fleet.map((ship) => ({ ...ship, cells: ship.cells.map((cell) => ({ ...cell })) }));
}

export function isShipSunk(ship: Ship, attacks: ReadonlyMap<string, AttackResult>): boolean {
  return ship.cells.every((cell) => {
    const result = attacks.get(coord(cell.c, cell.r));
    return result === 'hit' || result === 'sunk';
  });
}

export function statsFrom(attacks: ReadonlyMap<string, AttackResult>): Stats {
  const values = [...attacks.values()];
  return {
    attacks: values.length,
    hits: values.filter((result) => result === 'hit' || result === 'sunk').length,
    sunk: values.filter((result) => result === 'sunk').length,
  };
}

export function isFleetComplete(fleet: readonly Ship[]): boolean {
  return FLEET_TEMPLATE.every((spec) => fleet.some((ship) => ship.type === spec.type && ship.cells.length === spec.len));
}

/**
 * 校验候选舰船格子是否合法。`others` 为棋盘上已放置的其它舰船（不含待校验舰船自身）。
 */
export function validatePlacement(
  others: readonly Ship[],
  cells: readonly Cell[],
  config: SessionConfig = {},
): PlacementCheck {
  const board = boardOf(config);
  const occupied = new Set<string>();
  for (const ship of others) {
    for (const cell of ship.cells) occupied.add(coord(cell.c, cell.r));
  }
  for (const cell of cells) {
    if (!inBoard(cell, board)) {
      return { valid: false, reason: '越界' };
    }
    if (occupied.has(coord(cell.c, cell.r))) {
      return { valid: false, reason: '与已放置舰船重叠' };
    }
  }
  if (config.adjacentShipsAllowed === false) {
    for (const cell of cells) {
      for (const ship of others) {
        for (const other of ship.cells) {
          if (Math.abs(other.c - cell.c) <= 1 && Math.abs(other.r - cell.r) <= 1) {
            return { valid: false, reason: '舰船之间需要留出间隔' };
          }
        }
      }
    }
  }
  return { valid: true };
}

/** 随机生成完整舰队；有界重试，失败时绝不返回残缺舰队。 */
export function generateRandomFleet(config: SessionConfig = {}, rng: () => number = Math.random): Ship[] {
  const board = boardOf(config);
  const fleet: Ship[] = [];
  for (const spec of FLEET_TEMPLATE) {
    let placed = false;
    for (let attempt = 0; attempt < 400 && !placed; attempt += 1) {
      const rot: Orientation = rng() < 0.5 ? 'h' : 'v';
      const c = Math.floor(rng() * board.cols);
      const r = Math.floor(rng() * board.rows);
      const cells = cellsFor(spec.len, c, r, rot);
      if (validatePlacement(fleet, cells, config).valid) {
        fleet.push({ ...spec, rot, cells });
        placed = true;
      }
    }
    if (!placed) throw new Error(`无法为${spec.name}生成合法位置，请重试`);
  }
  return fleet;
}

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
export class GameSession {
  readonly config: SessionConfig & { board: BoardSpec };
  phase: Phase = 'placement';
  fleets: Record<Player, Ship[] | null> = { 1: null, 2: null };
  attacks: Record<Player, Map<string, AttackResult>> = { 1: new Map(), 2: new Map() };
  stats: Record<Player, Stats> = {
    1: { attacks: 0, hits: 0, sunk: 0 },
    2: { attacks: 0, hits: 0, sunk: 0 },
  };
  currentPlayer: Player = 1;
  turn = 1;
  winner: Player | null = null;
  handoff: Handoff | null = null;
  /** 每次状态变更 +1，可用于拒绝「过期版本」的操作。 */
  version = 0;

  constructor(config: SessionConfig = {}) {
    const board = config.board ?? DEFAULT_BOARD;
    const problem = checkBoard(board);
    if (problem) throw new RangeError(problem);
    this.config = { adjacentShipsAllowed: true, ...config, board: { cols: board.cols, rows: board.rows } };
  }

  /** 当前玩家有权看到的信息；对手舰船只给「是否击沉」，不给坐标。 */
  viewFor(player: Player): PlayerView {
    const opponent = player === 1 ? 2 : 1;
    const own = this.fleets[player] ?? [];
    const enemy = this.fleets[opponent] ?? [];
    const outgoing = this.attacks[player];
    return {
      player,
      board: { ...this.config.board },
      ownFleet: cloneFleet(own),
      enemyFleet: enemy.map((ship) => {
        const sunk = isShipSunk(ship, outgoing);
        return {
          type: ship.type,
          name: ship.name,
          short: ship.short,
          len: ship.len,
          sunk,
          ...(sunk
            ? { rot: ship.rot, cells: ship.cells.map((cell) => ({ ...cell })) }
            : {}),
        };
      }),
      attacks: new Map(outgoing),
      incoming: new Map(this.attacks[opponent]),
    };
  }

  /** 记录一名玩家布好的舰队。要求处于布船阶段、该玩家尚未布船、且舰队完整合法。 */
  placeFleet(player: Player, fleet: readonly Ship[]): { ok: boolean; error?: string } {
    if (this.phase !== 'placement') return { ok: false, error: '当前不在布船阶段' };
    if (this.fleets[player]) return { ok: false, error: '该玩家已经布好舰队' };
    if (!isFleetComplete(fleet)) return { ok: false, error: '需要完整放置 5 艘舰船' };
    const seen = new Set<string>();
    for (const ship of fleet) {
      for (const cell of ship.cells) {
        if (!inBoard(cell, this.config.board)) {
          return { ok: false, error: '舰队坐标越界' };
        }
        const key = coord(cell.c, cell.r);
        if (seen.has(key)) return { ok: false, error: '舰队内部有重叠' };
        seen.add(key);
      }
    }
    if (this.config.adjacentShipsAllowed === false) {
      for (let i = 0; i < fleet.length; i += 1) {
        for (let j = i + 1; j < fleet.length; j += 1) {
          if (!validatePlacement([fleet[i]], fleet[j].cells, this.config).valid) {
            return { ok: false, error: '舰船之间需要留出间隔' };
          }
        }
      }
    }
    this.fleets[player] = cloneFleet(fleet);
    this.version += 1;
    return { ok: true };
  }

  /** 双方布船完成后直接开战；双人隐私交接仍使用 prepareHandoff / confirmHandoff。 */
  startBattle(player: Player = 1): { ok: boolean; error?: string } {
    if (this.phase !== 'placement') return { ok: false, error: '当前不能开始战斗' };
    if (!this.fleets[1] || !this.fleets[2]) return { ok: false, error: '双方都完成布船后才能开战' };
    this.phase = 'battle';
    this.currentPlayer = player;
    this.handoff = null;
    this.version += 1;
    return { ok: true };
  }

  /** 进入交接阶段（由界面按流程触发，例如 P1 布完船、或战斗未命中换人）。 */
  prepareHandoff(handoff: Handoff): void {
    this.handoff = handoff;
    this.phase = 'handoff';
    this.version += 1;
  }

  /** 完成交接，进入交接目标阶段。 */
  confirmHandoff(): { phase: Phase; player: Player } {
    const handoff = this.handoff;
    if (!handoff) return { phase: this.phase, player: this.currentPlayer };
    this.handoff = null;
    if (handoff.next === 'placement') {
      this.phase = 'placement';
      this.currentPlayer = handoff.player;
    } else {
      this.phase = 'battle';
      this.currentPlayer = handoff.player;
    }
    this.version += 1;
    return { phase: this.phase, player: this.currentPlayer };
  }

  /**
   * 执行一次攻击。命中继续（不换人）；未命中换人并进入交接；击沉全部对手舰船则胜利。
   * 传入 expectedVersion 时，若会话版本不一致则拒绝该次操作。
   */
  attack(player: Player, cell: Cell, expectedVersion?: number): AttackOutcome {
    if (expectedVersion !== undefined && expectedVersion !== this.version) {
      return { ok: false, error: '操作已过期，请刷新后重试' };
    }
    if (this.phase !== 'battle') return { ok: false, error: '当前不在战斗阶段' };
    if (this.currentPlayer !== player) return { ok: false, error: '还没轮到该玩家' };
    if (!inBoard(cell, this.config.board)) {
      return { ok: false, error: '坐标越界' };
    }
    const key = coord(cell.c, cell.r);
    const attacks = this.attacks[player];
    if (attacks.has(key)) return { ok: false, error: '这格已经攻击过' };

    const opponent = player === 1 ? 2 : 1;
    const enemyFleet = this.fleets[opponent] ?? [];
    const target = enemyFleet.find((ship) => ship.cells.some((sc) => sc.c === cell.c && sc.r === cell.r));

    let result: AttackResult = 'miss';
    let shipName = '';
    let sunkType: ShipType | undefined;
    let sunkRot: Orientation | undefined;
    let sunkCells: Cell[] | undefined;
    if (target) {
      attacks.set(key, 'hit');
      result = isShipSunk(target, attacks) ? 'sunk' : 'hit';
      shipName = target.name;
      if (result === 'sunk') {
        sunkType = target.type;
        sunkRot = target.rot;
        sunkCells = target.cells.map((cell) => ({ ...cell }));
      }
    }
    attacks.set(key, result);
    this.stats[player] = statsFrom(attacks);

    const won = enemyFleet.every((ship) => isShipSunk(ship, attacks));
    if (won) {
      this.phase = 'result';
      this.winner = player;
      this.handoff = null;
    } else if (result === 'miss') {
      this.currentPlayer = opponent;
      this.turn += 1;
      this.handoff = { player: opponent, next: 'battle', reason: 'miss' };
      this.phase = 'handoff';
    }
    this.version += 1;

    return {
      ok: true, result, key, cell, shipName, won, nextPlayer: this.currentPlayer,
      ...(sunkType ? { type: sunkType, rot: sunkRot, cells: sunkCells } : {}),
    };
  }
}
