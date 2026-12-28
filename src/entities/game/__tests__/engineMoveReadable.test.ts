import { describe, expect, test } from "vitest";
import { applyMoveWithBranch } from "@/entities/kifu/lib/applyMoveWithBranch";
import { KifuPlayer } from "@/entities/kifu/lib/kifuPlayer";
import { ShogiBoard } from "@/shared/lib/shogi/board";

import { fromUsiMove } from "@/entities/game/lib/usiMove";
import { toIMoveMoveFormat } from "@/entities/game/lib/moveConverter";

function playerFrom(sfen: string): KifuPlayer {
  const board = ShogiBoard.fromSfen(sfen);
  return new KifuPlayer({
    header: {},
    initial: {
      preset: "OTHER",
      data: {
        color: board.turn,
        board: board.board.map((file) => file.map((piece) => (piece ? { ...piece } : {}))),
        hands: [board.getHandsSummary(0), board.getHandsSummary(1)],
      },
    },
    moves: [{}],
  });
}

function readableAfter(startSfen: string, usiMoves: string[]): string[] {
  const shogi = ShogiBoard.fromSfen(startSfen);
  const player = playerFrom(startSfen);
  const readable: string[] = [];

  for (const usiMove of usiMoves) {
    const move = fromUsiMove(usiMove, shogi, shogi.turn);
    if (move === null) throw new Error(`綴りを戻せない: ${usiMove}`);

    applyMoveWithBranch(player, toIMoveMoveFormat(move));
    readable.push(player.getReadableKifu());

    if (move.from) {
      shogi.move(move.from.x, move.from.y, move.to.x, move.to.y, move.promote === true);
    } else {
      shogi.drop(move.to.x, move.to.y, move.piece, move.color);
    }
  }

  return readable;
}

const HIRATE = "lnsgkgsnl/1r5b1/ppppppppp/9/9/9/PPPPPPPPP/1B5R1/LNSGKGSNL b - 1";

describe("エンジンの手の読み下し", () => {
  test("ふつうの手に「不成」が付かない", () => {
    expect(readableAfter(HIRATE, ["7g7f", "3c3d", "2g2f"])).toEqual([
      "☗７六歩",
      "☖３四歩",
      "☗２六歩",
    ]);
  });

  test("成った手は「成」、同じ升へ戻る手は「同」", () => {
    const readable = readableAfter(HIRATE, ["7g7f", "3c3d", "8h2b+", "3a2b"]);

    expect(readable[2]).toBe("☗２二角成");
    expect(readable[3]).toBe("☖同　銀");
  });

  test("成れるのに成らなかった手にだけ「不成」が付く", () => {
    const readable = readableAfter(HIRATE, ["7g7f", "3c3d", "8h2b"]);

    expect(readable[2]).toBe("☗２二角不成");
  });

  test("打った駒は、升と駒種が出る", () => {
    const withPawnInHand = "4k4/9/9/9/9/9/9/9/4K4 b P 1";

    expect(readableAfter(withPawnInHand, ["P*5e"])).toEqual(["☗５五歩"]);
  });

  test("成駒が動いた手は成駒の名前で出る", () => {
    const withTokin = "4k4/9/9/9/4+P4/9/9/9/4K4 b - 1";

    expect(readableAfter(withTokin, ["5e5d"])).toEqual(["☗５四と"]);
  });
});
