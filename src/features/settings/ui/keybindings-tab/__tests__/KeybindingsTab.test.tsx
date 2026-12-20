// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import type { ReactNode } from "react";
import type {
  KeybindingsFileEdit,
  KeybindingsFileRead,
  KeybindingsSaveOutcome,
} from "@/entities/keybinding/api/keybindingsFile";
import { NotificationActionsContext } from "@/shared/lib/notification/context";
import type { NotifyRequest } from "@/shared/lib/notification/types";
import Modal from "@/shared/ui/Modal";

/**
 * 設定の「キーの割り当て」タブ（仕様の「設定の画面」、AC-K36〜AC-K51・AC-K57〜AC-K65）。
 * ファイルの読み書きだけを差し替え、割り当ての置き場と書き換えの計画は本物を通す
 */

const disk = vi.hoisted(() => ({
  read: { stage: "missing" } as KeybindingsFileRead,
  /** 書くと投げる（権限が無い） */
  failSave: false,
  saves: 0,
}));
const openKeybindingsLocation = vi.hoisted(() =>
  vi.fn(async () => ({ success: true as const, data: undefined })),
);

vi.mock("@/entities/keybinding/api/keybindingsFile", () => {
  const mocked = {
    loadKeybindingsFile: async () => disk.read,
    saveKeybindingsFile: async (edit: KeybindingsFileEdit): Promise<KeybindingsSaveOutcome> => {
      disk.saves += 1;
      if (disk.failSave) throw new Error("Permission denied");
      const now = disk.read;
      if (now.stage !== "missing" && !(now.stage === "read" && now.version <= 1)) {
        return { outcome: "blocked", file: now };
      }
      const entries = now.stage === "read" ? now.entries : [];
      const kept = entries.filter((_, i) => !edit.remove.includes(i));
      disk.read = { stage: "read", version: 1, entries: [...kept, ...edit.append] };
      return { outcome: "saved", file: disk.read };
    },
    keybindingsFilePath: async () => "/config/keybindings.json",
    openKeybindingsLocation,
  };
  return mocked satisfies typeof import("@/entities/keybinding/api/keybindingsFile");
});

vi.mock(
  "@/entities/keybinding/model/retiredCommands",
  () =>
    ({
      isRetiredCommand: (id: string) => id === "oldScreen.open",
    }) satisfies typeof import("@/entities/keybinding/model/retiredCommands"),
);

const { adoptKeybindingsFile, forgetKeybindingsFile } = await import("@/entities/keybinding");
const { default: KeybindingsTab } =
  await import("@/features/settings/ui/keybindings-tab/KeybindingsTab");

const notified: NotifyRequest[] = [];
const closeSettings = vi.fn();

function InSettingsModal({ children }: { children: ReactNode }) {
  return (
    <NotificationActionsContext.Provider
      value={{ notify: (r) => notified.push(r), dismiss: () => {}, dismissByKey: () => {} }}
    >
      {/* 設定のモーダルと同じく、モーダルの中に置く。記録のダイアログの Esc がこちらを閉じないかを見る */}
      <Modal onClose={closeSettings} label="設定">
        {children}
      </Modal>
    </NotificationActionsContext.Provider>
  );
}

/** ファイルを置き、タブを開く */
function open(read: KeybindingsFileRead = { stage: "missing" }) {
  disk.read = read;
  adoptKeybindingsFile(read);
  return render(<KeybindingsTab />, { wrapper: InSettingsModal });
}

const fileWith = (entries: unknown[]): KeybindingsFileRead => ({
  stage: "read",
  version: 1,
  entries,
});
const entriesOnDisk = () => (disk.read.stage === "read" ? disk.read.entries : null);

/** 一覧の行。名前で引く */
function row(name: string): HTMLElement {
  const nameCell = screen
    .getAllByText(name, { selector: ".kbTab__name, .kbTab__name *" })
    .find((el) => el.closest(".kbTab__row"));
  if (!nameCell) throw new Error(`行が無い: ${name}`);
  return nameCell.closest(".kbTab__row") as HTMLElement;
}

const rowNames = () =>
  [...document.querySelectorAll(".kbTab__row .kbTab__name")].map((el) =>
    el.firstChild?.textContent?.trim(),
  );
