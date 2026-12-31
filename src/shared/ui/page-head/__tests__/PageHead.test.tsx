// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import { PageHead } from "@/shared/ui/page-head/PageHead";

afterEach(cleanup);

test("戻るボタンに表示する文字は、戻る先の画面の名前だけである", () => {
  render(<PageHead title="設定" onBack={vi.fn()} />);

  expect(screen.getByRole("button").textContent).toBe("作業画面");
});

test("戻るボタンの名前とツールチップで、戻る先の画面を示す", () => {
  const onBack = vi.fn();
  render(<PageHead title="棋譜を作成" onBack={onBack} backTo="課題局面" />);

  const back = screen.getByRole("button", { name: "課題局面に戻る" });
  expect(back.title).toBe("課題局面に戻る");
  expect(back.textContent).toBe("課題局面");
  fireEvent.click(back);
  expect(onBack).toHaveBeenCalledOnce();
});
