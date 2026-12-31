// @vitest-environment happy-dom
import { act, cleanup, render } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";

import { useGame } from "@/entities/game";
import type { JKFData } from "@/entities/kifu/model/jkf";
import { NotificationProvider } from "@/shared/lib/notification/provider";
import type { Notification } from "@/shared/lib/notification/types";
import { useNotifications } from "@/shared/lib/notification/useNotifications";

const kifu: JKFData = { header: {}, moves: [{}] };
const tree = { activeKifuPath: "/ws/a.kif", jkfData: kifu, kifuFormat: "kif" };
const written = vi.fn();

vi.mock("@/entities/file-tree", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/entities/file-tree")>();
  return {
    ...actual,
    useFileTree: () => tree as never,
  } satisfies typeof import("@/entities/file-tree");
});
vi.mock(
  "@/entities/kifu/api/tauri",
  () => ({ writeKifuToFile: written }) satisfies typeof import("@/entities/kifu/api/tauri"),
);

const { GamePersistenceGate } = await import("@/app/providers/gates/GamePersistenceGate");

let game!: ReturnType<typeof useGame>;
let notifications: Notification[] = [];

function Capture() {
  game = useGame();
  notifications = useNotifications().notifications;
  return null;
}

async function openAndPlay() {
  render(
    <NotificationProvider>
      <GamePersistenceGate>
        <Capture />
      </GamePersistenceGate>
    </NotificationProvider>,
  );
  await act(async () => {});
  await act(() => game.selectSquare(7, 7));
  await act(() => game.selectSquare(7, 6));
}

afterEach(cleanup);

test("盤で指した手を保存できなかったら、手を戻して、理由を通知する", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  written.mockResolvedValue({ success: false, error: "ファイルに書き込めません" });

  await openAndPlay();

  expect(game.state.cursor?.tesuu).toBe(0);
  expect(notifications).toEqual([
    expect.objectContaining({
      tier: "danger",
      autoDismiss: false,
      title: "指し手を棋譜に追加できませんでした",
      body: "棋譜は、操作の前の状態に戻りました。（ファイルに書き込めません）",
    }),
  ]);
});

test("盤で指した手を保存できたら、通知しない", async () => {
  written.mockResolvedValue({ success: true });

  await openAndPlay();

  expect(game.state.cursor?.tesuu).toBe(1);
  expect(notifications).toEqual([]);
});