const groupNames = () =>
  [...document.querySelectorAll(".kbTab__group")].map((el) => el.firstChild?.textContent);

/** 押して離す */
function tap(target: Element, init: { key: string; code: string } & Partial<KeyboardEventInit>) {
  act(() => {
    target.dispatchEvent(
      new KeyboardEvent("keydown", { ...init, bubbles: true, cancelable: true }),
    );
    target.dispatchEvent(new KeyboardEvent("keyup", { ...init, bubbles: true, cancelable: true }));
  });
}

const recordField = () => screen.getByRole("textbox", { name: "押したキー" });
const dialog = () => screen.getByRole("dialog", { name: /^キーを(変更|追加)$/ });

async function settle() {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

beforeEach(() => {
  vi.spyOn(navigator, "userAgent", "get").mockReturnValue("Mozilla/5.0 (Macintosh)");
  disk.failSave = false;
  disk.saves = 0;
  notified.length = 0;
});

afterEach(() => {
  cleanup();
  forgetKeybindingsFile();
  vi.restoreAllMocks();
  closeSettings.mockClear();
  openKeybindingsLocation.mockClear();
});

describe("一覧（AC-K36）", () => {
  test("受ける場所ごとに全部の操作が並び、キーか「割り当てなし」が出る。最後に固定のキー", () => {
    open();
    expect(groupNames()).toEqual([
      "アプリ全体",
      "作業画面",
      "コメントの付箋",
      "棋譜検索",
      "局面検索",
      "課題局面の一覧",
      "局面の保存",
      "棋譜の情報",
      "固定のキー",
    ]);
    expect(
      within(row("次の手")).getByRole("button", { name: "「次の手」の → を変更" }),
    ).toBeTruthy();
    expect(within(row("ウィンドウを最大化")).getByText("割り当てなし")).toBeTruthy();
    // macOS のメニューが持つキーは押せない形で出す
    const minimize = row("ウィンドウを最小化");
    expect(within(minimize).getByRole("img", { name: "固定のキー" })).toBeTruthy();
    expect(within(minimize).queryByRole("button", { name: /を変更$/ })).toBeNull();
    expect(row("ドックのタブ列: タブを移す（端で回る）")).toBeTruthy();
  });

  test("読み終える前は「読み込み中」と出し、検索と押すものを押せない（AC-K61）", () => {
    forgetKeybindingsFile();
    render(<KeybindingsTab />, { wrapper: InSettingsModal });
    expect(screen.getByText("キーの割り当てを読み込み中…")).toBeTruthy();
    expect((screen.getByRole("searchbox") as HTMLInputElement).disabled).toBe(true);
    expect((screen.getByRole("button", { name: "キーで検索" }) as HTMLButtonElement).disabled).toBe(
      true,
    );
    expect(
      (screen.getByRole("button", { name: "ファイルの場所を開く" }) as HTMLButtonElement).disabled,
    ).toBe(true);

    act(() => {
      adoptKeybindingsFile({ stage: "missing" });
    });
    expect(screen.queryByText("キーの割り当てを読み込み中…")).toBeNull();
  });
});

describe("検索（AC-K37〜AC-K39）", () => {
  test("文字で絞る。名前と受ける場所の名前と固定のキーに当てる。当たらなければ文を出す", () => {
    open();
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "検索" } });
    // 課題局面の一覧は「その局面で局面検索を開く」が名前に「検索」を含む
    expect(groupNames()).toEqual([
      "作業画面",
      "棋譜検索",
      "局面検索",
      "課題局面の一覧",
      "固定のキー",
    ]);
    expect(rowNames()).toContain("棋譜検索を開く");
    expect(rowNames()).toContain("次の行へ");
    expect(rowNames()).toContain("棋譜検索: 8行先・前、開く");
    expect(rowNames()).not.toContain("次の手");

    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "あいうえお" } });
    expect(
      screen.getByText("当たる操作がありません。検索する語かキーを変えてください。"),
    ).toBeTruthy();
  });

  test("「キーで検索」で → を押すと、→ を持つ行と固定のキーの行が残る。Esc で終わり、絞り込みは残る", () => {
    open();
    fireEvent.click(screen.getByRole("button", { name: "キーで検索" }));
    const field = screen.getByRole("textbox", { name: "押したキーで検索" });
    expect(document.activeElement).toBe(field);

    tap(field, { key: "ArrowRight", code: "ArrowRight" });
    expect(rowNames()).toEqual([
      "次の手",
      "ドックのタブ列: タブを移す（端で回る）",
      "サイドバーの境界: サイドバーの幅を変える",
      "棋譜を作成のタブ: タブを移す（端で回る）",
      "課題局面の一覧の状態のタブ: タブを移す（端で回る）",
      "対局を始めるの開始局面: 隣を選ぶ（端で回る）",
      "局面の保存の研究状態: 隣を選ぶ（端で回る）",
    ]);

    act(() => {
      field.dispatchEvent(
        new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }),
      );
    });
    expect(closeSettings).not.toHaveBeenCalled();
    expect((screen.getByRole("searchbox") as HTMLInputElement).value).toBe("→");
    expect(rowNames()).toEqual([
      "次の手",
      "ドックのタブ列: タブを移す（端で回る）",
      "サイドバーの境界: サイドバーの幅を変える",
      "棋譜を作成のタブ: タブを移す（端で回る）",
      "課題局面の一覧の状態のタブ: タブを移す（端で回る）",
      "対局を始めるの開始局面: 隣を選ぶ（端で回る）",
      "局面の保存の研究状態: 隣を選ぶ（端で回る）",
    ]);
  });

  test("キーで探して、どの操作にも割り当てられないキーなら理由を出す", () => {
    open();
    fireEvent.click(screen.getByRole("button", { name: "キーで検索" }));
    tap(screen.getByRole("textbox", { name: "押したキーで検索" }), {
      key: "h",
      code: "KeyH",
      metaKey: true,
    });
    expect(
      screen.getByText("⌘H はアプリとウインドウのメニューが使うので割り当てられません。"),
    ).toBeTruthy();
  });

  test("「変えたものだけ」で、変えた操作だけが残る", () => {
    open(fileWith([{ command: "kifu.next", key: "mod+g" }]));
    fireEvent.click(screen.getByRole("checkbox", { name: "変更したものだけ" }));
    expect(rowNames()).toEqual(["次の手"]);
    expect(within(row("次の手")).getByText("変更済み")).toBeTruthy();
  });
});

