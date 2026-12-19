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

const notify = vi.hoisted(() => vi.fn());
vi.mock("@/shared/lib/notification/useNotifications", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("@/shared/lib/notification/useNotifications")>();
  const mocked = {
    ...actual,
    useNotify: (() => ({
      notify,
      dismiss: vi.fn(),
      dismissByKey: vi.fn(),
    })) as typeof actual.useNotify,
  };
  return mocked satisfies typeof import("@/shared/lib/notification/useNotifications");
});

const { default: TitleBar } = await import("@/shared/ui/TitleBar");
const { default: Modal } = await import("@/shared/ui/Modal");
const { watchMaximized, closeWindow, minimizeWindow, toggleMaximizeWindow } =
  await import("@/shared/api/window/appWindow");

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
  notify.mockClear();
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

describe("操作の失敗", () => {
  /** 押しても何も起きないと、利用者は押せていないのか、ウィンドウが応えないのかを分けられない */
  test("閉じられなければ、アプリの外で終える手段と一緒に通知に出す", async () => {
    vi.mocked(closeWindow).mockRejectedValueOnce(new Error("denied"));
    render(<TitleBar />);

    await act(async () => {
      screen.getByRole("button", { name: "ウィンドウを閉じる" }).click();
    });

    expect(notify).toHaveBeenCalledWith(
      expect.objectContaining({
        title: "ウィンドウを閉じられませんでした",
        body: expect.stringContaining("OS の終了操作"),
      }),
    );
  });

  test("最小化できなければ、通知に出す", async () => {
    vi.mocked(minimizeWindow).mockRejectedValueOnce(new Error("denied"));
    render(<TitleBar />);

    await act(async () => {
      screen.getByRole("button", { name: "ウィンドウを最小化" }).click();
    });

    expect(notify).toHaveBeenCalledWith(
      expect.objectContaining({ title: "ウィンドウを最小化できませんでした" }),
    );
  });

  test("最大化のボタンは大きさを切り替え、できなければ通知に出す", async () => {
    vi.mocked(toggleMaximizeWindow).mockRejectedValueOnce(new Error("denied"));
    render(<TitleBar />);

    await act(async () => {
      screen.getByRole("button", { name: "ウィンドウを最大化" }).click();
    });

    expect(toggleMaximizeWindow).toHaveBeenCalledTimes(1);
    expect(minimizeWindow).not.toHaveBeenCalled();
    expect(notify).toHaveBeenCalledWith(
      expect.objectContaining({ title: "ウィンドウの大きさを変えられませんでした" }),
    );
  });

  test("操作が通れば、何も出さない", async () => {
    vi.mocked(minimizeWindow).mockResolvedValueOnce();
    render(<TitleBar />);

    await act(async () => {
      screen.getByRole("button", { name: "ウィンドウを最小化" }).click();
    });

    expect(notify).not.toHaveBeenCalled();
  });
});

describe("モーダルが開いている間の見出し", () => {
  const BEHIND_MODAL = "titlebar__slot--behind-modal";

  function slotOf(container: HTMLElement): Element {
    return container.querySelector(".titlebar__slot")!;
  }

  /** 見出しの帯と、`open` の数だけ重ねたモーダル */
  function Window({ open }: { open: number }) {
    return (
      <>
        <TitleBar />
        {Array.from({ length: open }, (_, i) => (
          <Modal key={i} onClose={() => {}} label={`モーダル${i}`}>
            <button type="button">中のボタン</button>
          </Modal>
        ))}
      </>
    );
  }

  test("開いている間だけ見出しを止め、閉じたら戻す", () => {
    const { container, rerender } = render(<Window open={0} />);
    expect(slotOf(container).classList.contains(BEHIND_MODAL)).toBe(false);

    rerender(<Window open={1} />);
    expect(
      slotOf(container).classList.contains(BEHIND_MODAL),
      "見出しはモーダルの覆いの外にある。止めないと、押した見出しのボタンが別のモーダルへ差し替え、書きかけが消える",
    ).toBe(true);

    rerender(<Window open={0} />);
    expect(slotOf(container).classList.contains(BEHIND_MODAL)).toBe(false);
  });

  test("重ねたモーダルの上だけを閉じても、下が開いている間は止めたまま", () => {
    const { container, rerender } = render(<Window open={2} />);

    rerender(<Window open={1} />);
    expect(slotOf(container).classList.contains(BEHIND_MODAL)).toBe(true);

    rerender(<Window open={0} />);
    expect(slotOf(container).classList.contains(BEHIND_MODAL)).toBe(false);
  });
});
