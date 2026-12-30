// @vitest-environment happy-dom
import { afterEach, describe, expect, test, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";

import type { FileConflictState } from "@/entities/file-tree";
import FileConflictDialog from "@/features/file-conflict/ui/FileConflictDialog";

vi.mock("@/shared/ui/Modal", () => ({
  default: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));

function conflictFor(fileName: string): FileConflictState {
  return {
    request: {
      kind: "rename_file",
      path: "/root/old.kif",
      newName: fileName,
    },
    error: {
      code: "already_exists",
      message: "destination already exists",
      path: `/root/${fileName}`,
    },
  };
}

afterEach(() => cleanup());

describe("FileConflictDialog", () => {
  test("題と理由、衝突した相手を出し、キャンセルで閉じる", () => {
    const onCancel = vi.fn();
    render(
      <FileConflictDialog
        rootPath="/root"
        conflict={conflictFor("a.kif")}
        onCancel={onCancel}
        onSubmitRename={vi.fn()}
      />,
    );

    expect(screen.getByRole("heading", { level: 2 }).textContent).toBe("「a.kif」は既にあります");
    expect(screen.getByText(/^場所/).textContent).toBe("場所: /");

    fireEvent.click(screen.getByRole("button", { name: "キャンセル" }));
    expect(onCancel).toHaveBeenCalledTimes(1);
  });

  test("別名でもう一度衝突したら、理由を出して入力を残す", async () => {
    const onSubmitRename = vi.fn().mockResolvedValue({
      success: false,
      error: conflictFor("b.kif").error,
    });

    const { rerender } = render(
      <FileConflictDialog
        rootPath="/root"
        conflict={conflictFor("a.kif")}
        onCancel={vi.fn()}
        onSubmitRename={onSubmitRename}
      />,
    );

    fireEvent.change(screen.getByRole("textbox"), { target: { value: "b.kif" } });
    await act(async () => {
      fireEvent.submit(document.querySelector("form")!);
    });

    rerender(
      <FileConflictDialog
        rootPath="/root"
        conflict={conflictFor("b.kif")}
        onCancel={vi.fn()}
        onSubmitRename={onSubmitRename}
      />,
    );

    expect(onSubmitRename).toHaveBeenCalledWith("b.kif");
    expect(screen.getByRole("alert").textContent).toBe("この名前も使用されています。");
    expect((screen.getByRole("textbox") as HTMLInputElement).value).toBe("b.kif");
    expect(screen.getByRole("heading", { level: 2 }).textContent).toBe("「a.kif」は既にあります");
    expect(screen.getByRole<HTMLButtonElement>("button", { name: "この名前に変更" }).disabled).toBe(
      true,
    );

    fireEvent.change(screen.getByRole("textbox"), { target: { value: "c.kif" } });
    expect(screen.queryByRole("alert")).toBeNull();
  });

  test("別の操作の衝突で開き直したら、入力はその要求名から始まる", () => {
    const { rerender } = render(
      <FileConflictDialog
        rootPath="/root"
        conflict={conflictFor("a.kif")}
        onCancel={vi.fn()}
        onSubmitRename={vi.fn()}
      />,
    );

    fireEvent.change(screen.getByRole("textbox"), { target: { value: "打ちかけ" } });

    const other: FileConflictState = {
      ...conflictFor("c.kif"),
      request: {
        kind: "rename_file",
        path: "/root/研究/old.kif",
        newName: "c.kif",
      },
    };
    rerender(
      <FileConflictDialog
        rootPath="/root"
        conflict={other}
        onCancel={vi.fn()}
        onSubmitRename={vi.fn()}
      />,
    );

    expect((screen.getByRole("textbox") as HTMLInputElement).value).toBe("c.kif");
  });

  test("要求名のままでは送れない", () => {
    render(
      <FileConflictDialog
        rootPath="/root"
        conflict={conflictFor("a.kif")}
        onCancel={vi.fn()}
        onSubmitRename={vi.fn()}
      />,
    );

    const send = screen.getByRole<HTMLButtonElement>("button", { name: "この名前に変更" });
    expect(send.disabled).toBe(true);
    fireEvent.change(screen.getByRole("textbox"), { target: { value: " a.kif " } });
    expect(send.disabled).toBe(true);
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "b.kif" } });
    expect(send.disabled).toBe(false);
  });

  test.each([
    ["a.kif", 1],
    [".kif", 4],
  ])("開いたら %s の %i 文字目までを選ぶ", async (name, end) => {
    render(
      <FileConflictDialog
        rootPath="/root"
        conflict={conflictFor(name)}
        onCancel={vi.fn()}
        onSubmitRename={vi.fn()}
      />,
    );
    await act(async () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve())));

    const input = screen.getByRole<HTMLInputElement>("textbox");
    expect(input.selectionStart).toBe(0);
    expect(input.selectionEnd).toBe(end);
  });

  test("名前を変えるときの場所は、元の項目の親フォルダ", () => {
    const rename: FileConflictState = {
      request: { kind: "rename_file", path: "/root/研究/a.kif", newName: "b.kif" },
      error: { code: "already_exists", message: "exists", path: "/root/研究/b.kif" },
    };
    render(
      <FileConflictDialog
        rootPath="/root"
        conflict={rename}
        onCancel={vi.fn()}
        onSubmitRename={vi.fn()}
      />,
    );

    expect(screen.getByText(/^場所/).textContent).toBe("場所: /研究");
  });
});