describe("記録のダイアログ", () => {
  test("「キーを足す」で ⌘G を押し Enter で足す。ファイルに残り、行に「変えた」が付く（AC-K40）", async () => {
    open();
    fireEvent.click(within(row("次の手")).getByRole("button", { name: "「次の手」にキーを追加" }));
    expect(within(dialog()).getByText("次の手 ・ 作業画面")).toBeTruthy();
    expect(document.activeElement).toBe(recordField());

    tap(recordField(), { key: "g", code: "KeyG", metaKey: true });
    tap(recordField(), { key: "Enter", code: "Enter" });
    await settle();

    expect(entriesOnDisk()).toEqual([{ command: "kifu.next", key: "mod+g" }]);
    expect(screen.queryByRole("dialog", { name: "キーを追加" })).toBeNull();
    expect(within(row("次の手")).getByText("変更済み")).toBeTruthy();
    expect(
      within(row("次の手")).getByRole("button", { name: "「次の手」の ⌘G を変更" }),
    ).toBeTruthy();
  });

  test("キーを押すと「いまのキー」が出る。変える・削除する（AC-K41）", async () => {
    open();
    fireEvent.click(within(row("次の手")).getByRole("button", { name: "「次の手」の → を変更" }));
    expect(within(dialog()).getByText("いまのキー:")).toBeTruthy();
    tap(recordField(), { key: "n", code: "KeyN", ctrlKey: true });
    fireEvent.click(within(dialog()).getByRole("button", { name: "変更" }));
    await settle();
    expect(entriesOnDisk()).toEqual([
      { command: "-kifu.next", key: "right" },
      { command: "kifu.next", key: "ctrl+n" },
    ]);

    fireEvent.click(within(row("次の手")).getByRole("button", { name: "「次の手」の ⌃N を変更" }));
    fireEvent.click(within(dialog()).getByRole("button", { name: "削除" }));
    await settle();
    expect(entriesOnDisk()).toEqual([{ command: "-kifu.next", key: "right" }]);
    expect(within(row("次の手")).getByText("割り当てなし")).toBeTruthy();
  });

  test("同じ場所の別の操作が持つキーは「置き換える」。押すと相手から外れる（AC-K42）", async () => {
    open();
    fireEvent.click(within(row("次の手")).getByRole("button", { name: "「次の手」の → を変更" }));
    tap(recordField(), { key: "End", code: "End" });
    expect(
      within(dialog()).getByText(
        "「最後に進む」も End を使っています。置き換えると、そちらの割り当ては削除されます。",
      ),
    ).toBeTruthy();
    fireEvent.click(within(dialog()).getByRole("button", { name: "置き換える" }));
    await settle();
    expect(
      within(row("次の手")).getByRole("button", { name: "「次の手」の End を変更" }),
    ).toBeTruthy();
    expect(within(row("最後に進む")).getByText("割り当てなし")).toBeTruthy();
  });

  test("割り当てられないキーは理由を出し、主ボタンを押せない。Enter でも書かない（AC-K43）", async () => {
    open();
    fireEvent.click(within(row("次の手")).getByRole("button", { name: "「次の手」にキーを追加" }));
    tap(recordField(), { key: "q", code: "KeyQ", metaKey: true });
    expect(
      within(dialog()).getByText("⌘Q はアプリとウインドウのメニューが使うので割り当てられません。"),
    ).toBeTruthy();
    expect(
      (within(dialog()).getByRole("button", { name: "追加" }) as HTMLButtonElement).disabled,
    ).toBe(true);
    tap(recordField(), { key: "Enter", code: "Enter" });
    await settle();
    expect(disk.saves).toBe(0);
  });

  test("空・修飾キーを1回押した後・断ったの欄では、Enter で書かず閉じない。空の Esc は閉じる", async () => {
    open();
    fireEvent.click(within(row("次の手")).getByRole("button", { name: "「次の手」にキーを追加" }));
    const enter = async () => {
      tap(recordField(), { key: "Enter", code: "Enter" });
      await settle();
      expect(disk.saves).toBe(0);
      expect(dialog()).toBeTruthy();
    };
    await enter();
    tap(recordField(), { key: "Shift", code: "ShiftLeft" });
    await enter();
    tap(recordField(), { key: "Meta", code: "MetaLeft" });
    tap(recordField(), { key: "Meta", code: "MetaLeft" });
    expect(within(dialog()).getByText(/⌘ の2回押しは/)).toBeTruthy();
    await enter();

    // 断ったので欄は空と同じ。Esc で閉じる
    tap(recordField(), { key: "Escape", code: "Escape" });
    expect(screen.queryByRole("dialog", { name: "キーを追加" })).toBeNull();
    expect(closeSettings).not.toHaveBeenCalled();
  });

  test("Esc で記録のダイアログだけが閉じ、何も変わらない（AC-K44）", () => {
    open();
    fireEvent.click(within(row("次の手")).getByRole("button", { name: "「次の手」にキーを追加" }));
    tap(recordField(), { key: "g", code: "KeyG", metaKey: true });
    act(() => {
      recordField().dispatchEvent(
        new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }),
      );
    });
    expect(screen.queryByRole("dialog", { name: "キーを追加" })).toBeNull();
    expect(closeSettings).not.toHaveBeenCalled();
    expect(disk.saves).toBe(0);
  });

  test("書けなければ閉じずに欄の下に出し、割り当ては変えない（AC-K50）", async () => {
    open();
    disk.failSave = true;
    fireEvent.click(within(row("次の手")).getByRole("button", { name: "「次の手」にキーを追加" }));
    tap(recordField(), { key: "g", code: "KeyG", metaKey: true });
    fireEvent.click(within(dialog()).getByRole("button", { name: "追加" }));
    await settle();
    expect(within(dialog()).getByRole("alert").textContent).toMatch(
      /^ファイルに書けなかったので、キーは変わっていません/,
    );
    expect(within(row("次の手")).queryByText("変更済み")).toBeNull();
  });

  test("開いている間に編集を止める状態になったら、知らせて主ボタンと「削除」を押せなくする", () => {
    open();
    fireEvent.click(within(row("次の手")).getByRole("button", { name: "「次の手」の → を変更" }));
    tap(recordField(), { key: "g", code: "KeyG", metaKey: true });
    act(() => {
      adoptKeybindingsFile({ stage: "invalidJson", line: 1, column: 2 });
    });
    expect(within(dialog()).getByRole("alert").textContent).toBe(
      "キーの割り当てのファイルが読めなくなったので、いまは変更できません。ファイルを直してから、もう一度開いてください。",
    );
    expect(
      (within(dialog()).getByRole("button", { name: "変更" }) as HTMLButtonElement).disabled,
    ).toBe(true);
    expect(
      (within(dialog()).getByRole("button", { name: "削除" }) as HTMLButtonElement).disabled,
    ).toBe(true);
  });

  test("「棋譜検索を開く」の Shift Shift を Space F F に変える（AC-K47）", async () => {
    open();
    const opener = row("棋譜検索を開く");
    fireEvent.click(
      within(opener).getByRole("button", { name: "「棋譜検索を開く」の Shift Shift を変更" }),
    );
    tap(recordField(), { key: " ", code: "Space" });
    tap(recordField(), { key: "f", code: "KeyF" });
    tap(recordField(), { key: "f", code: "KeyF" });
    tap(recordField(), { key: "Enter", code: "Enter" });
    await settle();
    expect(entriesOnDisk()).toEqual([
      { command: "-fileSearch.open", key: "shift shift" },
      { command: "fileSearch.open", key: "space f f" },
    ]);
  });
});

