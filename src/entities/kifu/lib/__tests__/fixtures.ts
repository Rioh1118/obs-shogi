import type { JKFData, JKFHand, JKFMove, JKFPiece } from "@/entities/kifu/model/jkf";
import { Color, type Kind } from "@/shared/lib/shogi/values";
import { KifuPlayer } from "@/entities/kifu/lib/kifuPlayer";

export type Placement = { x: number; y: number; color: Color; kind: Kind };

export const KINGS: Placement[] = [
  { x: 5, y: 9, color: Color.Black, kind: "OU" },
  { x: 5, y: 1, color: Color.White, kind: "OU" },
];

const EMPTY_HAND: JKFHand = { FU: 0, KY: 0, KE: 0, GI: 0, KI: 0, KA: 0, HI: 0 };

export function hand(pieces: Partial<JKFHand> = {}): JKFHand {
  return { ...EMPTY_HAND, ...pieces };
}

export function buildJkf(
  pieces: Placement[],
  hands: [JKFHand, JKFHand],
  moves: JKFMove[],
): JKFData {
  const board: JKFPiece[][] = Array.from({ length: 9 }, () =>
    Array.from({ length: 9 }, (): JKFPiece => ({})),
  );
  for (const p of pieces) {
    board[p.x - 1][p.y - 1] = { color: p.color, kind: p.kind };
  }
  return {
    header: {},
    initial: { preset: "OTHER", data: { color: Color.Black, board, hands } },
    moves,
  };
}

export function newHiratePlayer(): KifuPlayer {
  return new KifuPlayer({ header: {}, initial: { preset: "HIRATE" }, moves: [{}] });
}

export function newGoldToTheSameSquarePlayer(): KifuPlayer {
  return new KifuPlayer(
    buildJkf(
      [...KINGS, { x: 4, y: 9, color: Color.Black, kind: "KI" }],
      [hand({ KI: 1 }), hand()],
      [{}],
    ),
  );
}

type PlayedMove = NonNullable<JKFMove["move"]> & { to: { x: number; y: number } };

type LinePosition = {
  blackRookFile: number;
  whiteRookFile: number;
  blackPawnRankByFile: number[];
  whitePawnRankByFile: number[];
};

const HIRATE_LINE_POSITION: LinePosition = {
  blackRookFile: 2,
  whiteRookFile: 8,
  blackPawnRankByFile: Array<number>(10).fill(7),
  whitePawnRankByFile: Array<number>(10).fill(3),
};

function candidateMove(pos: LinePosition, te: number, k: number): PlayedMove {
  const black = te % 2 === 1;
  const color = black ? Color.Black : Color.White;
  if (k === 0) {
    const rank = black ? 8 : 2;
    const from = black ? pos.blackRookFile : pos.whiteRookFile;
    const to = black ? (from === 2 ? 3 : 2) : from === 8 ? 7 : 8;
    return { color, piece: "HI", from: { x: from, y: rank }, to: { x: to, y: rank } };
  }
  const ranks = black ? pos.blackPawnRankByFile : pos.whitePawnRankByFile;
  const pushable = [1, 2, 3, 4, 5, 6, 7, 8, 9].filter((file) =>
    black ? ranks[file] > 5 : ranks[file] < 4,
  );
  const file = pushable[k - 1];
  if (file === undefined) throw new Error(`te=${te} に ${k} 番目の候補の歩が無い`);
  const step = black ? -1 : 1;
  return {
    color,
    piece: "FU",
    from: { x: file, y: ranks[file] },
    to: { x: file, y: ranks[file] + step },
  };
}

function played(pos: LinePosition, move: PlayedMove): LinePosition {
  const next = {
    ...pos,
    blackPawnRankByFile: [...pos.blackPawnRankByFile],
    whitePawnRankByFile: [...pos.whitePawnRankByFile],
  };
  const black = move.color === Color.Black;
  if (move.piece === "HI") {
    if (black) next.blackRookFile = move.to.x;
    else next.whiteRookFile = move.to.x;
  } else {
    (black ? next.blackPawnRankByFile : next.whitePawnRankByFile)[move.to.x] = move.to.y;
  }
  return next;
}

type Siblings = { next: number };

function fillLine(
  line: JKFMove[],
  firstTe: number,
  start: LinePosition,
  head?: { k: number; siblings: Siblings },
): void {
  let pos = start;
  line.forEach((element, j) => {
    if (!element) return;
    const te = firstTe + j;
    const siblings = j === 0 && head ? head.siblings : { next: 1 };
    const move = candidateMove(pos, te, j === 0 && head ? head.k : 0);
    element.move = move;
    for (const fork of element.forks ?? []) {
      if (fork) fillLine(fork, te, pos, { k: siblings.next++, siblings });
    }
    pos = played(pos, move);
  });
}

export function withRealMoves(moves: JKFMove[]): JKFMove[] {
  fillLine(moves.slice(1), 1, HIRATE_LINE_POSITION);
  return moves;
}
