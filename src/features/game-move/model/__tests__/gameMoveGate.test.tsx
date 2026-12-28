// @vitest-environment happy-dom
import { Color } from "@/shared/lib/shogi/values";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { cleanup, renderHook } from "@testing-library/react";
import type { BoardLine, StandardMoveFormat } from "@/entities/game";
import type { GameSessionView } from "@/entities/game-session";
import { Err, Ok } from "@/shared/lib/result";

const session = vi.hoisted(() => ({
  view: { kind: "idle", eventsUnavailable: null } as GameSessionView,
  submitMove: vi.fn(async () => Ok(undefined)),
  start: vi.fn(async () => null),
  resign: vi.fn(async () => Ok(undefined)),
  abort: vi.fn(async () => Ok(undefined)),
  closeSession: vi.fn(async () => Ok(undefined)),
  startRefusal: vi.fn(async () => null),
}));

vi.mock(
  "@/entities/game-session",
  async (importActual) =>
    ({
      ...(await importActual<typeof import("@/entities/game-session")>()),
      useGameSession: () => session,
    }) satisfies typeof import("@/entities/game-session"),
);

const { useGameMoveGate } = await import("@/features/game-move/model/useGameMoveGate");

const KIFU = "/w/game.kif";

const BLACK_MOVE: StandardMoveFormat = {
  from: { x: 7, y: 7 },
  to: { x: 7, y: 6 },
  piece: "FU",
  color: Color.Black,
};

const WHITE_MOVE: StandardMoveFormat = {
  from: { x: 3, y: 3 },
  to: { x: 3, y: 4 },
  piece: "FU",
  color: Color.White,
};

function liveView(over: Partial<Extract<GameSessionView, { kind: "live" }>> = {}): GameSessionView {
  return {
    kind: "live",
    gameId: "g1" as never,
    blackName: "あなた",
    whiteName: "エンジン",
    humanSides: ["black"],
    toMove: "black",
    clocks: null,
    usiMoves: [],
    decidedMoves: [],
    awaitingRuling: false,
    rulingFailure: null,
    ...over,
  };
}

function accept(
  move: StandardMoveFormat,
  line: Partial<BoardLine> = {},
  recordPath: string | null = KIFU,
): Promise<boolean> {
  const { result } = renderHook(() => useGameMoveGate(recordPath));
  const view = session.view;
  const played = view.kind === "live" || view.kind === "over" ? view.usiMoves : [];
  return result.current.accept(move, { kifuPath: KIFU, usiMoves: [...played], ...line });
}

beforeEach(() => {
  vi.clearAllMocks();
  session.submitMove.mockResolvedValue(Ok(undefined));
  session.view = { kind: "idle", eventsUnavailable: null };
});

afterEach(() => {
  cleanup();
});