describe("初期値に戻す", () => {
  test("行の「初期値に戻す」で既定に戻り、「変えた」が消える（AC-K45）", async () => {
    open(fileWith([{ command: "kifu.next", key: "mod+g" }]));
    fireEvent.click(
      within(row("次の手")).getByRole("button", { name: "「次の手」を初期値に戻す" }),
    );
    await settle();
    expect(entriesOnDisk()).toEqual([]);
    expect(within(row("次の手")).queryByText("変更済み")).toBeNull();
  });

  test("置き換えで取ったキーを戻したら、取っていた操作から外し、通知する（AC-K64）", async () => {
    open(fileWith([{ command: "kifu.next", key: "end" }]));
    fireEvent.click(
      within(row("最後に進む")).getByRole("button", { name: "「最後に進む」を初期値に戻す" }),
    );
    await settle();
    expect(
      within(row("最後に進む")).getByRole("button", { name: "「最後に進む」の End を変更" }),
    ).toBeTruthy();
    expect(
      within(row("次の手")).queryByRole("button", { name: "「次の手」の End を変更" }),
    ).toBeNull();
    expect(notified).toEqual([
      expect.objectContaining({ tier: "info", title: "「次の手」から End を削除しました" }),
    ]);
  });

  test("「すべて初期値に戻す」は確認を出す。キャンセルなら何も変わらない。戻すと全部戻る（AC-K46）", async () => {
    open(
      fileWith([
        { command: "kifu.next", key: "mod+g" },
        { command: "-kifu.previous", key: "left" },
      ]),
    );
    fireEvent.click(screen.getByRole("button", { name: "すべて初期値に戻す" }));
    const confirm = screen.getByRole("dialog", { name: "すべての割り当てを初期値に戻しますか？" });
    expect(within(confirm).getByText("変更した 2 件の操作が初期値のキーに戻ります。")).toBeTruthy();
    fireEvent.click(within(confirm).getByRole("button", { name: "キャンセル" }));
    expect(disk.saves).toBe(0);

    fireEvent.click(screen.getByRole("button", { name: "すべて初期値に戻す" }));
    fireEvent.click(screen.getByRole("button", { name: "初期値に戻す" }));
    await settle();
    expect(entriesOnDisk()).toEqual([]);
    expect(
      (screen.getByRole("button", { name: "すべて初期値に戻す" }) as HTMLButtonElement).disabled,
    ).toBe(true);
  });

  test("書けなければ、行は上の帯に、すべては確認の中に出す（AC-K65）", async () => {
    open(fileWith([{ command: "kifu.next", key: "mod+g" }]));
    disk.failSave = true;
    fireEvent.click(
      within(row("次の手")).getByRole("button", { name: "「次の手」を初期値に戻す" }),
    );
    await settle();
    expect(notified).toEqual([
      expect.objectContaining({
        tier: "danger",
        presentation: "banner",
        title: "ファイルに書けなかったので、キーは変わっていません",
      }),
    ]);

    fireEvent.click(screen.getByRole("button", { name: "すべて初期値に戻す" }));
    fireEvent.click(screen.getByRole("button", { name: "初期値に戻す" }));
    await settle();
    const confirm = screen.getByRole("dialog", { name: "すべての割り当てを初期値に戻しますか？" });
    expect(within(confirm).getByRole("alert").textContent).toMatch(
      /^ファイルに書けなかったので、キーは変わっていません/,
    );
    expect(within(row("次の手")).getByText("変更済み")).toBeTruthy();
  });
});

