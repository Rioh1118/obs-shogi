import { describe, expect, test } from "vitest";
import type { ClocksView, GameId, GameSessionView, Side } from "@/entities/game-session";
import { resignableSide } from "@/widgets/play-view/lib/resign";

const CLOCKS: ClocksView = {
  black: { mainMs: 60_000, byoyomiMs: 0 },
  white: { mainMs: 60_000, byoyomiMs: 0 },
  running: null,
};

function live(
  humanSides: Side[],
  toMove: Side,
  over: Partial<{ clocks: ClocksView | null; awaitingRuling: boolean }> = {},
): GameSessionView {
  return {
    kind: "live",
    gameId: "g" as GameId,
    blackName: "あなた",
    whiteName: "YaneuraOu",
    usiMoves: [],
    decidedMoves: [],
    rulingFailure: null,
    humanSides,
    toMove,
    clocks: CLOCKS,
    awaitingRuling: false,
    ...over,
  };
}

/** `docs/spec/features/game-play.md` の「対局者と操作」の表 */
describe("resignableSide", () => {
  test("人対エンジンは人の手番だけ", () => {
    expect(resignableSide(live(["black"], "black"))).toBe("black");
    expect(resignableSide(live(["black"], "white"))).toBeNull();
  });

  test("人対人は手番の側", () => {
    expect(resignableSide(live(["black", "white"], "white"))).toBe("white");
  });

  /** AC-P38 */
  test("エンジン同士は押せない", () => {
    expect(resignableSide(live([], "black"))).toBeNull();
  });

  test("時計が届く前と、裁定を待つ間は押せない（手番が決まっていない）", () => {
    expect(resignableSide(live(["black"], "black", { clocks: null }))).toBeNull();
    expect(resignableSide(live(["black"], "black", { awaitingRuling: true }))).toBeNull();
  });

  test("始めている間は押せない", () => {
    expect(resignableSide({ kind: "starting" })).toBeNull();
  });
});
