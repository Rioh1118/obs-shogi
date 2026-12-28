// @vitest-environment happy-dom
import { afterEach, describe, expect, test, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";

import type { FsError } from "@/entities/file-tree";
import InlineNameEditor from "@/widgets/file-tree/ui/InlineNameEditor";

const BAD_NAME: FsError = {
  code: "invalid_name_separator",
  message: "name contains a path separator",
};

const rejected = { ok: false as const, shown: BAD_NAME };
const elsewhere = { ok: false as const, shown: undefined };
const passed = { ok: true as const };

afterEach(() => cleanup());

function reasonText() {
  return screen.getByRole("alert").textContent;
}

function typeAndCommit(value: string) {
  const input = screen.getByRole("textbox");
  fireEvent.change(input, { target: { value } });
  return act(async () => {
    fireEvent.keyDown(input, { key: "Enter" });
  });
}

describe("開いたときに選ぶ範囲", () => {
  const selected = async (initialName: string, selectMode: "file" | "all") => {
    render(
      <InlineNameEditor
        initialName={initialName}
        selectMode={selectMode}
        onCommit={vi.fn()}
        onCancel={vi.fn()}
        onUnshowable={vi.fn()}
      />,
    );
    await act(() => new Promise((resolve) => requestAnimationFrame(resolve)));

    const input = screen.getByRole("textbox") as HTMLInputElement;
    return input.value.slice(input.selectionStart ?? 0, input.selectionEnd ?? 0);
  };

  test("棋譜は、拡張子の手前まで", async () => {
    expect(await selected("角換わり.kif", "file")).toBe("角換わり");
  });

  test.each([
    ["拡張子の無い棋譜", "メモ", "file"],
    ["フォルダ", "2026.11", "all"],
  ] as const)("%s は、全部", async (_, name, selectMode) => {
    expect(await selected(name, selectMode)).toBe(name);
  });
});

describe("InlineNameEditor", () => {
  test("失敗が返ったら理由を出し、打った文字列を残す", async () => {
    const onCommit = vi.fn().mockResolvedValue(rejected);
    render(
      <InlineNameEditor
        initialName="研究"
        onCommit={onCommit}
        onCancel={vi.fn()}
        onUnshowable={vi.fn()}
      />,
    );

    await typeAndCommit("研究/2026");

    expect(onCommit).toHaveBeenCalledWith("研究/2026");
    expect(screen.getByRole("alert").textContent).toBe("名前に / や \\ は使えません");
    expect((screen.getByRole("textbox") as HTMLInputElement).value).toBe("研究/2026");
  });

  test("打ち直すと理由が消える。直したそばから古い理由が残らない", async () => {
    render(
      <InlineNameEditor
        initialName="研究"
        onCommit={vi.fn().mockResolvedValue(rejected)}
        onCancel={vi.fn()}
        onUnshowable={vi.fn()}
      />,
    );

    await typeAndCommit("研究/2026");
    expect(reasonText()).not.toBe("");

    fireEvent.change(screen.getByRole("textbox"), { target: { value: "研究2026" } });

    expect(reasonText()).toBe("");
  });

  test("落ちた名前を blur で送り直さない", async () => {
    const onCommit = vi.fn().mockResolvedValue(rejected);
    render(
      <InlineNameEditor
        initialName="研究"
        onCommit={onCommit}
        onCancel={vi.fn()}
        onUnshowable={vi.fn()}
      />,
    );

    await typeAndCommit("研究/2026");
    expect(onCommit).toHaveBeenCalledTimes(1);

    await act(async () => {
      fireEvent.blur(screen.getByRole("textbox"));
    });

    expect(onCommit).toHaveBeenCalledTimes(1);
  });

  test("落ちた名前のまま外へ出たら、編集を閉じる", async () => {
    const onCancel = vi.fn();
    render(
      <InlineNameEditor
        initialName="研究"
        onCommit={vi.fn().mockResolvedValue(rejected)}
        onCancel={onCancel}
        onUnshowable={vi.fn()}
      />,
    );

    await typeAndCommit("研究/2026");
    await act(async () => {
      fireEvent.blur(screen.getByRole("textbox"));
    });

    expect(onCancel).toHaveBeenCalledTimes(1);
  });

  test("打って外をクリックし、それが失敗しても閉じずに理由を出す", async () => {
    const onCommit = vi.fn().mockResolvedValue(rejected);
    const onCancel = vi.fn();

    render(
      <InlineNameEditor
        initialName=""
        onCommit={onCommit}
        onCancel={onCancel}
        onUnshowable={vi.fn()}
      />,
    );

    const input = screen.getByRole("textbox");
    fireEvent.change(input, { target: { value: "2026/08" } });
    await act(async () => {
      fireEvent.blur(input);
    });

    expect(onCancel).not.toHaveBeenCalled();
    expect(screen.getByRole("alert")).toBeTruthy();
    expect((input as HTMLInputElement).value).toBe("2026/08");
  });

  test("送信中に外へ出て、そのあと失敗しても焦点を奪い返さない", async () => {
    let settle: (outcome: typeof rejected) => void = () => {};
    const onCommit = vi.fn(
      () =>
        new Promise<typeof rejected>((resolve) => {
          settle = resolve;
        }),
    );
    const onCancel = vi.fn();

    const elsewhereButton = document.createElement("button");
    document.body.appendChild(elsewhereButton);

    render(
      <InlineNameEditor
        initialName="a.kif"
        onCommit={onCommit}
        onCancel={onCancel}
        onUnshowable={vi.fn()}
      />,
    );

    await act(async () => {
      await new Promise((resolve) => requestAnimationFrame(() => resolve(null)));
    });

    const input = screen.getByRole("textbox") as HTMLInputElement;
    expect(document.activeElement).toBe(input);

    fireEvent.change(input, { target: { value: "a/b.kif" } });
    fireEvent.keyDown(input, { key: "Enter" });
    elsewhereButton.focus();

    await act(async () => {
      settle(rejected);
      await Promise.resolve();
    });

    expect(document.activeElement).toBe(elsewhereButton);
    expect(onCancel).not.toHaveBeenCalled();
    expect(screen.getByRole("alert")).toBeTruthy();
    expect((screen.getByRole("textbox") as HTMLInputElement).value).toBe("a/b.kif");

    elsewhereButton.remove();
  });

  test("欄がもう無いなら、出せなかった失敗を呼び出し元へ返す", async () => {
    let settle: (outcome: typeof rejected) => void = () => {};
    const onCommit = vi.fn(
      () =>
        new Promise<typeof rejected>((resolve) => {
          settle = resolve;
        }),
    );
    const onUnshowable = vi.fn();

    const view = render(
      <InlineNameEditor
        initialName="a.kif"
        onCommit={onCommit}
        onCancel={vi.fn()}
        onUnshowable={onUnshowable}
      />,
    );

    const input = screen.getByRole("textbox");
    fireEvent.change(input, { target: { value: "a/b.kif" } });
    fireEvent.keyDown(input, { key: "Enter" });
    fireEvent.blur(input);

    view.unmount();

    await act(async () => {
      settle(rejected);
      await Promise.resolve();
    });

    expect(onUnshowable).toHaveBeenCalledWith(BAD_NAME);
  });

  test("ここに出さない失敗でも、同じ名前を送り直さない", async () => {
    const onCommit = vi.fn().mockResolvedValue(elsewhere);
    render(
      <InlineNameEditor
        initialName="研究"
        onCommit={onCommit}
        onCancel={vi.fn()}
        onUnshowable={vi.fn()}
      />,
    );

    await typeAndCommit("研究2026");
    expect(onCommit).toHaveBeenCalledTimes(1);
    expect(reasonText()).toBe("");

    await act(async () => {
      fireEvent.blur(screen.getByRole("textbox"));
    });

    expect(onCommit).toHaveBeenCalledTimes(1);
  });

  test("通った名前では理由を出さない", async () => {
    const onCommit = vi.fn().mockResolvedValue(passed);
    render(
      <InlineNameEditor
        initialName="研究"
        onCommit={onCommit}
        onCancel={vi.fn()}
        onUnshowable={vi.fn()}
      />,
    );

    await typeAndCommit("研究2026");

    expect(reasonText()).toBe("");
  });

  test("空にして確定したら、失敗ではなく取り消しとして扱う", async () => {
    const onCommit = vi.fn().mockResolvedValue(passed);
    const onCancel = vi.fn();
    render(
      <InlineNameEditor
        initialName="研究"
        onCommit={onCommit}
        onCancel={onCancel}
        onUnshowable={vi.fn()}
      />,
    );

    await typeAndCommit("   ");

    expect(onCommit).not.toHaveBeenCalled();
    expect(onCancel).toHaveBeenCalledTimes(1);
  });
});

describe("送り直しと取り消し", () => {
  function mount(onCommit = vi.fn().mockResolvedValue(rejected), onCancel = vi.fn()) {
    render(
      <InlineNameEditor
        initialName="研究"
        onCommit={onCommit}
        onCancel={onCancel}
        onUnshowable={vi.fn()}
      />,
    );
    return { onCommit, onCancel };
  }

  test("落ちた名前のまま Enter を押し直しても送り直さない", async () => {
    const { onCommit } = mount();

    await typeAndCommit("研究/2026");
    await act(async () => {
      fireEvent.keyDown(screen.getByRole("textbox"), { key: "Enter" });
    });

    expect(onCommit).toHaveBeenCalledTimes(1);
  });

  test("打ち直してから同じ名前に戻せば、もう一度送る", async () => {
    const { onCommit } = mount();

    await typeAndCommit("研究/2026");
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "研究2026" } });
    await typeAndCommit("研究/2026");

    expect(onCommit).toHaveBeenCalledTimes(2);
  });

  test("Escape で閉じた後の blur では確定しない", async () => {
    const { onCommit, onCancel } = mount();
    const input = screen.getByRole("textbox");

    fireEvent.change(input, { target: { value: "定跡" } });
    fireEvent.keyDown(input, { key: "Escape" });
    await act(async () => {
      fireEvent.blur(input);
    });

    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(onCommit).not.toHaveBeenCalled();
  });
});