describe("フォーカス（押したものが消える操作の後も、設定のモーダルの中に残す）", () => {
  const settings = () => screen.getByRole("dialog", { name: "設定" });
  const focusedIn = (el: HTMLElement) => el.contains(document.activeElement);
  /** キーボードで押す（フォーカスを当ててから押す） */
  const press = (button: HTMLElement) => {
    act(() => button.focus());
    fireEvent.click(button);
  };

  test("キーを変えたら、作り直されたボタンの代わりにその行へ戻す", async () => {
    open();
    press(within(row("次の手")).getByRole("button", { name: "「次の手」の → を変更" }));
    tap(recordField(), { key: "n", code: "KeyN", ctrlKey: true });
    tap(recordField(), { key: "Enter", code: "Enter" });
    await settle();
    expect(entriesOnDisk()).toHaveLength(2);
    expect(focusedIn(row("次の手"))).toBe(true);
  });

  test("キャンセルなら、開いたボタンへ戻す", () => {
    open();
    // 行の最初のボタン（→）ではないものから開く
    const opener = within(row("次の手")).getByRole("button", { name: "「次の手」にキーを追加" });
    press(opener);
    fireEvent.click(within(dialog()).getByRole("button", { name: "キャンセル" }));
    expect(document.activeElement).toBe(opener);
  });

  test("行の「初期値に戻す」の後は、その行へ戻す", async () => {
    open(fileWith([{ command: "kifu.next", key: "mod+g" }]));
    press(within(row("次の手")).getByRole("button", { name: "「次の手」を初期値に戻す" }));
    await settle();
    expect(focusedIn(row("次の手"))).toBe(true);
  });

  test("「キーで検索」を Esc で終えたら、文字の欄へ戻す", () => {
    open();
    fireEvent.click(screen.getByRole("button", { name: "キーで検索" }));
    const field = screen.getByRole("textbox", { name: "押したキーで検索" });
    tap(field, { key: "Escape", code: "Escape" });
    expect(document.activeElement).toBe(screen.getByRole("searchbox"));
  });

  test("「キーで検索」の間に行が絞り込みから外れたら、キーで検索の欄へ戻す", async () => {
    open(fileWith([{ command: "kifu.next", key: "mod+g" }]));
    fireEvent.click(screen.getByRole("button", { name: "キーで検索" }));
    const field = screen.getByRole("textbox", { name: "押したキーで検索" });
    tap(field, { key: "g", code: "KeyG", metaKey: true });
    press(within(row("次の手")).getByRole("button", { name: "「次の手」の ⌘G を変更" }));
    tap(recordField(), { key: "n", code: "KeyN", ctrlKey: true });
    tap(recordField(), { key: "Enter", code: "Enter" });
    await settle();
    expect(rowNames()).not.toContain("次の手");
    expect(document.activeElement).toBe(screen.getByRole("textbox", { name: "押したキーで検索" }));
  });

  test("「キーで検索」の間に「すべて初期値に戻す」をしても、キーで検索の欄へ戻す", async () => {
    open(fileWith([{ command: "kifu.next", key: "mod+g" }]));
    fireEvent.click(screen.getByRole("button", { name: "キーで検索" }));
    press(screen.getByRole("button", { name: "すべて初期値に戻す" }));
    fireEvent.click(screen.getByRole("button", { name: "初期値に戻す" }));
    await settle();
    expect(document.activeElement).toBe(screen.getByRole("textbox", { name: "押したキーで検索" }));
  });

  test("「すべて初期値に戻す」の後は、押せなくなったボタンの代わりに文字の欄へ戻す", async () => {
    open(fileWith([{ command: "kifu.next", key: "mod+g" }]));
    press(screen.getByRole("button", { name: "すべて初期値に戻す" }));
    fireEvent.click(screen.getByRole("button", { name: "初期値に戻す" }));
    await settle();
    expect(focusedIn(settings())).toBe(true);
    expect(document.activeElement).toBe(screen.getByRole("searchbox"));
  });
});