describe("対局中の着手", () => {
  test("書き手が記録先を持っていなければ素通し。**普段の編集を止めない**", async () => {
    session.view = liveView();

    await expect(accept(BLACK_MOVE, {}, null)).resolves.toBe(true);
    expect(session.submitMove).not.toHaveBeenCalled();
  });

  test("自分の手番なら Rust へ出し、盤には積ませない", async () => {
    session.view = liveView();

    await expect(accept(BLACK_MOVE)).resolves.toBe(false);
    expect(session.submitMove).toHaveBeenCalledWith("black", "7g7f");
  });

  test("自分の側でも、相手の手番では積まない", async () => {
    session.view = liveView({ toMove: "white", humanSides: ["black", "white"] });

    await expect(accept(BLACK_MOVE)).resolves.toBe(false);
    expect(session.submitMove).not.toHaveBeenCalled();
  });

  test("エンジンが指す側は、人が代わりに指せない", async () => {
    session.view = liveView({ toMove: "white", humanSides: ["black"] });

    await expect(accept(WHITE_MOVE)).resolves.toBe(false);
    expect(session.submitMove).not.toHaveBeenCalled();
  });

  test("Rust が断っても積まない", async () => {
    session.view = liveView();
    session.submitMove.mockResolvedValue(Err("game is already over") as never);

    await expect(accept(BLACK_MOVE)).resolves.toBe(false);
  });

  test("別の棋譜を触っているだけなら素通し", async () => {
    session.view = liveView();

    await expect(accept(BLACK_MOVE, { kifuPath: "/w/other.kif" })).resolves.toBe(true);
    expect(session.submitMove).not.toHaveBeenCalled();
  });

  test("始まりきる前の盤は、同じ棋譜なら止める", async () => {
    session.view = { kind: "starting" };

    await expect(accept(BLACK_MOVE)).resolves.toBe(false);
    expect(session.submitMove).not.toHaveBeenCalled();
  });

  test("始まりきる前でも、別の棋譜なら素通し", async () => {
    session.view = { kind: "starting" };

    await expect(accept(BLACK_MOVE, { kifuPath: "/w/other.kif" })).resolves.toBe(true);
  });

  test("遡った先で指した手は出さない", async () => {
    session.view = liveView({ usiMoves: ["7g7f", "3c3d", "2g2f", "8c8d"], toMove: "black" });

    await expect(accept(BLACK_MOVE, { usiMoves: ["7g7f", "3c3d"] })).resolves.toBe(false);
    expect(session.submitMove).not.toHaveBeenCalled();
  });

  test("手数が同じでも、別の線なら出さない", async () => {
    session.view = liveView({ usiMoves: ["7g7f", "3c3d"], toMove: "black" });

    await expect(accept(BLACK_MOVE, { usiMoves: ["2g2f", "3c3d"] })).resolves.toBe(false);
    expect(session.submitMove).not.toHaveBeenCalled();
  });

  test("線を綴れないなら出さない", async () => {
    session.view = liveView();

    await expect(accept(BLACK_MOVE, { usiMoves: null })).resolves.toBe(false);
    expect(session.submitMove).not.toHaveBeenCalled();
  });

  test("綴れない手は出さない", async () => {
    session.view = liveView();

    await expect(accept({ to: { x: 5, y: 5 }, piece: "OU", color: Color.Black })).resolves.toBe(
      false,
    );
    expect(session.submitMove).not.toHaveBeenCalled();
  });
});

describe("終局した対局の盤", () => {
  function overView(
    over: Partial<Extract<GameSessionView, { kind: "over" }>> = {},
  ): GameSessionView {
    return {
      kind: "over",
      gameId: "g1" as never,
      blackName: "あなた",
      whiteName: "エンジン",
      result: { reason: "timeout", winner: "white" } as never,
      ruledEnding: null,
      clocks: {
        black: { mainMs: 0, byoyomiMs: 0 },
        white: { mainMs: 0, byoyomiMs: 0 },
        running: null,
      },
      usiMoves: ["7g7f", "3c3d"],
      decidedMoves: [],
      rulingFailure: null,
      engineClosed: true,
      closeFailure: null,
      ...over,
    };
  }

  test("書き手が記録先を持っている間は積ませず、Rust へも出さない", async () => {
    session.view = overView();

    await expect(accept(BLACK_MOVE)).resolves.toBe(false);
    expect(session.submitMove).not.toHaveBeenCalled();
  });

  test("書き手が記録先を盤へ返したら、対局の線の先端にも足せる", async () => {
    session.view = overView();

    await expect(accept(BLACK_MOVE, {}, null)).resolves.toBe(true);
    expect(session.submitMove).not.toHaveBeenCalled();
  });

  test("書き手が記録先を盤へ返したら、遡った先の分岐も並べられる", async () => {
    session.view = overView();

    await expect(accept(BLACK_MOVE, { usiMoves: ["7g7f"] }, null)).resolves.toBe(true);
  });

  test("別の棋譜なら素通し", async () => {
    session.view = overView();

    await expect(accept(BLACK_MOVE, { kifuPath: "/w/other.kif" })).resolves.toBe(true);
  });
});