describe("キー", () => {
  function renderEditor() {
    const onCommit = vi.fn(async () => passed);
    const onCancel = vi.fn();
    render(
      <InlineNameEditor
        initialName="a.kif"
        selectMode="file"
        onCommit={onCommit}
        onCancel={onCancel}
        onUnshowable={vi.fn()}
      />,
    );
    const input = screen.getByRole("textbox");
    fireEvent.change(input, { target: { value: "b.kif" } });
    return { input, onCommit, onCancel };
  }

  test("日本語の変換を確定する Enter では、名前を確定しない", async () => {
    const { input, onCommit } = renderEditor();

    await act(async () => {
      fireEvent.keyDown(input, { key: "Enter", isComposing: true });
      fireEvent.keyDown(input, { key: "Enter", keyCode: 229 });
    });
    expect(onCommit).not.toHaveBeenCalled();

    await act(async () => {
      fireEvent.keyDown(input, { key: "Enter" });
    });
    expect(onCommit).toHaveBeenCalledWith("b.kif");
  });

  test("Enter と Escape は、既定の動作を止めるだけで、伝播は止めない", () => {
    const { input, onCancel } = renderEditor();
    const reached: boolean[] = [];
    const listen = (e: KeyboardEvent) => reached.push(e.defaultPrevented);
    document.addEventListener("keydown", listen);

    fireEvent.keyDown(input, { key: "Escape" });
    fireEvent.keyDown(input, { key: "a" });
    document.removeEventListener("keydown", listen);

    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(reached).toEqual([true, false]);
  });
});
