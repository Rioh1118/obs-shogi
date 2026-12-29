// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { adoptKeybindingsFile, forgetKeybindingsFile } from "@/entities/keybinding";
import { GameProvider, useGame, type GameContextType } from "@/entities/game";
import { parseKifuContentToJKF } from "@/entities/kifu/api/parse";
import type { JKFData } from "@/entities/kifu/model/jkf";
import { NotificationProvider } from "@/shared/lib/notification/provider";
import { useNotifications } from "@/shared/lib/notification/useNotifications";
import { Err, Ok, type Result } from "@/shared/lib/result";
import KifuStreamList from "@/widgets/kifu-stream/ui/KifuStreamList";

vi.mock(
  "@/shared/ui/live-markdown-note/LiveMarkdownNote",
  () =>
    ({
      default: ({ initialMarkdown, onMarkdownChange }) => (
        <textarea
          data-testid="editor"
          defaultValue={initialMarkdown}
          onChange={(e) => onMarkdownChange?.(e.target.value)}
        />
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

async function mount(gate: () => Promise<Result<void, string> | void> = () => Promise.resolve()) {
  const game: { current: GameContextType | null } = { current: null };
  const saved: JKFData[] = [];
  const savedPaths: string[] = [];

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
        {game.current.view.trial ? null : <KifuStreamList />}
      </>
    );
  }

  const tree = (absPath: string) => (
    <NotificationProvider>
      <GameProvider
        persistence={{
          absPath,
          save: async (jkf) => {
            const result = await gate();
            if (result && !result.success) return result;
            saved.push(jkf);
            savedPaths.push(absPath);
            return Ok(undefined);
          },
        }}
      >
        <Page />
      </GameProvider>
    </NotificationProvider>
  );
  const view = render(tree("/w/a.kif"));

  const load = (path = "/w/a.kif", beforeRender?: () => Promise<void>) =>
    act(async () => {
      view.rerender(tree(path));
      const loading = game.current!.loadGame(parseKifuContentToJKF(KIFU_TEXT, "kif"), path);
      await beforeRender?.();
      expect((await loading).success).toBe(true);
    });
  await load();

  return {
    game,
    saved,
    savedPaths,
    reopen: (beforeRender?: () => Promise<void>) => load("/w/a.kif", beforeRender),
    openOther: (beforeRender?: () => Promise<void>) => load("/w/b.kif", beforeRender),
  };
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
    within(row)
      .getByTitle(/コメントを(開く|追加)/)
      .click();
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

describe("コメントの書きかけがあるまま、棋譜の一覧が画面から外れる", () => {
  test("検討盤に入ったら、書きかけを元の手に書く", async () => {
    const { game, saved } = await mount();
    await typeOnFirstMove(game, "書きかけ");

    await act(async () => game.current!.enterTrial());

    expect(saved).toHaveLength(1);
    expect(saved[0].moves[1].comments).toEqual(["書きかけ"]);
    expect(noticeText()).toBe("");
  });

  test("検討盤に入ったときの書き込みが失敗したら、通知を出す", async () => {
    const { game } = await mount(async () => Err("Permission denied (os error 13)"));
    await typeOnFirstMove(game, "書きかけ");

    await act(async () => game.current!.enterTrial());

    expect(noticeText()).toContain("書きかけのコメントを保存できませんでした");
  });

  test("書きかけが無ければ、検討盤に入っても書かない", async () => {
    const { game, saved } = await mount();
    await openNoteAt(1);

    await act(async () => game.current!.enterTrial());

    expect(saved).toEqual([]);
  });

  test("棋譜が閉じられたら、書かずに通知を出す", async () => {
    const { game, saved } = await mount();
    await typeOnFirstMove(game, "書きかけ");

    await act(async () => game.current!.resetGame());

    expect(saved).toEqual([]);
    expect(noticeText()).toContain("書きかけのコメントを保存できませんでした");
  });
});

/** 保存を完了させないで保持して、`finish` を呼び出すたびに、開始した順に1件ずつ完了させる。 */
function holdSaves() {
  const waiting: ((result: Result<void, string>) => void)[] = [];
  return {
    gate: () => new Promise<Result<void, string>>((resolve) => waiting.push(resolve)),
    finish: async (result: Result<void, string> = Ok(undefined)) => {
      waiting.shift()?.(result);
      for (let i = 0; i < 20; i += 1) await Promise.resolve();
    },
  };
}

const closeNote = () => screen.getByRole("button", { name: "閉じる" }).click();
const editorText = () => screen.getByTestId<HTMLTextAreaElement>("editor").value;
const refused = Err("Permission denied (os error 13)");

describe("保存が終わる前に、付箋から離れる", () => {
  beforeEach(() => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  const autoSave = () => act(async () => void (await vi.advanceTimersByTimeAsync(1000)));
  const edit = (text: string) =>
    act(async () => {
      fireEvent.change(screen.getByTestId("editor"), { target: { value: text } });
    });

  async function mountHeld() {
    const saves = holdSaves();
    const app = await mount(saves.gate);
    const written = () => app.saved.map((jkf) => jkf.moves[1].comments?.join("\n"));
    return { ...app, ...saves, written };
  }

  test.each([
    ["検討盤に入る", async (game: GameContextType) => game.enterTrial()],
    ["別の手の付箋を開く", async () => openNoteAt(2)],
  ])("%s: 実行中の保存が失敗したら、通知を出す", async (_, leave) => {
    const { game, finish, saved } = await mountHeld();
    await typeOnFirstMove(game, "書きかけ");
    await autoSave();
    await act(async () => leave(game.current!));

    await act(async () => finish(refused));
    await act(async () => finish(refused));

    expect(saved).toEqual([]);
    expect(noticeText()).toContain("書きかけのコメントを保存できませんでした");
  });

  test("末尾に改行を足して検討盤に入っても、実行中の保存が失敗したら、通知を出す", async () => {
    const { game, finish, saved } = await mountHeld();
    await typeOnFirstMove(game, "書きかけ");
    await autoSave();
    await edit("書きかけ\n");
    await act(async () => game.current!.enterTrial());

    await act(async () => finish(refused));

    expect(saved).toEqual([]);
    expect(noticeText()).toContain("書きかけのコメントを保存できませんでした");
  });

  test("閉じる操作の間に、実行中の保存が失敗したら、付箋を閉じないで失敗を表示する", async () => {
    const { game, finish } = await mountHeld();
    await typeOnFirstMove(game, "書きかけ");
    await autoSave();
    await act(async () => closeNote());

    await act(async () => finish(refused));
    await act(async () => finish(refused));

    expect(screen.getByRole("alert").textContent).toContain("Permission denied");
  });

  test("検討盤から戻って書き足したら、書き足した本文が最後に残る", async () => {
    const { game, finish, written } = await mountHeld();
    await typeOnFirstMove(game, "先");
    await autoSave();
    await edit("後");
    await act(async () => game.current!.enterTrial());
    await act(async () => game.current!.exitTrial());
    await openNoteAt(1);
    expect(editorText()).toBe("後");
    await edit("新しい");
    await autoSave();

    for (let i = 0; i < 3; i += 1) await act(async () => finish());

    expect(written()).toEqual(["先", "後", "新しい"]);
  });

  test("別の手の付箋から戻っても、前の本文で上書きしない", async () => {
    const { game, finish, written } = await mountHeld();
    await typeOnFirstMove(game, "先");
    await autoSave();
    await edit("後");
    await openNoteAt(2);
    await openNoteAt(1);

    await act(async () => finish());
    await act(async () => finish());
    await autoSave();
    await act(async () => finish());

    expect(written()).toEqual(["先", "後"]);
  });

  test("後の本文を保存している間は、前の保存が終わっても「保存済み」にしない", async () => {
    const { game, finish } = await mountHeld();
    await typeOnFirstMove(game, "先");
    await autoSave();
    await edit("後");
    await autoSave();

    await act(async () => finish());
    expect(screen.queryByText("保存済み")).toBeNull();
    expect(screen.getByText("保存中")).toBeTruthy();

    await act(async () => finish());
    expect(screen.getByText("保存済み")).toBeTruthy();
  });

  test("検討盤に入って別の棋譜を開いても、書きかけを元の棋譜のファイルに書く", async () => {
    const { game, finish, written, savedPaths, openOther } = await mountHeld();
    await typeOnFirstMove(game, "先");
    await autoSave();
    await edit("後");
    await act(async () => game.current!.enterTrial());

    await openOther(() => finish());
    await act(async () => finish());

    expect(written()).toEqual(["先", "後"]);
    expect(savedPaths).toEqual(["/w/a.kif", "/w/a.kif"]);
    expect(game.current!.state.jkf!.moves[1].comments).toBeUndefined();
    expect(noticeText()).toBe("");
  });

  test("同じ棋譜を読み込み直してから描画するまでの間に自動の保存が始まっても、書かない", async () => {
    const { game, saved, reopen } = await mount();
    await typeOnFirstMove(game, "書きかけ");

    await reopen(async () => void (await vi.advanceTimersByTimeAsync(1000)));

    expect(saved).toEqual([]);
    expect(game.current!.state.jkf!.moves[1].comments).toBeUndefined();
    expect(noticeText()).toContain("書きかけのコメントを保存できませんでした");
  });
});
