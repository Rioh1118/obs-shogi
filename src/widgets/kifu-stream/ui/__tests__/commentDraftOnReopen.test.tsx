// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { adoptKeybindingsFile, forgetKeybindingsFile } from "@/entities/keybinding";
import { GameProvider, useGame, type GameContextType } from "@/entities/game";
import { parseKifuContentToJKF } from "@/entities/kifu/api/parse";
import type { JKFData } from "@/entities/kifu/model/jkf";
import { NotificationProvider } from "@/shared/lib/notification/provider";
import { useNotifications } from "@/shared/lib/notification/useNotifications";
import { Ok } from "@/shared/lib/result";
import KifuStreamList from "@/widgets/kifu-stream/ui/KifuStreamList";

vi.mock(
  "@/shared/ui/live-markdown-note/LiveMarkdownNote",
  () =>
    ({
      default: ({ onMarkdownChange }: { onMarkdownChange?: (s: string) => void }) => (
        <textarea data-testid="editor" onChange={(e) => onMarkdownChange?.(e.target.value)} />
      ),
    }) satisfies typeof import("@/shared/ui/live-markdown-note/LiveMarkdownNote"),
);

beforeEach(() => {
  adoptKeybindingsFile({ stage: "missing" });
});
afterEach(() => {
  forgetKeybindingsFile();
  cleanup();
});

const KIFU_TEXT = ["手合割：平手", "   1 ７六歩(77)", "   2 ３四歩(33)", ""].join("\n");

async function mount(gate: () => Promise<void> = () => Promise.resolve()) {
  const game: { current: GameContextType | null } = { current: null };
  const saved: JKFData[] = [];

  function Page() {
    game.current = useGame();
    const { notifications } = useNotifications();
    return (
      <>
        <ul data-testid="notifications">
          {notifications.map((n) => (
            <li key={n.id}>{n.title}</li>
          ))}
        </ul>
        <KifuStreamList />
      </>
    );
  }

  const tree = (absPath: string) => (
    <NotificationProvider>
      <GameProvider
        persistence={{
          absPath,
          save: async (jkf) => {
            await gate();
            saved.push(jkf);
            return Ok(undefined);
          },
        }}
      >
        <Page />
      </GameProvider>
    </NotificationProvider>
  );
  const view = render(tree("/w/a.kif"));

  const load = (path = "/w/a.kif") =>
    act(async () => {
      view.rerender(tree(path));
      const loaded = await game.current!.loadGame(parseKifuContentToJKF(KIFU_TEXT, "kif"), path);
      expect(loaded.success).toBe(true);
    });
  await load();

  return { game, saved, reopen: () => load(), openOther: () => load("/w/b.kif") };
}

async function typeOnFirstMove(game: { current: GameContextType | null }, text: string) {
  await act(async () => game.current!.goToIndex(1));
  const row = document.getElementById("kifu-row-1")!;
  await act(async () => {
    within(row).getByTitle("コメントを追加").click();
  });
  await act(async () => {
    fireEvent.change(screen.getByTestId("editor"), { target: { value: text } });
  });
}

const noticeText = () => screen.getByTestId("notifications").textContent;

async function openNoteAt(te: number) {
  const row = document.getElementById(`kifu-row-${te}`)!;
  await act(async () => {
    within(row).getByTitle("コメントを追加").click();
  });
}

function dragNoteRight() {
  const area = screen.getByLabelText("ドラッグして移動");
  fireEvent.pointerDown(area, { button: 0, clientX: 100, clientY: 100 });
  fireEvent(window, new MouseEvent("pointermove", { clientX: 150, clientY: 100 }));
  fireEvent(window, new MouseEvent("pointerup"));
}

test("動かした付箋の位置は、別の手の付箋には残さない", async () => {
  await mount();
  await openNoteAt(1);
  const left = () => screen.getByRole("dialog").style.left;
  const initial = left();
  dragNoteRight();
  expect(left()).not.toBe(initial);

  await openNoteAt(2);

  expect(left()).toBe(initial);
});

describe("コメントの書きかけがあるまま同じ棋譜を開き直す", () => {
  test("書きかけは書かず、保存できなかったことを通知に出す", async () => {
    const { game, saved, reopen } = await mount();
    await typeOnFirstMove(game, "書きかけ");

    await reopen();

    expect(saved).toEqual([]);
    expect(noticeText()).toContain("書きかけのコメントを保存できませんでした");
  });

  test("別の棋譜へ差し替えたときも、書かずに通知を出す", async () => {
    const { game, saved, openOther } = await mount();
    await typeOnFirstMove(game, "書きかけ");

    await openOther();

    expect(saved).toEqual([]);
    expect(noticeText()).toContain("書きかけのコメントを保存できませんでした");
  });

  test("書き込み中に開き直し、その書き込みが同じ本文を書けたなら、通知を出さない", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    let release = () => {};
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    try {
      const { game, saved, reopen } = await mount(() => held);
      await typeOnFirstMove(game, "書きかけ");
      await act(async () => {
        await vi.advanceTimersByTimeAsync(1000);
      });

      await reopen();
      await act(async () => {
        release();
        await held;
      });

      expect(saved).toHaveLength(1);
      expect(saved[0].moves[1].comments).toEqual(["書きかけ"]);
      expect(noticeText()).not.toContain("書きかけのコメントを保存できませんでした");
    } finally {
      vi.useRealTimers();
    }
  });
});
