import { attackersOf } from "@/shared/lib/shogi/attackers";
import { listRuleViolations } from "@/shared/lib/shogi/ruleViolations";
import { Color, type Kind, type RawKind } from "@/shared/lib/shogi/values";

/** 盤と駒台の駒 */
export type BoardPiece = { color: Color; kind: Kind };

type Square = { x: number; y: number };

/** 局面の値（JKF の `initial.data` と同じ形） */
export type BoardState = {
  color: Color;
  board: { color?: Color; kind?: Kind }[][];
  hands: [Partial<Record<RawKind, number>>, Partial<Record<RawKind, number>>];
};

const PROMOTED: Partial<Record<Kind, Kind>> = {
  FU: "TO",
  KY: "NY",
  KE: "NK",
  GI: "NG",
  KA: "UM",
  HI: "RY",
};

const UNPROMOTED: Partial<Record<Kind, Kind>> = {
  TO: "FU",
  NY: "KY",
  NK: "KE",
  NG: "GI",
  UM: "KA",
  RY: "HI",
};

export function promotedKind(kind: Kind): Kind {
  return PROMOTED[kind] ?? kind;
}

export function unpromotedKind(kind: Kind): Kind {
  return UNPROMOTED[kind] ?? kind;
}

function isPromotedKind(kind: Kind): boolean {
  return kind in UNPROMOTED;
}

export function oppositeColor(color: Color): Color {
  return color === Color.Black ? Color.White : Color.Black;
}

const SFEN_LETTER: Partial<Record<Kind, string>> = {
  FU: "P",
  KY: "L",
  KE: "N",
  GI: "S",
  KI: "G",
  KA: "B",
  HI: "R",
  OU: "K",
};

const KIND_OF_SFEN: Record<string, Kind> = {
  P: "FU",
  L: "KY",
  N: "KE",
  S: "GI",
  G: "KI",
  B: "KA",
  R: "HI",
  K: "OU",
};

/** SFEN の持ち駒の欄に書く順 */
const SFEN_HAND_ORDER = ["R", "B", "G", "S", "N", "L", "P", "r", "b", "g", "s", "n", "l", "p"];

function sfenOf(piece: BoardPiece): string {
  const letter = SFEN_LETTER[unpromotedKind(piece.kind)];
  if (!letter) throw new Error(`SFEN に綴れない駒: ${piece.kind}`);
  return (
    (isPromotedKind(piece.kind) ? "+" : "") +
    (piece.color === Color.Black ? letter : letter.toLowerCase())
  );
}

function pieceOfSfen(token: string): BoardPiece {
  const promoted = token.startsWith("+");
  const letter = promoted ? token.slice(1) : token;
  const kind = KIND_OF_SFEN[letter.toUpperCase()];
  if (!kind) throw new Error(`SFEN の駒を読めない: ${token}`);
  return {
    color: letter === letter.toUpperCase() ? Color.Black : Color.White,
    kind: promoted ? promotedKind(kind) : kind,
  };
}

function isOnBoard(x: number, y: number): boolean {
  return Number.isInteger(x) && Number.isInteger(y) && x >= 1 && x <= 9 && y >= 1 && y <= 9;
}

function emptyBoard(): (BoardPiece | null)[][] {
  return Array.from({ length: 9 }, () => Array.from({ length: 9 }, () => null));
}

/** 駒落ちの名前ごとの、上手（後手）の1段目と2段目。平手との違いはここだけ */
const HANDICAP_TOP_RANKS: Record<string, [string, string]> = {
  HIRATE: ["lnsgkgsnl", "1r5b1"],
  KY: ["lnsgkgsn1", "1r5b1"],
  KY_R: ["1nsgkgsnl", "1r5b1"],
  KA: ["lnsgkgsnl", "1r7"],
  HI: ["lnsgkgsnl", "7b1"],
  HIKY: ["lnsgkgsn1", "7b1"],
  "2": ["lnsgkgsnl", "9"],
  "3": ["lnsgkgsn1", "9"],
  "4": ["1nsgkgsn1", "9"],
  "5": ["2sgkgsn1", "9"],
  "5_L": ["1nsgkgs2", "9"],
  "6": ["2sgkgs2", "9"],
  "7_R": ["3gkgs2", "9"],
  "7_L": ["2sgkg3", "9"],
  "8": ["3gkg3", "9"],
  "10": ["4k4", "9"],
};

/** 手合割の名前（JKF の `initial.preset`）の開始局面の SFEN。平手のほかは後手から指す */
export function presetSfen(preset: string): string {
  const ranks = HANDICAP_TOP_RANKS[preset];
  if (!ranks) throw new Error(`手合割の名前を読めない: ${preset}`);
  const turn = preset === "HIRATE" ? "b" : "w";
  return `${ranks[0]}/${ranks[1]}/ppppppppp/9/9/9/PPPPPPPPP/1B5R1/LNSGKGSNL ${turn} - 1`;
}

