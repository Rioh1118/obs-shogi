import { Color, type Kind } from "@/shared/lib/shogi/values";
import { JKFPlayer } from "json-kifu-format";
import type {
  IHandFormat,
  IJSONKifuFormat,
  IMoveFormat,
  IPiece,
} from "json-kifu-format/dist/src/Formats";

export type Placement = { x: number; y: number; color: Color; kind: Kind };

/** 玉だけの最小盤面。任意配置のテストはこれに駒を足して組む。 */
export const KINGS: Placement[] = [
  { x: 5, y: 9, color: Color.Black, kind: "OU" },
  { x: 5, y: 1, color: Color.White, kind: "OU" },
];

const EMPTY_HAND: IHandFormat = { FU: 0, KY: 0, KE: 0, GI: 0, KI: 0, KA: 0, HI: 0 };

/** `IHandFormat` は全駒種が必須なので、書きたい駒だけ渡せるようにする。 */
export function hand(pieces: Partial<IHandFormat> = {}): IHandFormat {
  return { ...EMPTY_HAND, ...pieces };
}

/**
 * 任意配置の JKF を組む
 *
 * 平手から短い手順では作れない局面（同じ駒が3枚同じ地点に利く、持ち駒がある）を
 * 置くために使う。平手で足りるなら {@link newHiratePlayer} を使うこと。
 */
export function buildJkf(
  pieces: Placement[],
  hands: [IHandFormat, IHandFormat],
  moves: IMoveFormat[],
): IJSONKifuFormat {
  const board: IPiece[][] = Array.from({ length: 9 }, () =>
    Array.from({ length: 9 }, (): IPiece => ({})),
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

/** 平手初期局面の JKFPlayer を作る */
export function newHiratePlayer(): JKFPlayer {
  return new JKFPlayer({ header: {}, initial: { preset: "HIRATE" }, moves: [{}] });
}

/**
 * 4九の金と持ち駒の金がどちらも3九へ行ける局面
 *
 * 「3九金(49)」と「3九金打」を取り違えうる場面。合流判定と、
 * 表記が「打」で分かれることの両方をここで再現する。
 */
export function newGoldToTheSameSquarePlayer(): JKFPlayer {
  return new JKFPlayer(
    buildJkf(
      [...KINGS, { x: 4, y: 9, color: Color.Black, kind: "KI" }],
      [hand({ KI: 1 }), hand()],
      [{}],
    ),
  );
}

type PlayedMove = NonNullable<IMoveFormat["move"]> & { to: { x: number; y: number } };

type LinePosition = {
  /** 飛車のいる筋。先手は2筋と3筋（8段目）、後手は8筋と7筋（2段目）を行き来する */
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

/**
 * 平手の局面で、同じ局面の `k` 番目の候補になる合法手を返す
 *
 * `k = 0` は飛車の横の往復で、何手続けても尽きない。`k ≥ 1` は歩の突きで、筋の若い順に
 * `k` 番目。歩は先手が2回、後手が1回まで突き、駒がぶつからないので取る手が出ない。
 */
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
  line: IMoveFormat[],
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

/**
 * 形だけを組んだ平手の棋譜の木に、本物の合法手を入れる（`moves` を書き換えて返す）
 *
 * 目印の `comments` と `forks` の形はそのまま残す。同じ局面の手（本譜の手と、
 * そこにぶら下がる変化の先頭）は互いに違う手になる。`moves[0]` は開始局面なので手を入れない。
 * oxshogi の JKF の読み手は指し手の無い要素を手として数えない（json-kifu-format の `JKFPlayer` は数える）。
 * 読み手を替えても同じ木になるよう、木の形を見るテストもこれを通して組む。
 */
export function withRealMoves(moves: IMoveFormat[]): IMoveFormat[] {
  fillLine(moves.slice(1), 1, HIRATE_LINE_POSITION);
  return moves;
}
