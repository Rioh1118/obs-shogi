import { oppositeColor, ShogiBoard } from "@/shared/lib/shogi/board";
import type { Color, Kind, RawKind } from "@/shared/lib/shogi/values";
import type { HandicapPreset } from "@/entities/kifu/model/handicap";
import type { JKFHand, JKFPiece, JKFState } from "@/entities/kifu/model/jkf";
import { BOARD_SIZE } from "@/entities/position/model/board";
import { isValidCoords } from "@/entities/position/lib/boardCoords";

/** 持ち駒にできる駒の種類。並びは `serializeDraft` の結果に含まれる */
export const HAND_KINDS = [
  "FU",
  "KY",
  "KE",
  "GI",
  "KI",
  "KA",
  "HI",
] as const satisfies readonly RawKind[];

export type HandKind = RawKind;

/** 盤の升。`x` は筋、`y` は段で、どちらも1から9までの値である */
export type Square = {
  x: number;
  y: number;
};

/** 升を、`Set` と `Map` のキーに使用する文字列に変換する */
export function squareKey(sq: Square): string {
  return `${sq.x},${sq.y}`;
}

const PROMOTED: Partial<Record<Kind, Kind>> = {
  FU: "TO",
  KY: "NY",
  KE: "NK",
  GI: "NG",
  KA: "UM",
  HI: "RY",
};

const UNPROMOTED: Partial<Record<Kind, Kind>> = Object.fromEntries(
  Object.entries(PROMOTED).map(([raw, promoted]) => [promoted, raw]),
);

/** 成駒の種類を返す。成ることができない駒と、成駒の場合は `null` を返す */
export function promotedKind(kind: Kind): Kind | null {
  return PROMOTED[kind] ?? null;
}

/** 成駒の場合は、成る前の種類を返す。成駒ではない場合は `kind` を返す */
export function unpromotedKind(kind: Kind): Kind {
  return UNPROMOTED[kind] ?? kind;
}

export function isHandKind(kind: Kind): kind is HandKind {
  return (HAND_KINDS as readonly Kind[]).includes(kind);
}

export function emptyHand(): JKFHand {
  return { FU: 0, KY: 0, KE: 0, GI: 0, KI: 0, KA: 0, HI: 0 };
}

function requireOnBoard(sq: Square): void {
  if (!isValidCoords(sq.x, sq.y)) throw new RangeError(`盤の外の升: (${sq.x}, ${sq.y})`);
}

function cloneState(state: JKFState): JKFState {
  return {
    color: state.color,
    board: state.board.map((file) => file.map((piece) => ({ ...piece }))),
    hands: [
      { ...emptyHand(), ...state.hands[0] },
      { ...emptyHand(), ...state.hands[1] },
    ],
  };
}

/**
 * 升の駒を返す。駒がない場合は `null` を返す。
 *
 * @throws {RangeError} 升が盤の範囲の外の場合
 */
export function pieceAt(state: JKFState, sq: Square): Required<JKFPiece> | null {
  requireOnBoard(sq);
  const piece = state.board[sq.x - 1]?.[sq.y - 1];
  if (!piece?.kind) return null;
  return { kind: piece.kind, color: piece.color ?? 0 };
}

export function piecesOnBoard(state: JKFState): { square: Square; piece: Required<JKFPiece> }[] {
  const found: { square: Square; piece: Required<JKFPiece> }[] = [];
  for (let x = 1; x <= BOARD_SIZE.WIDTH; x++) {
    for (let y = 1; y <= BOARD_SIZE.HEIGHT; y++) {
      const square = { x, y };
      const piece = pieceAt(state, square);
      if (piece) found.push({ square, piece });
    }
  }
  return found;
}

export function handCount(state: JKFState, color: Color, kind: HandKind): number {
  return state.hands[color]?.[kind] ?? 0;
}

export function canDropOn(state: JKFState, to: Square): boolean {
  return pieceAt(state, to) === null;
}

export function canSendToHand(piece: Required<JKFPiece>): boolean {
  return piece.kind !== "OU";
}

function setSquare(state: JKFState, sq: Square, piece: JKFPiece): void {
  state.board[sq.x - 1][sq.y - 1] = piece;
}

function pushToHand(state: JKFState, color: Color, kind: Kind): void {
  const raw = unpromotedKind(kind);
  if (!isHandKind(raw)) throw new Error(`駒台に載らない駒: ${kind}`);
  state.hands[color][raw] += 1;
}

export function movePieceOnBoard(state: JKFState, from: Square, to: Square): JKFState {
  const moving = pieceAt(state, from);
  if (!moving) throw new Error(`駒のない升から動かそうとした: (${from.x}, ${from.y})`);
  if (from.x === to.x && from.y === to.y) {
    throw new Error(`同じ升へ動かそうとした: (${to.x}, ${to.y})`);
  }

  const next = cloneState(state);
  const there = pieceAt(state, to);

  if (there && !canSendToHand(there)) {
    setSquare(next, to, moving);
    setSquare(next, from, there);
    return next;
  }

  if (there) pushToHand(next, moving.color, there.kind);
  setSquare(next, to, moving);
  setSquare(next, from, {});
  return next;
}

