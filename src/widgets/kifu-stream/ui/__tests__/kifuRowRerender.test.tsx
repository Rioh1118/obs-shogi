// @vitest-environment happy-dom
import { memo, type ComponentProps } from "react";
import { act, cleanup, render } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { adoptKeybindingsFile, forgetKeybindingsFile } from "@/entities/keybinding";
import { GameProvider, useGame, type GameContextType } from "@/entities/game";
import { parseKifuContentToJKF } from "@/entities/kifu/api/parse";
import { NotificationProvider } from "@/shared/lib/notification/provider";
import KifuStreamList from "@/widgets/kifu-stream/ui/KifuStreamList";

/**
 * 1手進めても、棋譜の一覧は行を組み直さず、描き直すのはいまの手かどうか（`isActive`）が変わる2行だけ。
 *
 * 行の値に `isActive` を混ぜたり、行へ渡す関数がカーソルで作り直されたりすると、1手ごとに全行を
 * 組み直して全行を描き直す。300手の棋譜で1手 12ms かかっていた（診断 2026-12-16 の所見1）。
 */

const counts = vi.hoisted(() => ({ rowRenders: [] as number[], rowBuilds: 0 }));

// 本物の行と同じく、既定の比較の `memo` で包む。描いた行の手数だけを数える
type RowProps = ComponentProps<typeof import("@/widgets/kifu-stream/ui/KifuMoveCard").default>;

vi.mock(
  "@/widgets/kifu-stream/ui/KifuMoveCard",
  () =>
    ({
      default: memo(function CountingRow({ row }: RowProps) {
        counts.rowRenders.push(row.te);
        return <div id={`kifu-row-${row.te}`} />;
      }),
    }) satisfies typeof import("@/widgets/kifu-stream/ui/KifuMoveCard"),
);

vi.mock("@/entities/game/lib/streamRows", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/entities/game/lib/streamRows")>();
  return {
    ...actual,
    buildStreamRows: (...args: Parameters<typeof actual.buildStreamRows>) => {
      counts.rowBuilds += 1;
      return actual.buildStreamRows(...args);
    },
  } satisfies typeof import("@/entities/game/lib/streamRows");
});

beforeEach(() => {
  adoptKeybindingsFile({ stage: "missing" });
});
afterEach(() => {
  forgetKeybindingsFile();
  cleanup();
});

const KIFU_TEXT = [
  "手合割：平手",
  "   1 ７六歩(77)",
  "   2 ３四歩(33)",
  "   3 ２六歩(27)",
  "   4 ８四歩(83)",
  "   5 ２五歩(26)",
  "",
].join("\n");

async function mount() {
  const game: { current: GameContextType | null } = { current: null };
  function Page() {
    game.current = useGame();
    return <KifuStreamList />;
  }
  render(
    <NotificationProvider>
      <GameProvider>
        <Page />
      </GameProvider>
    </NotificationProvider>,
  );
  await act(async () => {
    const loaded = await game.current!.loadGame(
      parseKifuContentToJKF(KIFU_TEXT, "kif"),
      "/w/a.kif",
    );
    expect(loaded.success).toBe(true);
  });
  counts.rowRenders.length = 0;
  counts.rowBuilds = 0;
  return game;
}

test("1手進めると、描き直すのは前の手と次の手の2行だけで、行は組み直さない", async () => {
  const game = await mount();

  act(() => game.current!.nextMove());

  expect(game.current!.state.cursor?.tesuu).toBe(1);
  expect(counts.rowRenders.sort()).toEqual([0, 1]);
  expect(counts.rowBuilds).toBe(0);
});

test("手数を跳んでも、描き直すのは `isActive` の変わる2行だけ", async () => {
  const game = await mount();

  act(() => game.current!.goToIndex(4));

  expect(counts.rowRenders.sort()).toEqual([0, 4]);
  expect(counts.rowBuilds).toBe(0);
});
