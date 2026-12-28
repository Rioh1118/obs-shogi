// @vitest-environment happy-dom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import ConfirmDialog from "@/shared/ui/ConfirmDialog";

afterEach(cleanup);

function open(props: Partial<React.ComponentProps<typeof ConfirmDialog>> = {}) {
  return render(
    <ConfirmDialog
      title="変化1を削除しますか？"
      onConfirm={props.onConfirm ?? (() => {})}
      onCancel={props.onCancel ?? (() => {})}
      {...props}
    />,
  );
}

describe("実行中", () => {
  it("キャンセルではなく「閉じる」と書く", () => {
    open({ isLoading: true });

    expect(screen.queryByText("キャンセル")).toBeNull();
    expect(screen.getByText("閉じる")).toBeTruthy();
    expect(screen.getByText("閉じても、この操作は続きます。")).toBeTruthy();
  });

  it("閉じる道は塞がない", () => {
    const onCancel = vi.fn();
    open({ isLoading: true, onCancel });

    screen.getByText("閉じる").click();

    expect(onCancel).toHaveBeenCalledTimes(1);
  });
});

describe("失敗したあと", () => {
  it("実行ボタンを押せなくする", () => {
    const onConfirm = vi.fn();
    open({ error: "Permission denied (os error 13)", onConfirm });

    const button = screen.getByText("削除する").closest("button")!;
    expect(button.disabled).toBe(true);

    button.click();
    expect(onConfirm).not.toHaveBeenCalled();
  });

  it("理由を確認文の続きではなく独立した箱で出す", () => {
    open({ subtitle: "3手が消えます。", error: "Permission denied (os error 13)" });

    const alert = screen.getByRole("alert");
    expect(alert.textContent).toContain("実行できませんでした。");
    expect(alert.textContent).toContain("Permission denied (os error 13)");
    expect(alert.textContent).not.toContain("3手が消えます。");
  });
});