export function sendToHand(state: JKFState, from: Square, toHand: Color): JKFState {
  const piece = pieceAt(state, from);
  if (!piece) throw new Error(`駒のない升から送ろうとした: (${from.x}, ${from.y})`);
  if (!canSendToHand(piece)) throw new Error("玉は駒台に載らない");

  const next = cloneState(state);
  pushToHand(next, toHand, piece.kind);
  setSquare(next, from, {});
  return next;
}

export function dropFromHand(state: JKFState, kind: HandKind, color: Color, to: Square): JKFState {
  if (handCount(state, color, kind) <= 0) {
    throw new Error(`駒台に無い駒を置こうとした: ${kind}`);
  }
  if (!canDropOn(state, to)) throw new Error(`駒のある升へ置こうとした: (${to.x}, ${to.y})`);

  const next = cloneState(state);
  next.hands[color][kind] -= 1;
  setSquare(next, to, { kind, color });
  return next;
}

export function moveBetweenHands(
  state: JKFState,
  kind: HandKind,
  from: Color,
  to: Color,
): JKFState {
  if (from === to) throw new Error("同じ駒台へ移そうとした");
  if (handCount(state, from, kind) <= 0) {
    throw new Error(`駒台に無い駒を移そうとした: ${kind}`);
  }

  const next = cloneState(state);
  next.hands[from][kind] -= 1;
  next.hands[to][kind] += 1;
  return next;
}

/**
 * 駒を裏返した結果。`cyc` は、裏返した回数を周期（成ることができる駒は4、それ以外は2）で割った
 * 余りである。
 */
export type CycleStep = {
  kind: Kind;
  color: Color;
  cyc: number;
};

/**
 * 駒を1回裏返した結果を返す。成ることができる駒は、成っていない駒、成駒、相手の成っていない駒、
 * 相手の成駒の順に変わる。玉と金は、自分の駒と相手の駒を切り替える。
 *
 * `remembered` には、同じ升の前回の戻り値を渡す。`kind` と `color` が前回の結果と異なる場合は
 * 使用しないので、駒を移動した後に破棄する必要はない。
 *
 * @throws {RangeError} `remembered` の `cyc` が整数ではない場合
 */
export function cycleFrom(kind: Kind, color: Color, remembered?: CycleStep): CycleStep {
  const raw = unpromotedKind(kind);
  const promoted = promotedKind(raw);
  const period = promoted ? 4 : 2;

  const carried =
    remembered && remembered.kind === kind && remembered.color === color
      ? remembered.cyc
      : undefined;
  if (carried !== undefined && !Number.isInteger(carried)) {
    throw new RangeError(`巡目が整数でない: ${carried}`);
  }

  const current = (((carried ?? (UNPROMOTED[kind] ? 1 : 0)) % period) + period) % period;

  const owner: Color = (promoted ? current >= 2 : current === 1) ? oppositeColor(color) : color;
  const nextCyc = (current + 1) % period;

  if (!promoted) {
    return { kind: raw, color: nextCyc === 0 ? owner : oppositeColor(owner), cyc: nextCyc };
  }
  const steps: Array<{ kind: Kind; color: Color }> = [
    { kind: raw, color: owner },
    { kind: promoted, color: owner },
    { kind: raw, color: oppositeColor(owner) },
    { kind: promoted, color: oppositeColor(owner) },
  ];
  return { ...steps[nextCyc], cyc: nextCyc };
}

/**
 * 升の駒を裏返した局面と、次の呼び出しで `remembered` に渡す値を返す。`state` は変更しない。順序は
 * {@link cycleFrom} と同じである。
 *
 * @throws {Error} 升に駒がない場合
 */
export function cycleOnBoard(
  state: JKFState,
  sq: Square,
  remembered?: CycleStep,
): { state: JKFState; step: CycleStep } {
  const piece = pieceAt(state, sq);
  if (!piece) throw new Error(`駒のない升を裏返そうとした: (${sq.x}, ${sq.y})`);

  const step = cycleFrom(piece.kind, piece.color, remembered);
  const next = cloneState(state);
  setSquare(next, sq, { kind: step.kind, color: step.color });
  return { state: next, step };
}

/** 手番を `color` にした局面を返す。`state` は変更しない */
export function setTurn(state: JKFState, color: Color): JKFState {
  const next = cloneState(state);
  next.color = color;
  return next;
}

function stateFromBoard(shogi: ShogiBoard): JKFState {
  const board: JKFPiece[][] = [];
  for (let x = 1; x <= BOARD_SIZE.WIDTH; x++) {
    const file: JKFPiece[] = [];
    for (let y = 1; y <= BOARD_SIZE.HEIGHT; y++) {
      const piece = shogi.get(x, y);
      file.push(piece ? { kind: piece.kind, color: piece.color } : {});
    }
    board.push(file);
  }

  const hands: [JKFHand, JKFHand] = [emptyHand(), emptyHand()];
  for (const color of [0, 1] as const) {
    for (const piece of shogi.hands[color] ?? []) {
      const raw = unpromotedKind(piece.kind);
      if (!isHandKind(raw)) throw new Error(`駒台に載らない駒が持ち駒にある: ${piece.kind}`);
      hands[color][raw] += 1;
    }
  }

  return { color: shogi.turn, board, hands };
}

