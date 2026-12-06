// @vitest-environment happy-dom
import { afterEach, describe, expect, test, vi } from "vitest";
import { act, cleanup, render } from "@testing-library/react";
import type { KeybindingsFileRead } from "@/entities/keybinding/api/keybindingsFile";

/**
 * `keybindings.json` を読む時と、読んだ結果の置き方（仕様の「ファイル」の「読む」、判断 K19）。
 * Rust のコマンドは差し替え、読み直しの回数と置いた結果を見る
 */

const file = vi.hoisted(() => ({
  reads: 0,
  next: [] as Array<Promise<KeybindingsFileRead>>,
}));

vi.mock("@/entities/keybinding/api/keybindingsFile", () => {
  const mocked = {
    loadKeybindingsFile: () => {
      file.reads += 1;
      return file.next.shift() ?? Promise.resolve<KeybindingsFileRead>({ stage: "missing" });
    },
    keybindingsFilePath: async () => "/config/keybindings.json",
  };
  return mocked satisfies typeof import("@/entities/keybinding/api/keybindingsFile");
});

const {
  adoptKeybindingsFile,
  forgetKeybindingsFile,
  resolvedKeybindingsFor,
  subscribeKeybindings,
  useKeybindingsFileLoader,
} = await import("../keybindingsStore");

function Loader() {
  useKeybindingsFileLoader();
  return null;
}

const read = (entries: unknown[]): KeybindingsFileRead => ({ stage: "read", version: 1, entries });

afterEach(() => {
  cleanup();
  forgetKeybindingsFile();
  file.reads = 0;
  file.next = [];
  vi.restoreAllMocks();
});

describe("読んだ結果を置く", () => {
  test("同じ中身を置き直しても何もせず、割り当ても同じものを返す。変わったら知らせ、作り直す", () => {
    const heard = vi.fn();
    const stop = subscribeKeybindings(heard);

    expect(adoptKeybindingsFile(read([]))).toBe(true);
    const first = resolvedKeybindingsFor("macos");
    expect(adoptKeybindingsFile(read([]))).toBe(false);
    expect(heard).toHaveBeenCalledTimes(1);
    expect(resolvedKeybindingsFor("macos")).toBe(first);

    expect(adoptKeybindingsFile(read([{ command: "kifu.next", key: "mod+g" }]))).toBe(true);
    expect(heard).toHaveBeenCalledTimes(2);
    expect(resolvedKeybindingsFor("macos")).not.toBe(first);
    stop();
  });

  test("まだ読んでいなければ割り当ては無い（受けない条件2）", () => {
    expect(resolvedKeybindingsFor("macos")).toBeNull();
    adoptKeybindingsFile({ stage: "missing" });
    expect(resolvedKeybindingsFor("macos")?.file).toEqual({ stage: "missing" });
  });
});

describe("読む時", () => {
  test("起動のときと、ウィンドウにフォーカスが戻ったときに読む", async () => {
    render(<Loader />);
    await act(async () => {});
    expect(file.reads).toBe(1);
    expect(resolvedKeybindingsFor("macos")).not.toBeNull();

    await act(async () => {
      window.dispatchEvent(new Event("focus"));
    });
    expect(file.reads).toBe(2);
  });

  test("コマンドが失敗したら、読めないとして置き、既定で動く", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    file.next.push(Promise.reject(new Error("no config dir")));
    render(<Loader />);
    await act(async () => {});

    expect(resolvedKeybindingsFor("macos")?.file).toEqual({ stage: "unreadable" });
  });

  test("読み手が外れたら読んだ結果を捨て、外れた後に読み終えた結果も置かない", async () => {
    let finish: (read: KeybindingsFileRead) => void = () => {};
    file.next.push(new Promise((resolve) => (finish = resolve)));
    const view = render(<Loader />);
    view.unmount();

    await act(async () => finish({ stage: "missing" }));
    expect(resolvedKeybindingsFor("macos")).toBeNull();
  });
});
