import { describe, expect, test } from "vitest";
import type { GameSessionView } from "@/entities/game-session";
import { startNotice } from "@/widgets/game-start/lib/notices";

/** 仕様 `docs/spec/features/game-play.md` の「帯」、AC-P11・AC-P12 */

const QUIET = { running: false, hasEnginePlayer: true };
const ANALYZING = { running: true, hasEnginePlayer: true };

function over(engineClosed: boolean, closeFailure: string | null): GameSessionView {
  return { kind: "over", engineClosed, closeFailure } as GameSessionView;
}

describe("startNotice", () => {
  test("始めている途中か対局中は danger で押せなくする", () => {
    for (const view of [{ kind: "starting" }, { kind: "live" }] as GameSessionView[]) {
      expect(startNotice(view, QUIET)).toMatchObject({
        kind: "playing",
        tier: "danger",
        blocks: true,
      });
    }
  });

  test("終局した後でエンジンを止めている間は danger で押せなくする", () => {
    expect(startNotice(over(false, null), QUIET)).toMatchObject({ kind: "closing", blocks: true });
  });

  test("エンジンを止められなかったら warn で、押せる", () => {
    expect(startNotice(over(false, "busy"), QUIET)).toMatchObject({
      kind: "closeFailed",
      tier: "warning",
      blocks: false,
    });
  });

  test("止め終えた終局と、始められなかった対局には帯を出さない", () => {
    expect(startNotice(over(true, null), QUIET)).toBeNull();
    expect(startNotice({ kind: "failed", message: "x" }, QUIET)).toBeNull();
  });

  test("出来事の購読ができていなければ danger で押せなくする", () => {
    expect(startNotice({ kind: "idle", eventsUnavailable: "x" }, QUIET)).toMatchObject({
      kind: "eventsUnavailable",
      blocks: true,
    });
  });

  test("検討が動いていてエンジンの対局者があるときだけ、warn で知らせる。押せる", () => {
    const idle: GameSessionView = { kind: "idle", eventsUnavailable: null };
    expect(startNotice(idle, ANALYZING)).toMatchObject({ kind: "analysisRunning", blocks: false });
    expect(startNotice(idle, { running: true, hasEnginePlayer: false })).toBeNull();
    expect(startNotice(idle, QUIET)).toBeNull();
  });

  test("重なったら上の行を出す（対局中と検討なら対局中）", () => {
    expect(startNotice({ kind: "live" } as GameSessionView, ANALYZING)?.kind).toBe("playing");
  });
});
