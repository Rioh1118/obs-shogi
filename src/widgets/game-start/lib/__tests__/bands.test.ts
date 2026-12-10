import { describe, expect, test } from "vitest";
import type { GameSessionView } from "@/entities/game-session";
import { startBand } from "../bands";

/** 仕様 `docs/spec/features/game-play.md` の「帯」、AC-P11・AC-P12 */

const QUIET = { running: false, hasEngineSeat: true };
const ANALYZING = { running: true, hasEngineSeat: true };

function over(engineClosed: boolean, closeFailure: string | null): GameSessionView {
  return { kind: "over", engineClosed, closeFailure } as GameSessionView;
}

describe("startBand", () => {
  test("始めている途中か対局中は danger で押せなくする", () => {
    for (const view of [{ kind: "starting" }, { kind: "live" }] as GameSessionView[]) {
      expect(startBand(view, QUIET)).toMatchObject({
        kind: "playing",
        tier: "danger",
        blocks: true,
      });
    }
  });

  test("終局した後でエンジンを止めている間は danger で押せなくする", () => {
    expect(startBand(over(false, null), QUIET)).toMatchObject({ kind: "closing", blocks: true });
  });

  test("エンジンを止められなかったら warn で、押せる", () => {
    expect(startBand(over(false, "busy"), QUIET)).toMatchObject({
      kind: "closeFailed",
      tier: "warning",
      blocks: false,
    });
  });

  test("止め終えた終局と、始められなかった対局には帯を出さない", () => {
    expect(startBand(over(true, null), QUIET)).toBeNull();
    expect(startBand({ kind: "failed", message: "x" }, QUIET)).toBeNull();
  });

  test("出来事の購読ができていなければ danger で押せなくする", () => {
    expect(startBand({ kind: "idle", eventsUnavailable: "x" }, QUIET)).toMatchObject({
      kind: "eventsUnavailable",
      blocks: true,
    });
  });

  test("検討が動いていてエンジンの席があるときだけ、warn で知らせる。押せる", () => {
    const idle: GameSessionView = { kind: "idle", eventsUnavailable: null };
    expect(startBand(idle, ANALYZING)).toMatchObject({ kind: "analysisRunning", blocks: false });
    expect(startBand(idle, { running: true, hasEngineSeat: false })).toBeNull();
    expect(startBand(idle, QUIET)).toBeNull();
  });

  test("重なったら上の行を出す（対局中と検討なら対局中）", () => {
    expect(startBand({ kind: "live" } as GameSessionView, ANALYZING)?.kind).toBe("playing");
  });
});
