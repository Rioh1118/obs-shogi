// @vitest-environment happy-dom
import { act, cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { NotificationProvider } from "@/shared/lib/notification/provider";
import { useNotifications } from "@/shared/lib/notification/useNotifications";
import type { NotifyRequest } from "@/shared/lib/notification/types";
import NotificationLayer from "@/shared/ui/notification/NotificationLayer";
import { widestGap } from "@/shared/ui/notification/usePassingRoom";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  document.querySelector(".titlebar")?.remove();
});

describe("widestGap", () => {
  const within = { left: 0, right: 1000 };

  it("中身の間で最も広い区間を返す", () => {
    const occupied = [
      { left: 0, right: 100 },
      { left: 300, right: 320 },
      { left: 700, right: 1000 },
    ];
    expect(widestGap(occupied, within)).toEqual({ left: 320, right: 700 });
  });

  it("並んでいなくても、重なっていてもよい", () => {
    const occupied = [
      { left: 600, right: 1000 },
      { left: 0, right: 200 },
      { left: 150, right: 400 },
    ];
    expect(widestGap(occupied, within)).toEqual({ left: 400, right: 600 });
  });

  it("端の空きも数える", () => {
    expect(widestGap([{ left: 0, right: 100 }], within)).toEqual({ left: 100, right: 1000 });
  });

  it("空きが無ければ幅 0", () => {
    const gap = widestGap([{ left: -10, right: 1010 }], within);
    expect(gap.right - gap.left).toBe(0);
  });
});

/**
 * happy-dom は配置を計算しないので、上の帯の中身と通知の題の幅を決め打ちにする。
 * 上の帯は 0〜1000px、中身は左の 0〜`leftEnd` と右の 800〜1000、題は 200px
 */
function layout(initialLeftEnd: number) {
  const left = { end: initialLeftEnd };
  const titlebar = document.createElement("div");
  titlebar.className = "titlebar";
  titlebar.innerHTML = `<span class="left">見出し</span><button class="right">設定</button>`;
  document.body.append(titlebar);

  const box = (left: number, right: number) => ({ left, right, width: right - left }) as DOMRect;
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (
    this: HTMLElement,
  ) {
    if (this === titlebar) return box(0, 1000);
    if (this.classList.contains("left")) return box(0, left.end);
    if (this.classList.contains("right")) return box(800, 1000);
    return box(0, 0);
  });
  vi.spyOn(HTMLElement.prototype, "scrollWidth", "get").mockImplementation(function (
    this: HTMLElement,
  ) {
    return this.classList.contains("notice-line__title") ? 200 : 0;
  });
  return left;
}

/** happy-dom の `ResizeObserver` は呼ばれないので、呼び出しを手で起こせる形に差し替える */
function captureResize() {
  const observed: ResizeObserverCallback[] = [];
  vi.stubGlobal(
    "ResizeObserver",
    class {
      private readonly callback: ResizeObserverCallback;
      constructor(callback: ResizeObserverCallback) {
        this.callback = callback;
      }
      observe() {
        observed.push(this.callback);
      }
      disconnect() {}
    },
  );
  return () => act(() => observed.forEach((callback) => callback([], {} as ResizeObserver)));
}

function showPassing() {
  let notify!: (request: NotifyRequest) => void;
  function Handle() {
    notify = useNotifications().notify;
    return null;
  }
  render(
    <NotificationProvider>
      <Handle />
      <NotificationLayer />
    </NotificationProvider>,
  );
  act(() =>
    notify({
      tier: "info",
      presentation: "toast",
      autoDismiss: true,
      title: "場所を開けませんでした",
    }),
  );
}

describe("自分で消える通知の置き場", () => {
  it("上の帯の空きに題が収まれば、空きの中央に1行で出す", () => {
    layout(300);
    showPassing();

    const line = document.querySelector<HTMLElement>(".notice-line");
    expect(line?.style.getPropertyValue("--notice-line-center")).toBe("550px");
    expect(line?.style.getPropertyValue("--notice-line-room")).toBe("500px");
    expect(document.querySelector(".notice-band")).toBeNull();
  });

  it("空きに題が収まらなければ、上の帯に出さず、残る知らせと同じ並びに出す", () => {
    layout(700);
    showPassing();

    expect(document.querySelector(".notice-line")).toBeNull();
    expect(document.querySelector(".notice-band")?.textContent).toContain("場所を開けませんでした");
    // 帯の並びの高さが載らないと、作業画面の上端を覆う
    expect(document.documentElement.style.getPropertyValue("--notice-bands-h")).not.toBe("");
  });

  it("上の帯が狭まって題が収まらなくなったら、帯の並びへ移す", () => {
    const resize = captureResize();
    const left = layout(300);
    showPassing();
    expect(document.querySelector(".notice-line")).not.toBeNull();

    left.end = 700;
    resize();

    expect(document.querySelector(".notice-line")).toBeNull();
    expect(document.querySelector(".notice-band")?.textContent).toContain("場所を開けませんでした");
  });
});
