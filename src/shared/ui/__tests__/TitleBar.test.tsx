// @vitest-environment happy-dom
import { afterEach, describe, expect, test, vi } from "vitest";
import { act, cleanup, render, screen } from "@testing-library/react";

vi.mock(
  "@/shared/api/window/appWindow",
  async (importActual) =>
    ({
      ...(await importActual<typeof import("@/shared/api/window/appWindow")>()),
      closeWindow: vi.fn(),
      minimizeWindow: vi.fn(),
      toggleMaximizeWindow: vi.fn(),
      watchMaximized: vi.fn(async () => () => {}),
    }) satisfies typeof import("@/shared/api/window/appWindow"),
);

const { default: TitleBar } = await import("../TitleBar");
const { watchMaximized } = await import("@/shared/api/window/appWindow");

/** `watchMaximized` に渡された受け手。呼ぶと、最大化しているかを TitleBar へ渡す */
function maximizedReporter(): (maximized: boolean) => void {
  const report = vi.mocked(watchMaximized).mock.lastCall?.[0];
  if (!report) throw new Error("watchMaximized が呼ばれていない");
  return (maximized) => act(() => report(maximized));
}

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

  test.each(["windows", "linux"] as const)(
    "%s では、最大化している間はボタンを「元のサイズに戻す」の名前と形にする",
    (os) => {
      runningOn(os);
      const { container } = render(<TitleBar keys={{ maximize: "Alt+F10" }} />);
      const report = maximizedReporter();

      report(true);
      const restore = screen.getByRole("button", { name: "ウィンドウを元のサイズに戻す" });
      expect(restore.getAttribute("title")).toBe("ウィンドウを元のサイズに戻す（Alt+F10）");
      expect(restore.querySelector("svg.lucide-copy")).not.toBeNull();
      expect(screen.queryByRole("button", { name: "ウィンドウを最大化" })).toBeNull();

      report(false);
      const maximize = screen.getByRole("button", { name: "ウィンドウを最大化" });
      expect(maximize.querySelector("svg.lucide-square")).not.toBeNull();
      expect(container.querySelector("svg.lucide-copy")).toBeNull();
    },
  );

  test("macOS の丸も、最大化している間は縮める形と名前にする", () => {
    runningOn("macos");
    render(<TitleBar />);

    maximizedReporter()(true);

    const restore = screen.getByRole("button", { name: "ウィンドウを元のサイズに戻す" });
    expect(restore.querySelector("svg.lucide-minimize-2")).not.toBeNull();
  });

  test("外したら最大化の状態を聞くのをやめる", async () => {
    const stop = vi.fn();
    vi.mocked(watchMaximized).mockResolvedValueOnce(stop);
    const { unmount } = render(<TitleBar />);
    await act(async () => {});

    unmount();
    await act(async () => {});

    expect(stop).toHaveBeenCalledOnce();
  });
});