export function stateFromPreset(preset: HandicapPreset): JKFState {
  return stateFromBoard(ShogiBoard.fromInitial({ preset }));
}

/**
 * SFEN から局面を作成する。形式が正しくない場合と、駒の枚数が将棋の駒の1組より多い場合は、
 * 例外にしないで `null` を返す。SFEN の手数は局面に含まれない。
 */
export function stateFromSfen(sfen: string): JKFState | null {
  if (!isWellFormedSfen(sfen)) return null;

  let shogi: ShogiBoard;
  try {
    shogi = ShogiBoard.fromSfen(sfen);
  } catch {
    return null;
  }

  const state = stateFromBoard(shogi);
  return exceedsPieceSupply(state) ? null : state;
}

const SFEN_UNPROMOTED = "plnsgbrk";
const SFEN_PROMOTABLE = "plnsbr";

const SFEN_HAND_KIND: Record<string, HandKind> = {
  p: "FU",
  l: "KY",
  n: "KE",
  s: "GI",
  g: "KI",
  b: "KA",
  r: "HI",
};

const PIECE_SUPPLY = {
  FU: 18,
  KY: 4,
  KE: 4,
  GI: 4,
  KI: 4,
  KA: 2,
  HI: 2,
  OU: 2,
} as const satisfies Partial<Record<Kind, number>>;

function isWellFormedSfen(sfen: string): boolean {
  const [board, turn, hands] = sfen.trim().split(/\s+/);
  if (board === undefined || hands === undefined) return false;
  if (turn !== "b" && turn !== "w") return false;
  return isWellFormedBoardField(board) && isWellFormedHandField(hands);
}

function isWellFormedBoardField(field: string): boolean {
  const ranks = field.split("/");
  if (ranks.length !== BOARD_SIZE.HEIGHT) return false;

  for (const rank of ranks) {
    let files = 0;
    for (let i = 0; i < rank.length; i++) {
      const promoted = rank[i] === "+";
      const letter = promoted ? rank[++i] : rank[i];
      if (letter === undefined) return false;

      if (!promoted && /[1-9]/.test(letter)) {
        files += Number(letter);
        continue;
      }
      const allowed = promoted ? SFEN_PROMOTABLE : SFEN_UNPROMOTED;
      if (!allowed.includes(letter.toLowerCase())) return false;
      files += 1;
    }
    if (files !== BOARD_SIZE.WIDTH) return false;
  }
  return true;
}

function isWellFormedHandField(field: string): boolean {
  if (field === "-") return true;

  const counted: Partial<Record<HandKind, number>> = {};
  for (const m of field.matchAll(/(\d*)([a-zA-Z])/g)) {
    const kind = SFEN_HAND_KIND[m[2]!.toLowerCase()];
    if (!kind) return false;
    const n = m[1] === "" ? 1 : Number(m[1]);
    if (n < 1) return false;
    counted[kind] = (counted[kind] ?? 0) + n;
    if (counted[kind]! > PIECE_SUPPLY[kind]) return false;
  }
  return field.replace(/\d*[a-zA-Z]/g, "") === "";
}

function exceedsPieceSupply(state: JKFState): boolean {
  const total = new Map<Kind, number>();
  for (const { piece } of piecesOnBoard(state)) {
    const raw = unpromotedKind(piece.kind);
    total.set(raw, (total.get(raw) ?? 0) + 1);
  }
  for (const color of [0, 1] as const) {
    for (const kind of HAND_KINDS) {
      total.set(kind, (total.get(kind) ?? 0) + handCount(state, color, kind));
    }
  }
  return [...total].some(([kind, n]) => n > (PIECE_SUPPLY[kind as keyof typeof PIECE_SUPPLY] ?? 0));
}

function stateToBoard(state: JKFState): ShogiBoard {
  return ShogiBoard.fromInitial({ preset: "OTHER", data: state });
}

/** 局面を SFEN に変換する。局面は手数を保持しないので、SFEN の手数は常に1になる */
export function stateToSfen(state: JKFState): string {
  return stateToBoard(state).toSFENString();
}

/**
 * 2つの局面が同じかを比較するための文字列を返す。盤、持ち駒、手番が同じ場合に、同じ文字列になる。
 */
export function serializeDraft(state: JKFState): string {
  const squares: string[] = [];
  for (let x = 1; x <= BOARD_SIZE.WIDTH; x++) {
    for (let y = 1; y <= BOARD_SIZE.HEIGHT; y++) {
      const piece = pieceAt(state, { x, y });
      squares.push(piece ? `${piece.kind}${piece.color}` : ".");
    }
  }
  const hands = [0, 1]
    .map((color) => HAND_KINDS.map((kind) => handCount(state, color as Color, kind)).join(","))
    .join("|");
  return `${squares.join("")}|${hands}|${state.color}`;
}
