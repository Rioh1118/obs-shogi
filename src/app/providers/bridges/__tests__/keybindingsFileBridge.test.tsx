// @vitest-environment happy-dom
import { afterEach, describe, expect, test, vi } from "vitest";
import { act, cleanup, render } from "@testing-library/react";
import { adoptKeybindingsFile, forgetKeybindingsFile } from "@/entities/keybinding";
import type { NotifyRequest } from "@/shared/lib/notification/types";

/**
 * キーの割り当てのファイルの状態を上の帯へ届ける橋（仕様の「失敗の見せ方」）。
 * 出すのは新しくその状態になったときだけで、同じ中身を読み直しても繰り返さない
 */

const notify = vi.fn<(request: NotifyRequest) => void>();
const dismissByKey = vi.fn<(key: string) => void>();
const reveal = vi.hoisted(() => ({
  result: { success: true } as { success: boolean; error?: string },
}));

vi.mock(
  "@/shared/lib/notification/useNotifications",
  async (importActual) =>
    ({
      ...(await importActual<typeof import("@/shared/lib/notification/useNotifications")>()),
      useNotify: () =>
        ({ notify, dismiss: vi.fn(), dismissByKey }) as unknown as ReturnType<
          typeof import("@/shared/lib/notification/useNotifications").useNotify
        >,
    }) satisfies typeof import("@/shared/lib/notification/useNotifications"),
);
vi.mock(
  "@/entities/keybinding/api/keybindingsFile",
  () =>
    ({
      loadKeybindingsFile: async () => ({ stage: "missing" }),
      saveKeybindingsFile: async () => {
        throw new Error("この検査では書かない");
      },
      keybindingsFilePath: async () => "/config/keybindings.json",
    }) satisfies typeof import("@/entities/keybinding/api/keybindingsFile"),
);
vi.mock(
  "@/shared/api/shell/revealInFileManager",
  () =>
    ({
      revealInFileManager: async () =>
        reveal.result.success
          ? { success: true, data: undefined }
          : { success: false, error: reveal.result.error ?? "" },
    }) satisfies typeof import("@/shared/api/shell/revealInFileManager"),
);

const { KeybindingsFileBridge } = await import("../KeybindingsFileBridge");

const BROKEN = { stage: "invalidJson", line: 7, column: 12 } as const;

function adopt(read: Parameters<typeof adoptKeybindingsFile>[0]) {
  act(() => {
    adoptKeybindingsFile(read);
  });
}

afterEach(() => {
  cleanup();
  forgetKeybindingsFile();
  vi.clearAllMocks();
  vi.restoreAllMocks();
  reveal.result = { success: true };
});

describe("上の帯", () => {
  test("起動のときに読めなければ、自分で消えない帯を「ファイルの場所を開く」付きで出す（AC-K28）", () => {
    adoptKeybindingsFile(BROKEN);
    render(<KeybindingsFileBridge />);

    expect(notify).toHaveBeenCalledTimes(1);
    expect(notify.mock.calls[0][0]).toMatchObject({
      tier: "danger",
      presentation: "banner",
      title: "キーの割り当てのファイルの 7行目 12文字目が読めません",
      actions: [{ label: "ファイルの場所を開く" }],
    });
  });

  test("同じ中身を読み直しても出し直さない。中身が変わって帯の状態になったら出す", () => {
    adoptKeybindingsFile(BROKEN);
    render(<KeybindingsFileBridge />);
    adopt(BROKEN);
    expect(notify).toHaveBeenCalledTimes(1);

    adopt({ stage: "invalidJson", line: 8, column: 1 });
    expect(notify).toHaveBeenCalledTimes(2);
  });

  test("一部の件が読めないときも出す（AC-K29）", () => {
    adoptKeybindingsFile({
      stage: "read",
      version: 1,
      entries: [{ command: "kifu.next", key: "spcae" }],
    });
    render(<KeybindingsFileBridge />);
    expect(notify.mock.calls[0][0]).toMatchObject({
      title: "キーの割り当てのうち 1件を使っていません（1件目: キーの名前「spcae」を知りません）",
    });
  });

  test("知らない操作の件と新しい版では出さず、直ったら帯を引っ込める（AC-K30 AC-K31）", () => {
    adoptKeybindingsFile(BROKEN);
    render(<KeybindingsFileBridge />);

    adopt({ stage: "read", version: 1, entries: [{ command: "board.flipTwice", key: "mod+g" }] });
    adopt({ stage: "read", version: 2, entries: [] });
    expect(notify).toHaveBeenCalledTimes(1);
    expect(dismissByKey).toHaveBeenCalledTimes(2);
  });

  test("「ファイルの場所を開く」で開けなければ、設定のフォルダを開けなかったと知らせる", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    reveal.result = { success: false, error: "no file manager" };
    adoptKeybindingsFile({ stage: "unreadable", reason: "EACCES" });
    render(<KeybindingsFileBridge />);

    const band = notify.mock.calls[0][0];
    if (!("actions" in band) || !band.actions) throw new Error("帯に操作が無い");
    const [openLocation] = band.actions;
    await act(async () => {
      await openLocation.run();
    });
    expect(notify.mock.calls[1][0]).toMatchObject({
      tier: "info",
      title: "設定のフォルダを開けませんでした",
    });
  });
});