describe("ファイルの状態", () => {
  const editButtons = () =>
    [
      ...within(row("次の手")).getAllByRole("button"),
      screen.getByRole("button", { name: "すべて初期値に戻す" }),
    ] as HTMLButtonElement[];

  test("JSON として読めないと、知らせを出して変える押すものを押せない。検索はできる（AC-K49）", () => {
    open({ stage: "invalidJson", line: 7, column: 12 });
    expect(screen.getByText("キーの割り当てのファイルの 7行目 12文字目が読めません")).toBeTruthy();
    expect(editButtons().every((b) => b.disabled)).toBe(true);
    expect((screen.getByRole("searchbox") as HTMLInputElement).disabled).toBe(false);
    // danger の知らせは「ファイルの場所を開く」を持つ
    expect(screen.getAllByRole("button", { name: "ファイルの場所を開く" })).toHaveLength(2);
  });

  test("新しい版のファイルでも押せない（AC-K57）", () => {
    open({ stage: "read", version: 2, entries: [{ command: "kifu.next", key: "mod+g" }] });
    expect(
      screen.getByText(/^新しい版の ObsShogi が書いたファイルなので、この版では変更できません/),
    ).toBeTruthy();
    expect(editButtons().every((b) => b.disabled)).toBe(true);
  });

  test("知らない操作の件があっても変えられ、その件はファイルに残る（AC-K58、AC-K59）", async () => {
    const strange = [
      { command: "future.op", key: "mod+j" },
      { command: "future.other", key: "mod+k" },
      { command: "kifu.next", key: "spcae" },
    ];
    open(fileWith(strange));
    expect(
      screen.getByText(/^この版の ObsShogi が知らない操作の割り当てが 2件あります/),
    ).toBeTruthy();
    fireEvent.click(within(row("次の手")).getByRole("button", { name: "「次の手」にキーを追加" }));
    tap(recordField(), { key: "g", code: "KeyG", metaKey: true });
    tap(recordField(), { key: "Enter", code: "Enter" });
    await settle();
    expect(entriesOnDisk()).toEqual([...strange, { command: "kifu.next", key: "mod+g" }]);
  });

  test("消した操作の件は「ファイルから削除」で消え、ほかの件は残り、知らせが消える（AC-K69 AC-K70）", async () => {
    const kept = [
      { command: "future.op", key: "mod+j" },
      { command: "kifu.next", key: "mod+g" },
    ];
    open(fileWith([kept[0], { command: "oldScreen.open", key: "mod+k" }, kept[1]]));
    expect(
      screen.getByText("この版で無くなった操作の割り当てが 1件、ファイルに残っています"),
    ).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "ファイルから削除" }));
    await settle();
    expect(entriesOnDisk()).toEqual(kept);
    expect(screen.queryByRole("button", { name: "ファイルから削除" })).toBeNull();
  });

  test("「ファイルの場所を開く」で設定のフォルダを開く（AC-K51）", async () => {
    open();
    fireEvent.click(screen.getByRole("button", { name: "ファイルの場所を開く" }));
    await settle();
    expect(openKeybindingsLocation).toHaveBeenCalledTimes(1);
  });
});
