// @vitest-environment happy-dom
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";

/**
 * root の境界を抜けた例外は、**閉じられないウィンドウ**になる。
 *
 * ウィンドウ枠は自前で描いていて（`tauri.conf.json` の `decorations: false`）、
 * `TitleBar` は `RuntimeShell` の中に居る。root まで例外が上がるとウィンドウ枠ごと消えるので、
 * 画面には閉じるボタンもドラッグ領域も残らず、利用者に残るのは強制終了だけになる。
 *
 * 境界を1枚外しても型でもレンダでも落ちない（React は静かに root を unmount する）。
 * 実際に throw させて、フォールバックが出ることをここで固定する。
 */

const close = vi.fn(() => Promise.resolve());
vi.mock("@tauri-apps/api/window", () => ({ getCurrentWindow: () => ({ close }) }));

/**
 * どこを落とすか。**更新の知らせは平常時 `null` か portal** で、
 * `.app-root` に in-flow の子を作らない
 */
const throwing = { router: true, updater: false };
vi.mock("@/features/updater/ui/UpdaterScreen", () => ({
  default: () => {
    if (throwing.updater) throw new Error("更新の知らせの中で落ちた");
    return <div data-testid="updater" />;
  },
}));
vi.mock("@/app/providers/BootstrapProviders", () => ({
  BootstrapProviders: ({ children }: { children: ReactNode }) => children,
}));
// 通知の置き場を差し替えで外したので、それを使う常駐の部品も外す
vi.mock(
  "@/app/AppWide",
  () =>
    ({
      AppWide: () => <></>,
    }) satisfies typeof import("@/app/AppWide"),
);

/** ルータの中身は関係無い。落ちる／落ちないを切り替えるためだけの差し替え */
vi.mock("@/app/routing/AppRouter", () => ({
  default: () => {
    if (throwing.router) throw new Error("ルータの下で落ちた");
    return <div data-testid="router">画面</div>;
  },
}));

const { default: App } = await import("@/app/App");

/** 浮かせたフォールバックを積むコンテナ。`index.html` が持っているものを、テストでは自分で立てる */
const OVERLAY_ROOT_ID = "error-overlay-root";

beforeEach(() => {
  throwing.router = true;
  throwing.updater = false;
  const overlay = document.createElement("div");
  overlay.id = OVERLAY_ROOT_ID;
  document.body.appendChild(overlay);
  // 境界が捕まえた例外は `componentDidCatch` と React の両方が出す。
  // 出ること自体は意図どおりなので、出力だけ止める
  vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  cleanup();
  document.getElementById(OVERLAY_ROOT_ID)?.remove();
  close.mockClear();
  vi.restoreAllMocks();
});

describe("root の境界", () => {
  test("下で throw しても、ウィンドウを閉じる手段が画面に残る", () => {
    const { container } = render(<App />);

    expect(screen.getByText("アプリを表示できませんでした。")).toBeTruthy();

    const dragRegion = container.querySelector('[data-tauri-drag-region="true"]');
    expect(dragRegion, "ドラッグ領域が無いとウィンドウを動かせない").not.toBeNull();

    const closeButton = screen.getByLabelText("ウィンドウを閉じる");
    expect(
      closeButton.getAttribute("data-tauri-drag-region"),
      "ボタンがドラッグ領域のままだと、押しても閉じずにウィンドウが動く",
    ).toBe("false");

    fireEvent.click(closeButton);
    expect(close).toHaveBeenCalledTimes(1);
  });

  test("画面の名乗りとログの名乗りが同じ `label` から出ている", () => {
    render(<App />);

    // fallback が名乗りを書き直すと、`label` を直してもログだけが変わって画面は古いまま残る
    const logged = vi
      .mocked(console.error)
      .mock.calls.some((args) => String(args[0]).includes("[AppErrorBoundary:アプリ]"));
    expect(logged).toBe(true);
    expect(screen.getByText("アプリを表示できませんでした。")).toBeTruthy();
  });

  test.each([
    ["Macintosh; Intel Mac OS X 10_15_7", "dots"],
    ["Windows NT 10.0; Win64; x64", "flat"],
    ["X11; Linux x86_64", "flat"],
  ])("帯の閉じるボタンに、平常時の帯と同じ OS の形を当てる（%s）", (agent, kind) => {
    vi.spyOn(navigator, "userAgent", "get").mockReturnValue(`Mozilla/5.0 (${agent})`);
    const { container } = render(<App />);

    expect(
      container.querySelector(`.root-error-fallback__chrome--${kind}`),
      "落ちた瞬間に閉じるボタンが左右に跳ぶと、同じウィンドウだと分からなくなる",
    ).not.toBeNull();
  });

  test("帯のボタンだけでなく、文字のボタンでも閉じられる", () => {
    render(<App />);

    fireEvent.click(screen.getByText("ウィンドウを閉じる"));
    expect(
      close,
      "帯の記号のボタンは、失敗の直後にいちばん見つけにくい導線になる",
    ).toHaveBeenCalledTimes(1);
  });

  test("閉じられなかったら、そのことを画面に出す", async () => {
    close.mockRejectedValueOnce(new Error("IPC が落ちている"));
    render(<App />);

    fireEvent.click(screen.getByLabelText("ウィンドウを閉じる"));

    expect(
      await screen.findByRole("alert"),
      "最後の手段が黙って失敗すると、押しても何も起きないボタンだけが残る",
    ).toBeTruthy();
  });

  test("閉じられなかったときの案内に、macOS・Windows・Linux の終了のキーを書く", async () => {
    close.mockRejectedValueOnce(new Error("IPC が落ちている"));
    render(<App />);

    fireEvent.click(screen.getByLabelText("ウィンドウを閉じる"));

    const guide = (await screen.findByRole("alert")).textContent;
    expect(guide).toContain("macOS は ⌘Q");
    expect(guide).toContain("Windows と Linux は Alt+F4");
  });

  test("更新の知らせが落ちても、本体は unmount しない", () => {
    throwing.router = false;
    throwing.updater = true;
    const { container } = render(<App />);

    expect(
      screen.getByTestId("router"),
      "更新の知らせ1枚の事故で、動いているアプリ全体が最後の砦に差し替わっている",
    ).toBeTruthy();
    // in-flow の箱を作ると `.app-root`（flex column）の列を1つ食い、本体が縮む。
    // コンテナへ逃がしているので、呼び出し元の流れには何も残らない
    expect(container.querySelector(".error-fallback")).toBeNull();
    expect(
      document.getElementById(OVERLAY_ROOT_ID)?.querySelector(".error-fallback"),
    ).not.toBeNull();
  });

  test("本体が落ちても、更新の知らせは残る", () => {
    render(<App />);

    expect(screen.getByText("アプリを表示できませんでした。")).toBeTruthy();
    expect(
      screen.getByTestId("updater"),
      "その状態を直す版が、その状態のせいで届かなくなっている",
    ).toBeTruthy();
  });

  test("再表示で元の画面へ戻れる", () => {
    render(<App />);

    throwing.router = false;
    fireEvent.click(screen.getByText("再表示"));

    expect(screen.getByTestId("router")).toBeTruthy();
  });
});
