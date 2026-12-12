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

const AGENTS = {
  macos: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15",
  windows: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Edg/131.0",
  linux: "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/605.1.15",
};

function runningOn(os: keyof typeof AGENTS) {
  vi.spyOn(navigator, "userAgent", "get").mockReturnValue(AGENTS[os]);
}

/** 帯の子の並び。ボタンの塊と見出しの入れ先が、左から何の順にあるか */
function bandOrder(container: HTMLElement): string[] {
  const band = container.querySelector(".titlebar")!;
  return [...band.children].map((child) =>
    child.classList.contains("titlebar__slot")
      ? "見出し"
      : [...child.querySelectorAll("button")].map((b) => b.getAttribute("aria-label")).join("・"),
  );
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("TitleBar", () => {
  test("macOS では、閉じる・最小化・最大化を見出しの左に並べる", () => {
    runningOn("macos");
    const { container } = render(<TitleBar />);

    expect(bandOrder(container)).toEqual([
      "ウィンドウを閉じる・ウィンドウを最小化・ウィンドウを最大化",
      "見出し",
    ]);
  });

  test.each(["windows", "linux"] as const)(
    "%s では、最小化・最大化・閉じるを見出しの右に並べる",
    (os) => {
      runningOn(os);
      const { container } = render(<TitleBar />);

      expect(bandOrder(container)).toEqual([
        "見出し",
        "ウィンドウを最小化・ウィンドウを最大化・ウィンドウを閉じる",
      ]);
      expect(container.querySelector(".titlebar--flat")).not.toBeNull();
    },
  );

  /** ウィンドウのボタンの説明。キーのあるボタンにだけ「名前（キー）」を出す（AC-K35） */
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
