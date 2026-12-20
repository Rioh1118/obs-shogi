// @vitest-environment happy-dom
import { afterEach, expect, test, vi } from "vitest";
import { act, cleanup, render } from "@testing-library/react";

import { GameProvider, useGame, type GameContextType } from "@/entities/game";
import { parseKifuContentToJKF } from "@/entities/kifu/api/parse";
import { NotificationProvider } from "@/shared/lib/notification/provider";
import { Ok } from "@/shared/lib/result";
import KifuStreamList from "@/widgets/kifu-stream/ui/KifuStreamList";

/**
 * 一覧の高さが変わったとき（ウィンドウの大きさ、ドックの仕切り）、いまの手の行が一覧の外にあれば見せ直す。
 * 手を動かしていないので、手の追従（カーソルの変化で流す）は走らない。
 */

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const KIFU = parseKifuContentToJKF(
  ["手合割：平手", "   1 ７六歩(77)", "   2 ３四歩(33)", "   3 ２六歩(27)", ""].join("\n"),
  "kif",
);

/** happy-dom の `ResizeObserver` は呼ばれないので、呼び出しを手で起こせる形に差し替える */
function captureResize() {
  const observed: ResizeObserverCallback[] = [];
  vi.stubGlobal(
    "ResizeObserver",
    class {
      private readonly callback: ResizeObserverCallback;
      constructor(callback: ResizeObserverCallback) {
        this.callback = callback;
      }
      observe() {
        observed.push(this.callback);
      }
      disconnect() {}
    },
  );
  return () => act(() => observed.forEach((callback) => callback([], {} as ResizeObserver)));
}

/** 3手目にいる一覧を出す。一覧の高さと、いまの手の行が一覧の外にあるかを、手で決められるようにする */
async function mountAtLastMove() {
  const resize = captureResize();
  const game: { current: GameContextType | null } = { current: null };
  function Page() {
    game.current = useGame();
    return <KifuStreamList />;
  }
  const view = render(
    <NotificationProvider>
      <GameProvider persistence={{ absPath: "/w/a.kif", save: async () => Ok(undefined) }}>
        <Page />
      </GameProvider>
    </NotificationProvider>,
  );
  await act(async () => {
    expect((await game.current!.loadGame(KIFU, "/w/a.kif")).success).toBe(true);
  });
  await act(async () => game.current!.goToIndex(3));

  const list = view.getByRole("grid", { name: "棋譜" });
  const row = document.getElementById("kifu-row-3")!;
  let height = 300;
  Object.defineProperty(list, "clientHeight", { configurable: true, get: () => height });
  vi.spyOn(list, "getBoundingClientRect").mockImplementation(() => new DOMRect(0, 0, 200, height));
  let rowTop = 100;
  vi.spyOn(row, "getBoundingClientRect").mockImplementation(() => new DOMRect(0, rowTop, 200, 26));
  const scrollTo = vi.fn();
  list.scrollTo = scrollTo;

  return {
    scrollTo,
    shrinkTo: (h: number) => {
      height = h;
      resize();
    },
    placeRowAt: (top: number) => {
      rowTop = top;
    },
  };
}

test("縮んだ一覧の下へいまの手の行が外れたら、見せ直す", async () => {
  const { scrollTo, shrinkTo, placeRowAt } = await mountAtLastMove();
  shrinkTo(300);
  scrollTo.mockClear();

  placeRowAt(250);
  shrinkTo(200);

  expect(scrollTo).toHaveBeenCalledTimes(1);
});

test("縮んでも、いまの手の行が一覧の中に見えていれば流さない", async () => {
  const { scrollTo, shrinkTo, placeRowAt } = await mountAtLastMove();
  shrinkTo(300);
  scrollTo.mockClear();

  placeRowAt(100);
  shrinkTo(200);

  expect(scrollTo).not.toHaveBeenCalled();
});

test("高さが変わらない通知では流さない。中身が増えただけで、行の外れは手の追従が受け持つ", async () => {
  const { scrollTo, shrinkTo, placeRowAt } = await mountAtLastMove();
  shrinkTo(300);
  scrollTo.mockClear();

  placeRowAt(400);
  shrinkTo(300);

  expect(scrollTo).not.toHaveBeenCalled();
});