/**
 * 盤・駒台・手番。棋譜の再生器と局面の編集が、手を指して戻すのに使う。
 *
 * 持ち駒は駒の並びで持ち、取った順・置いた順に後ろへ足す。画面の駒台はこの順で描く。
 * `move` と `drop` は、駒の動き・手番・二歩・行き所の無い升だけを見る（王手の放置や打ち歩詰めは見ない）。
 * どれも oxshogi に問い、盤は将棋の規則を持たない。指せる手の一覧は `legalMoves.ts`。
 */
export class ShogiBoard {
  /** 筋（1〜9）ごとの段（1〜9）の並び。`board[x - 1][y - 1]` */
  board: (BoardPiece | null)[][];
  hands: [BoardPiece[], BoardPiece[]];
  turn: Color;

  private constructor(
    board: (BoardPiece | null)[][],
    hands: [BoardPiece[], BoardPiece[]],
    turn: Color,
  ) {
    this.board = board;
    this.hands = hands;
    this.turn = turn;
  }

  static fromSfen(sfen: string): ShogiBoard {
    const [placement, turn, hands = "-"] = sfen.trim().split(/\s+/);
    if (turn !== "b" && turn !== "w") throw new Error(`SFEN を読めない: ${sfen}`);
    const board = emptyBoard();
    const rows = placement.split("/");
    if (rows.length !== 9) throw new Error(`SFEN を読めない: ${sfen}`);
    rows.forEach((row, rank) => {
      let file = 9;
      const tokens = row.match(/\+?[A-Za-z]|\d/g) ?? [];
      for (const token of tokens) {
        if (/^\d$/.test(token)) {
          file -= Number(token);
        } else {
          if (file < 1) throw new Error(`SFEN を読めない: ${sfen}`);
          board[file - 1][rank] = pieceOfSfen(token);
          file -= 1;
        }
      }
    });
    const handPieces: [BoardPiece[], BoardPiece[]] = [[], []];
    if (hands !== "-") {
      for (const [, count, letter] of hands.matchAll(/(\d*)([A-Za-z])/g)) {
        const piece = pieceOfSfen(letter);
        for (let i = 0; i < (count ? Number(count) : 1); i++) {
          handPieces[piece.color].push({ ...piece });
        }
      }
    }
    return new ShogiBoard(board, handPieces, turn === "b" ? Color.Black : Color.White);
  }

  /** JKF の `initial` から作る。無ければ平手。`OTHER` は `data` の局面 */
  static fromInitial(initial?: { preset: string; data?: BoardState }): ShogiBoard {
    const preset = initial?.preset ?? "HIRATE";
    if (preset !== "OTHER") return ShogiBoard.fromSfen(presetSfen(preset));
    const data = initial?.data;
    if (!data) throw new Error("手合割が OTHER なのに局面が無い");
    const board = emptyBoard();
    for (let x = 0; x < 9; x++) {
      for (let y = 0; y < 9; y++) {
        const square = data.board[x]?.[y];
        if (square?.kind && square.color !== undefined) {
          board[x][y] = { color: square.color, kind: square.kind };
        }
      }
    }
    const hands: [BoardPiece[], BoardPiece[]] = [[], []];
    for (const color of [Color.Black, Color.White]) {
      for (const [kind, count] of Object.entries(data.hands[color])) {
        for (let i = 0; i < (count ?? 0); i++) hands[color].push({ color, kind: kind as Kind });
      }
    }
    return new ShogiBoard(board, hands, data.color);
  }

  clone(): ShogiBoard {
    return new ShogiBoard(
      this.board.map((file) => file.map((piece) => (piece ? { ...piece } : null))),
      [this.hands[0].map((p) => ({ ...p })), this.hands[1].map((p) => ({ ...p }))],
      this.turn,
    );
  }

  /** @throws {Error} 盤の外の升 */
  get(x: number, y: number): BoardPiece | null {
    if (!isOnBoard(x, y)) throw new Error(`盤の外の升: ${x}${y}`);
    return this.board[x - 1][y - 1];
  }

  private set(x: number, y: number, piece: BoardPiece | null): void {
    this.board[x - 1][y - 1] = piece;
  }

  /** 駒台の駒の種類ごとの枚数 */
  getHandsSummary(color: Color): Record<RawKind, number> {
    const summary: Record<RawKind, number> = { FU: 0, KY: 0, KE: 0, GI: 0, KI: 0, KA: 0, HI: 0 };
    for (const piece of this.hands[color]) summary[piece.kind as RawKind] += 1;
    return summary;
  }

