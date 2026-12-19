// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { act, cleanup, render } from "@testing-library/react";
import type {
  KeybindingsFileEdit,
  KeybindingsFileRead,
  KeybindingsSaveOutcome,
} from "@/entities/keybinding/api/keybindingsFile";

/**
 * `keybindings.json` を読む時と、読んだ結果の置き方（仕様の「ファイル」の「読む」、判断 K19）。
 * Rust のコマンドは差し替え、読み直しの回数と置いた結果を見る
 */

const file = vi.hoisted(() => ({
  reads: 0,
  next: [] as Array<Promise<KeybindingsFileRead>>,
  saves: [] as KeybindingsFileEdit[],
  saveNext: [] as Array<() => Promise<KeybindingsSaveOutcome>>,
}));

vi.mock("@/entities/keybinding/api/keybindingsFile", () => {
  const mocked = {
    loadKeybindingsFile: () => {
      file.reads += 1;
      return file.next.shift() ?? Promise.resolve<KeybindingsFileRead>({ stage: "missing" });
    },
    saveKeybindingsFile: (edit: KeybindingsFileEdit) => {
      file.saves.push(edit);
      const next = file.saveNext.shift();
      if (!next) throw new Error("書く結果を決めていない");
      return next();
    },
    keybindingsFilePath: async () => "/config/keybindings.json",
    openKeybindingsLocation: async () => ({ success: true as const, data: undefined }),
  };
  return mocked satisfies typeof import("@/entities/keybinding/api/keybindingsFile");
});

const {
  adoptKeybindingsFile,
  editKeybindingsFile,
  forgetKeybindingsFile,
  resolvedKeybindingsFor,
  subscribeKeybindings,
  useKeybindingsFileLoader,
} = await import("@/entities/keybinding/model/keybindingsStore");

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
  file.saves = [];
  file.saveNext = [];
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

describe("タブでの変更を書く（仕様の「ファイル」の「書く」）", () => {
  beforeEach(() => {
    vi.spyOn(navigator, "userAgent", "get").mockReturnValue("Mozilla/5.0 (Macintosh)");
  });
  const g = {
    kind: "strokes",
    strokes: [
      {
        modifiers: { ctrl: false, alt: false, shift: false, meta: true },
        pressed: { by: "code", code: "KeyG" },
      },
    ],
  } as const;
  const addG = { kind: "add", command: "kifu.next", sequence: g } as const;
  const keysOfNext = () =>
    resolvedKeybindingsFor("macos")
      ?.bindings.filter((b) => b.command === "kifu.next")
      .map((b) => JSON.stringify(b.sequence));

  test("書く前に読み直し、読んだ件を `expected` にして渡し、書いた後の中身を置く", async () => {
    adoptKeybindingsFile(read([]));
    const before = [{ command: "x.unknown", key: "a" }];
    file.next.push(Promise.resolve(read(before)));
    const after = read([...before, { command: "kifu.next", key: "mod+g" }]);
    file.saveNext.push(async () => ({ outcome: "saved", file: after }));

    expect(await editKeybindingsFile(addG)).toEqual({ kind: "saved", takenBack: [] });
    expect(file.reads).toBe(1);
    expect(file.saves).toEqual([
      { expected: before, remove: [], append: [{ command: "kifu.next", key: "mod+g" }] },
    ]);
    expect(keysOfNext()?.[0]).toBe(JSON.stringify(g));
  });

  test("無いファイルは `expected` を null にして作る", async () => {
    file.next.push(Promise.resolve({ stage: "missing" }));
    file.saveNext.push(async () => ({ outcome: "saved", file: read([]) }));
    await editKeybindingsFile(addG);
    expect(file.saves[0].expected).toBeNull();
  });

  test("外で書き換えられていたら、読み直した件に当て直して書く（AC-K60）", async () => {
    file.next.push(Promise.resolve(read([])));
    const outside = [{ command: "kifu.end", key: "e" }];
    file.saveNext.push(async () => ({ outcome: "conflict", file: read(outside) }));
    file.saveNext.push(async () => ({ outcome: "saved", file: read([...outside]) }));

    expect((await editKeybindingsFile(addG)).kind).toBe("saved");
    expect(file.saves.map((s) => s.expected)).toEqual([[], outside]);
  });

  test("外での書き換えが続けば、3回でやめて書けなかったとする", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    file.next.push(Promise.resolve(read([])));
    for (let i = 0; i < 3; i += 1) {
      file.saveNext.push(async () => ({ outcome: "conflict", file: read([{ n: i }]) }));
    }
    expect(await editKeybindingsFile(addG)).toEqual({ kind: "failed" });
    expect(file.saves).toHaveLength(3);
  });

  test("読み直して編集を止める状態なら、書かずにその状態を置く（判断 K18）", async () => {
    adoptKeybindingsFile(read([]));
    file.next.push(Promise.resolve({ stage: "invalidJson", line: 1, column: 2 }));
    expect(await editKeybindingsFile(addG)).toEqual({ kind: "blocked" });
    expect(file.saves).toEqual([]);
    expect(resolvedKeybindingsFor("macos")?.file.stage).toBe("invalidJson");

    file.next.push(Promise.resolve({ stage: "read", version: 2, entries: [] }));
    expect(await editKeybindingsFile(addG)).toEqual({ kind: "blocked" });
    expect(file.saves).toEqual([]);
  });

  test("Rust が書く直前に編集を止める状態を見つけたら、その状態を置く", async () => {
    file.next.push(Promise.resolve(read([])));
    file.saveNext.push(async () => ({
      outcome: "blocked",
      file: { stage: "unreadable", reason: "x" },
    }));
    expect(await editKeybindingsFile(addG)).toEqual({ kind: "blocked" });
    expect(resolvedKeybindingsFor("macos")?.file.stage).toBe("unreadable");
  });

  test("書けなければ、割り当ては変えない（AC-K50）", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    adoptKeybindingsFile(read([]));
    const before = resolvedKeybindingsFor("macos");
    file.next.push(Promise.resolve(read([{ command: "kifu.end", key: "e" }])));
    file.saveNext.push(async () => {
      throw new Error("permission denied");
    });
    expect(await editKeybindingsFile(addG)).toEqual({ kind: "failed" });
    expect(resolvedKeybindingsFor("macos")).toBe(before);
  });

  test("書き換えが要らなければ書かない", async () => {
    file.next.push(Promise.resolve(read([{ command: "kifu.next", key: "mod+g" }])));
    expect((await editKeybindingsFile(addG)).kind).toBe("saved");
    expect(file.saves).toEqual([]);
  });
});
