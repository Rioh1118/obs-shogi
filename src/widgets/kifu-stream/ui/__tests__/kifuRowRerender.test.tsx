// @vitest-environment happy-dom
import { memo, type ComponentProps } from "react";
import { act, cleanup, render } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { adoptKeybindingsFile, forgetKeybindingsFile } from "@/entities/keybinding";
import { GameProvider, useGame, type GameContextType } from "@/entities/game";
import { parseKifuContentToJKF } from "@/entities/kifu/api/parse";
import { NotificationProvider } from "@/shared/lib/notification/provider";
import KifuStreamList from "@/widgets/kifu-stream/ui/KifuStreamList";

const counts = vi.hoisted(() => ({ rowRenders: [] as number[], rowBuilds: 0 }));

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
