import { beforeEach, describe, expect, test, vi } from "vitest";

const tauri = vi.hoisted(() => ({
  inside: true,
  maximized: false as boolean | Error,
  resized: null as (() => void) | null,
  unlisten: vi.fn(),
}));

vi.mock("@tauri-apps/api/core", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@tauri-apps/api/core")>();
  return { ...actual, isTauri: () => tauri.inside } satisfies typeof import("@tauri-apps/api/core");
});
vi.mock("@tauri-apps/api/window", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@tauri-apps/api/window")>();
  const getCurrentWindow = (() => ({
    isMaximized: async () => {
      if (tauri.maximized instanceof Error) throw tauri.maximized;
      return tauri.maximized;
    },
    onResized: async (handler: () => void) => {
      tauri.resized = handler;
      return tauri.unlisten;
    },
  })) as unknown as typeof actual.getCurrentWindow;
  return { ...actual, getCurrentWindow } satisfies typeof import("@tauri-apps/api/window");
});

const { watchMaximized } = await import("@/shared/api/window/appWindow");

beforeEach(() => {
  tauri.inside = true;
  tauri.maximized = false;
  tauri.resized = null;
  tauri.unlisten.mockClear();
});

describe("watchMaximized", () => {
  test("いまの状態を渡し、大きさが変わるたびに聞き直して渡す", async () => {
    tauri.maximized = true;
    const seen: boolean[] = [];

    const stop = await watchMaximized((m) => seen.push(m));
    expect(seen).toEqual([true]);

    tauri.maximized = false;
    tauri.resized?.();
    await vi.waitFor(() => expect(seen).toEqual([true, false]));

    stop();
    expect(tauri.unlisten).toHaveBeenCalledOnce();
  });

  test("Tauri の外では聞かない", async () => {
    tauri.inside = false;
    const onChange = vi.fn();

    await watchMaximized(onChange);

    expect(onChange).not.toHaveBeenCalled();
    expect(tauri.resized).toBeNull();
  });

  test("最初に聞けなければ、大きさの変化の購読を外してから失敗を返す", async () => {
    tauri.maximized = new Error("denied");

    await expect(watchMaximized(() => {})).rejects.toThrow("denied");

    expect(tauri.unlisten).toHaveBeenCalledOnce();
  });

  test("大きさの変化のあとで聞けなくても、受け手へは何も渡さない", async () => {
    const seen: boolean[] = [];
    await watchMaximized((m) => seen.push(m));
    tauri.maximized = new Error("denied");

    tauri.resized?.();
    await new Promise((r) => setTimeout(r, 0));

    expect(seen).toEqual([false]);
  });
});
