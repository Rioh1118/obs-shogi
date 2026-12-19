/**
 * 盤（`ShogiBoard`）で指して戻した局面を、oxshogi の `doMove` と同じ局面で突き合わせる。
 *
 * 棋譜の再生器は盤で手を進め、盤の表示と合法手は盤から書いた SFEN を oxshogi に渡す。
 * 取った駒の駒台への足し方、行き所の無い駒の成り、戻し方が oxshogi と割れると、
 * 盤に見える局面と合法手の局面が別になる。
 */
import { describe, expect, test } from "vitest";
import { doMove, listLegalMoves, type Move, type PieceType } from "oxshogi";

import { presetSfen, ShogiBoard } from "@/shared/lib/shogi/board";
import type { Kind } from "@/shared/lib/shogi/values";

/** 種を与えると同じ列を返す乱数。失敗した対局を同じ手順で再現できるように */
function seededRandom(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state * 1103515245 + 12345) & 0x7fffffff;
    return state / 0x7fffffff;
  };
}

const KIND_OF: Record<PieceType, Kind> = {
  pawn: "FU",
  lance: "KY",
  knight: "KE",
  silver: "GI",
  gold: "KI",
  bishop: "KA",
  rook: "HI",
  king: "OU",
  promPawn: "TO",
  promLance: "NY",
  promKnight: "NK",
  promSilver: "NG",
  horse: "UM",
  dragon: "RY",
};

/** SFEN の手数の欄を落とす。盤は手数を持たない */
function positionPart(sfen: string): string {
  return sfen.split(" ").slice(0, 3).join(" ");
}

function play(board: ShogiBoard, move: Move): void {
  if (typeof move.from === "string") {
    board.drop(move.to.file, move.to.rank, KIND_OF[move.pieceType]);
  } else {
    board.move(move.from.file, move.from.rank, move.to.file, move.to.rank, move.promote);
  }
}

function unplay(board: ShogiBoard, move: Move): void {
  if (typeof move.from === "string") {
    board.undrop(move.to.file, move.to.rank);
  } else {
    const capture = move.capturedPieceType ? KIND_OF[move.capturedPieceType] : undefined;
    board.unmove(move.from.file, move.from.rank, move.to.file, move.to.rank, move.promote, capture);
  }
}

const GAMES = 12;
const PLIES = 100;

describe("盤で指した局面が oxshogi と一致する", () => {
  test.each(["HIRATE", "KY", "KA", "2", "5_L", "10"])("%s から乱数で指し進めた局面", (preset) => {
    for (let game = 0; game < GAMES; game++) {
      const random = seededRandom(game * 31 + preset.length);
      let sfen = presetSfen(preset);
      const board = ShogiBoard.fromSfen(sfen);

      for (let ply = 0; ply < PLIES; ply++) {
        const legal = listLegalMoves(sfen);
        if (legal.length === 0) break;
        const where = `${preset} の${game}局目 ${ply + 1}手目 ${sfen}`;

        const move = legal[Math.floor(random() * legal.length)];
        const before = board.toSFENString();
        play(board, move);
        const next = doMove(sfen, move);
        if (next === undefined) throw new Error(`oxshogi が自分の合法手を指せない: ${where}`);
        expect(board.toSFENString(), where).toBe(positionPart(next) + " 1");

        // 2割の手で、戻して元の局面に着くことも見てから指し直す
        if (random() < 0.2) {
          unplay(board, move);
          expect(board.toSFENString(), where).toBe(before);
          play(board, move);
        }
        sfen = next;
      }
    }
  });
});

describe("SFEN の往復", () => {
  test.each([
    "lnsgkgsnl/1r5b1/ppppppppp/9/9/9/PPPPPPPPP/1B5R1/LNSGKGSNL b - 1",
    "8l/1l+R2P3/p2pBG1pp/kps1p4/Nn1P2G2/P1P1P2PP/1PS6/1KSG3+r1/LN2+p3L w Sbgn3p 1",
    "4k4/9/9/9/9/9/9/9/4K4 b 2r2b4g4s4n4l18p 1",
  ])("%s", (sfen) => {
    expect(ShogiBoard.fromSfen(sfen).toSFENString()).toBe(sfen);
  });
});
