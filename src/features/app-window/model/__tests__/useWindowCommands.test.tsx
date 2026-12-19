// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { adoptKeybindingsFile, forgetKeybindingsFile } from "@/entities/keybinding";
import { cleanup, fireEvent, render } from "@testing-library/react";
import { useKeybindingReceiver } from "@/entities/keybinding";

// 割り当てを読み終えるまでは受けない（受けない条件2）。ファイルが無いときと同じ、既定の割り当てで受ける
beforeEach(() => {
  adoptKeybindingsFile({ stage: "missing" });
});
afterEach(() => {
  forgetKeybindingsFile();
});

/**
 * 終了とウィンドウの操作が、タイトルバーのボタンと同じ関数を呼ぶこと。
 * テストの環境の `userAgent` は Linux と読まれ、Linux の終了は Ctrl+Q（仕様の AC-K23）
 */

const appWindow = vi.hoisted(() => ({
  minimizeWindow: vi.fn(async () => {}),
  toggleMaximizeWindow: vi.fn(async () => {}),
  closeWindow: vi.fn(async () => {}),
  onWindowCloseRequested: vi.fn(async () => () => {}),
  destroyWindow: vi.fn(async () => {}),
  watchMaximized: vi.fn(async () => () => {}),
}));

vi.mock("@/shared/api/window/appWindow", () => {
  return appWindow satisfies typeof import("@/shared/api/window/appWindow");
});

const notify = vi.hoisted(() => vi.fn());
vi.mock("@/shared/lib/notification/useNotifications", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("@/shared/lib/notification/useNotifications")>();
  const mocked = {
    ...actual,
    useNotify: (() => ({
      notify,
      dismiss: vi.fn(),
      dismissByKey: vi.fn(),
    })) as typeof actual.useNotify,
  };
  return mocked satisfies typeof import("@/shared/lib/notification/useNotifications");
});

const { useWindowCommands } = await import("@/features/app-window/model/useWindowCommands");

function Page() {
  useKeybindingReceiver();
  useWindowCommands();
  return null;
}

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

test("Linux の Ctrl+Q は、閉じるボタンと同じくウィンドウを閉じる", () => {
  render(<Page />);

  fireEvent.keyDown(document.body, { key: "q", code: "KeyQ", ctrlKey: true });

  expect(appWindow.closeWindow).toHaveBeenCalledTimes(1);
  expect(appWindow.minimizeWindow).not.toHaveBeenCalled();
});

test("キーで閉じられなかったときも、ボタンと同じく通知に出す", async () => {
  appWindow.closeWindow.mockRejectedValueOnce(new Error("denied"));
  render(<Page />);

  fireEvent.keyDown(document.body, { key: "q", code: "KeyQ", ctrlKey: true });
  await Promise.resolve();
  await Promise.resolve();

  expect(notify).toHaveBeenCalledWith(
    expect.objectContaining({ title: "ウィンドウを閉じられませんでした" }),
  );
});
