// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { adoptKeybindingsFile, forgetKeybindingsFile } from "@/entities/keybinding";

beforeEach(() => {
  adoptKeybindingsFile({ stage: "missing" });
});
afterEach(() => {
  forgetKeybindingsFile();
});

const opened = vi.hoisted(() => ({ site: vi.fn(), close: vi.fn(async () => {}) }));

vi.mock("@/features/settings/model/useOpenOfficialSite", () => {
  const mocked = { useOpenOfficialSite: () => opened.site };
  return mocked satisfies typeof import("@/features/settings/model/useOpenOfficialSite");
});
vi.mock("@/shared/api/window/appWindow", () => {
  const mocked = {
    minimizeWindow: async () => {},
    toggleMaximizeWindow: async () => {},
    closeWindow: opened.close,
    onWindowCloseRequested: async () => () => {},
    destroyWindow: async () => {},
    watchMaximized: async () => () => {},
  };
  return mocked satisfies typeof import("@/shared/api/window/appWindow");
});
vi.mock("@/entities/keybinding/api/appMenu", () => {
  const mocked = {
    updateAppMenu: async () => {},
    listenAppMenuCommand: async () => () => {},
  };
  return mocked satisfies typeof import("@/entities/keybinding/api/appMenu");
});
vi.mock("@/pages/BootRoute", () => {
  const mocked = { default: () => <button type="button">起動の画面</button> };
  return mocked satisfies typeof import("@/pages/BootRoute");
});

vi.mock("@tauri-apps/api/core", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@tauri-apps/api/core")>();
  const mocked = {
    ...actual,
    invoke: (() => Promise.reject(new Error("no tauri in tests"))) as typeof actual.invoke,
  };
  return mocked satisfies typeof import("@tauri-apps/api/core");
});
vi.mock("@/features/updater/ui/UpdaterScreen", () => {
  const mocked = { default: () => null };
  return mocked satisfies typeof import("@/features/updater/ui/UpdaterScreen");
});

const { default: App } = await import("@/app/App");

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.clearAllMocks();
});

function renderStartup() {
  render(<App />);
  return screen.getByText("起動の画面");
}

test("起動の画面でも F1 でガイドが開く", () => {
  fireEvent.keyDown(renderStartup(), { key: "F1", code: "F1" });

  expect(opened.site).toHaveBeenCalledWith("guide");
});

test("起動の画面でも Linux の Ctrl+Q でウィンドウを閉じて終わる", () => {
  fireEvent.keyDown(renderStartup(), { key: "q", code: "KeyQ", ctrlKey: true });

  expect(opened.close).toHaveBeenCalledTimes(1);
});

test("macOS の ⌘? でガイドが開く（AC-K14）", () => {
  vi.spyOn(navigator, "userAgent", "get").mockReturnValue("Mozilla/5.0 (Macintosh)");

  fireEvent.keyDown(renderStartup(), { key: "?", code: "Slash", metaKey: true, shiftKey: true });

  expect(opened.site).toHaveBeenCalledWith("guide");
});
