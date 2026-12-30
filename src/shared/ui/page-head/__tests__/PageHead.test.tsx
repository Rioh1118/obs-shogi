// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import { PageHead } from "@/shared/ui/page-head/PageHead";

afterEach(cleanup);

test("見出しの隣に表示する文字は、画面の名前だけである", () => {
  const { container } = render(<PageHead title="設定" onBack={vi.fn()} />);

  expect(container.textContent).toBe("設定");
});

test("戻るボタンの名前とツールチップで、戻る先の画面を示す", () => {
  const onBack = vi.fn();
  render(<PageHead title="棋譜を作成" onBack={onBack} backTo="課題局面" />);

  const back = screen.getByRole("button", { name: "課題局面に戻る" });
  expect(back.title).toBe("課題局面に戻る");
  fireEvent.click(back);
  expect(onBack).toHaveBeenCalledOnce();
});
