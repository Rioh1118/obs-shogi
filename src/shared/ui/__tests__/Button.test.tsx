// @vitest-environment happy-dom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import Button from "@/shared/ui/Button/Button";

afterEach(cleanup);

describe("Button の待ち", () => {
  // design-system の components/spinner.md「ボタンの中」: 輪は語の左
  it("待っている間は、語の左に輪を出し、押せなくする", () => {
    render(<Button isLoading>保存中…</Button>);

    const button = screen.getByRole("button", { name: "保存中…" }) as HTMLButtonElement;
    expect([...button.children].map((el) => el.className)).toEqual([
      "uiBtn__spinner",
      "uiBtn__label",
    ]);
    expect(button.disabled).toBe(true);
    expect(button.getAttribute("aria-busy")).toBe("true");
  });

  it("待っていなければ輪を出さない", () => {
    render(<Button>保存</Button>);

    expect(
      screen.getByRole("button", { name: "保存" }).querySelector(".uiBtn__spinner"),
    ).toBeNull();
  });
});
