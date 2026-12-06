// @vitest-environment happy-dom
import { afterEach, describe, expect, test, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";

vi.mock(
  "@/shared/api/window/appWindow",
  async (importActual) =>
    ({
      ...(await importActual<typeof import("@/shared/api/window/appWindow")>()),
      closeWindow: vi.fn(),
      minimizeWindow: vi.fn(),
      toggleMaximizeWindow: vi.fn(),
    }) satisfies typeof import("@/shared/api/window/appWindow"),
);

const { default: TitleBar } = await import("../TitleBar");

/** ウィンドウのボタンの説明。キーのあるボタンにだけ「名前（キー）」を出す（AC-K35） */
afterEach(cleanup);

describe("TitleBar", () => {
  test("キーのあるボタンにだけ説明を出す。名前はどのボタンも読み上げる", () => {
    render(<TitleBar keys={{ close: "Ctrl+W", minimize: null }} />);

    const close = screen.getByRole("button", { name: "ウィンドウを閉じる" });
    expect(close.getAttribute("title")).toBe("ウィンドウを閉じる（Ctrl+W）");
    const minimize = screen.getByRole("button", { name: "ウィンドウを最小化" });
    expect(minimize.hasAttribute("title")).toBe(false);
    expect(screen.getByRole("button", { name: "ウィンドウを最大化" }).hasAttribute("title")).toBe(
      false,
    );
  });
});