  /**
   * `from` の駒を `to` へ動かす。取った駒は成りを戻して取った側の駒台の後ろへ足す。
   * 行き所の無くなる駒は `promote` が無くても成る。手番でない駒や、動けない升へは投げる。
   */
  move(fromX: number, fromY: number, toX: number, toY: number, promote = false): void {
    const piece = this.get(fromX, fromY);
    if (!piece) throw new Error(`${fromX}${fromY} に駒が無い`);
    if (piece.color !== this.turn) throw new Error("手番でない駒は動かせない");
    const captured = this.get(toX, toY);
    const reaches =
      captured?.color !== piece.color &&
      attackersOf(this.toSFENString(), { x: toX, y: toY }, piece).some(
        (square) => square.x === fromX && square.y === fromY,
      );
    if (!reaches) throw new Error(`${fromX}${fromY} から ${toX}${toY} へは動けない`);
    if (captured) {
      this.hands[piece.color].push({ color: piece.color, kind: unpromotedKind(captured.kind) });
    }
    this.set(toX, toY, {
      color: piece.color,
      kind: promote ? promotedKind(piece.kind) : piece.kind,
    });
    this.set(fromX, fromY, null);
    if (!promote && this.violationsAt(toX, toY).includes("deadPiece")) {
      this.set(toX, toY, { color: piece.color, kind: promotedKind(piece.kind) });
    }
    this.turn = oppositeColor(this.turn);
  }

  /** `move` を戻す。`capture` は取った駒の種類（成った駒なら成ったまま） */
  unmove(
    fromX: number,
    fromY: number,
    toX: number,
    toY: number,
    promote = false,
    capture?: Kind,
  ): void {
    const piece = this.get(toX, toY);
    if (!piece) throw new Error(`${toX}${toY} に駒が無い`);
    if (piece.color === this.turn) throw new Error("手番の側の駒は戻せない");
    this.set(fromX, fromY, {
      color: piece.color,
      kind: promote ? unpromotedKind(piece.kind) : piece.kind,
    });
    this.set(toX, toY, null);
    if (capture) {
      this.popFromHand(unpromotedKind(capture), piece.color);
      this.set(toX, toY, { color: oppositeColor(piece.color), kind: capture });
    }
    this.turn = oppositeColor(this.turn);
  }

  /** `color`（既定は手番）の駒台の `kind` を打つ。二歩・行き所の無い升・手番でない側は投げる */
  drop(toX: number, toY: number, kind: Kind, color: Color = this.turn): void {
    if (color !== this.turn) throw new Error("手番でない側は打てない");
    if (this.get(toX, toY)) throw new Error(`${toX}${toY} に駒がある`);
    if (!this.hands[color].some((piece) => piece.kind === kind)) {
      throw new Error(`駒台に ${kind} が無い`);
    }
    this.set(toX, toY, { color, kind });
    if (this.violationsAt(toX, toY).length > 0) {
      this.set(toX, toY, null);
      throw new Error(`${toX}${toY} へ ${kind} は打てない`);
    }
    this.set(toX, toY, this.popFromHand(kind, color));
    this.turn = oppositeColor(this.turn);
  }

  /** `drop` を戻す */
  undrop(toX: number, toY: number): void {
    const piece = this.get(toX, toY);
    if (!piece) throw new Error(`${toX}${toY} に駒が無い`);
    if (piece.color === this.turn) throw new Error("手番の側の駒は戻せない");
    this.hands[piece.color].push(piece);
    this.set(toX, toY, null);
    this.turn = oppositeColor(this.turn);
  }

  /**
   * `(x, y)` の駒が当たる反則（行き所の無い駒、二歩の歩）。判定は oxshogi の `listRuleViolations`。
   * 他の升の反則（開いた棋譜の開始局面にある二歩など）は数えない
   */
  private violationsAt(x: number, y: number): ("deadPiece" | "doublePawn")[] {
    const at = (square: Square) => square.x === x && square.y === y;
    return listRuleViolations(this.toSFENString()).flatMap((violation) => {
      if (violation.type === "deadPiece" && at(violation.square)) return ["deadPiece" as const];
      if (violation.type === "doublePawn" && violation.squares.some(at)) {
        return ["doublePawn" as const];
      }
      return [];
    });
  }

  private popFromHand(kind: Kind, color: Color): BoardPiece {
    const hand = this.hands[color];
    const index = hand.findIndex((piece) => piece.kind === kind);
    if (index === -1) throw new Error(`駒台に ${kind} が無い`);
    return hand.splice(index, 1)[0];
  }

  /** 局面の SFEN。最後の欄は `moveNumber` */
  toSFENString(moveNumber = 1): string {
    const rows: string[] = [];
    for (let y = 1; y <= 9; y++) {
      let row = "";
      let empty = 0;
      for (let x = 9; x >= 1; x--) {
        const piece = this.get(x, y);
        if (!piece) {
          empty += 1;
          continue;
        }
        if (empty > 0) row += String(empty);
        empty = 0;
        row += sfenOf(piece);
      }
      if (empty > 0) row += String(empty);
      rows.push(row);
    }
    const counts = new Map<string, number>();
    for (const piece of [...this.hands[0], ...this.hands[1]]) {
      const letter = sfenOf(piece);
      counts.set(letter, (counts.get(letter) ?? 0) + 1);
    }
    const hands =
      SFEN_HAND_ORDER.map((letter) => {
        const n = counts.get(letter) ?? 0;
        return n === 0 ? "" : `${n > 1 ? n : ""}${letter}`;
      }).join("") || "-";
    return `${rows.join("/")} ${this.turn === Color.Black ? "b" : "w"} ${hands} ${moveNumber}`;
  }
}
