// @vitest-environment happy-dom
import { afterEach, describe, expect, test, vi } from "vitest";
import { cleanup, renderHook } from "@testing-library/react";

const HIRATE = "lnsgkgsnl/1r5b1/ppppppppp/9/9/9/PPPPPPPPP/1B5R1/LNSGKGSNL b - 1";
const NIFU = "lnsgkgsnl/1r5b1/ppppppppp/9/2P6/9/P1PPPPPPP/1B5R1/LNSGKGSNL b - 1";

const position = vi.hoisted(() => ({ currentSfen: null as string | null, changedInTrial: false }));

vi.mock("@/entities/game", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/entities/game")>();
  const useGamePosition = () => ({ hasKifu: true, currentTurn: 0, ...position });
  const mocked = {
    ...actual,
    useGamePosition: useGamePosition as unknown as typeof actual.useGamePosition,
  };
  return mocked satisfies typeof import("@/entities/game");
});

const { useEngineSfen } = await import("@/features/trial-board/model/useEngineSfen");

afterEach(cleanup);

describe("エンジンに読ませる局面（trial-board.md の AC-T15）", () => {
  test("検討盤で変えた局面が反則なら渡さず、理由を返す", () => {
    Object.assign(position, { currentSfen: NIFU, changedInTrial: true });
    const { result } = renderHook(() => useEngineSfen());
    expect(result.current.sfen).toBeNull();
    expect(result.current.refusal).toMatch(/二歩/);
  });

  test("検討盤で変えた局面が反則でなければ、そのまま渡す", () => {
    Object.assign(position, { currentSfen: HIRATE, changedInTrial: true });
    const { result } = renderHook(() => useEngineSfen());
    expect(result.current).toEqual({ sfen: HIRATE, refusal: null });
  });

  test("棋譜盤の局面と、元の局面のままの検討盤の局面は検査しない（いまの検討を変えない）", () => {
    Object.assign(position, { currentSfen: NIFU, changedInTrial: false });
    const { result } = renderHook(() => useEngineSfen());
    expect(result.current).toEqual({ sfen: NIFU, refusal: null });
  });
});
