// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { NotificationProvider } from "@/shared/lib/notification/provider";
import { useNotifications } from "@/shared/lib/notification/useNotifications";
import type { NotifyAction, NotifyRequest, VisibleTier } from "@/shared/lib/notification/types";
import NotificationLayer from "@/shared/ui/notification/NotificationLayer";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

function setup() {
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

  return { notify: (request: NotifyRequest) => act(() => notify(request)) };
}

const request = (
  over: { tier?: VisibleTier; title?: string; actions?: NotifyAction[]; dedupeKey?: string } = {},
): NotifyRequest => ({
  tier: "warning",
  presentation: "toast",
  title: "検討を中断できませんでした",
  ...over,
});

const shownAs = (presentation: "banner" | "modal", over: { title?: string } = {}): NotifyRequest =>
  presentation === "banner"
    ? {
        tier: "warning",
        presentation,
        title: "検討を中断できませんでした",
        actions: [{ label: "エンジンを再起動", run: () => {} }],
        ...over,
      }
    : {
        tier: "warning",
        presentation,
        title: "検討を中断できませんでした",
        ...over,
      };

const passing = (title: string): NotifyRequest => ({
  tier: "info",
  presentation: "toast",
  autoDismiss: true,
  title,
});

const boxOf = (selector: string) => document.querySelector(selector);

const bandTitles = () =>
  [...document.querySelectorAll(".notice-band__title")].map((el) => el.textContent);

const closeButton = () =>
  screen.getByRole("button", { name: "「検討を中断できませんでした」を閉じる" });

describe("通知の層", () => {
  it("何も出ていなければ通知を描かない", () => {
    setup();

    expect(boxOf(".notice-layer__bands")).toBeNull();
    expect(boxOf(".notice-toast")).toBeNull();
  });

  it("消えないトーストは帯に出る", () => {
    const app = setup();
    app.notify(request());

    expect(boxOf(".notice-layer__bands")?.textContent).toContain("検討を中断できませんでした");
    expect(boxOf(".notice-toast")).toBeNull();
  });

  it("バナーは帯に出る", () => {
    const app = setup();
    app.notify(shownAs("banner", { title: "エンジンを起動できません" }));

    expect(boxOf(".notice-layer__bands")?.textContent).toContain("エンジンを起動できません");
  });

  it("放っておけば消えるトーストは、帯にせず重ねて出す", () => {
    const app = setup();
    app.notify(passing("Finder で開けません"));

    expect(boxOf(".notice-toast")?.textContent).toContain("Finder で開けません");
    expect(boxOf(".notice-toast")?.getAttribute("role")).toBe("status");
    expect(boxOf(".notice-layer__bands")).toBeNull();
  });

  it("消えるトーストが重なったら、先に出たものから1つずつ出す", async () => {
    const app = setup();
    app.notify(passing("1件目"));
    app.notify(passing("2件目"));

    expect(boxOf(".notice-toast")?.textContent).toContain("1件目");

    await act(async () => screen.getByRole("button", { name: "「1件目」を閉じる" }).click());
    expect(boxOf(".notice-toast")?.textContent).toContain("2件目");
  });

  it("まとめた消えるトーストは、帯と同じく件数を出す", () => {
    const app = setup();
    const again: NotifyRequest = {
      tier: "info",
      presentation: "toast",
      autoDismiss: true,
      title: "開けませんでした",
      dedupeKey: "open",
    };
    app.notify(again);
    expect(boxOf(".notice-toast")?.textContent).toContain("1件");

    app.notify(again);
    expect(boxOf(".notice-toast")?.textContent).toContain("2件");
  });

  it("消えるトーストは、ポインタが上にある間は閉じない", () => {
    vi.useFakeTimers();
    const app = setup();
    app.notify(passing("保存しました"));
    const toast = boxOf(".notice-toast")!;

    fireEvent.pointerEnter(toast);
    act(() => vi.advanceTimersByTime(20_000));
    expect(boxOf(".notice-toast")).not.toBeNull();

    fireEvent.pointerLeave(toast);
    act(() => vi.advanceTimersByTime(5999));
    expect(boxOf(".notice-toast")).not.toBeNull();
    act(() => vi.advanceTimersByTime(1));
    expect(boxOf(".notice-toast")).toBeNull();
    vi.useRealTimers();
  });

  it("ポインタが上にある通知を閉じても、次の通知は時間で閉じる", async () => {
    vi.useFakeTimers();
    const app = setup();
    app.notify(passing("1件目"));
    app.notify(passing("2件目"));
    fireEvent.pointerEnter(boxOf(".notice-toast")!);
    fireEvent.click(screen.getByRole("button", { name: "「1件目」を閉じる" }));
    expect(boxOf(".notice-toast")?.textContent).toContain("2件目");

    act(() => vi.advanceTimersByTime(6000));
    expect(boxOf(".notice-toast")).toBeNull();
    vi.useRealTimers();
  });

  it("モーダルは Modal として出る", () => {
    const app = setup();
    app.notify(shownAs("modal", { title: "ファイルを削除できませんでした" }));

    const dialog = screen.getByRole("dialog");
    expect(dialog.getAttribute("aria-label")).toBe("ファイルを削除できませんでした");
  });

  it("モーダルには目に見える閉じる手段がある", async () => {
    const app = setup();
    app.notify(shownAs("modal", { title: "ファイルを削除できませんでした" }));

    await act(async () => screen.getByRole("button", { name: "閉じる" }).click());

    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("モーダルは1枚しか出さない", () => {
    const app = setup();
    app.notify(shownAs("modal", { title: "1枚目" }));
    app.notify(shownAs("modal", { title: "2枚目" }));

    expect(screen.getAllByRole("dialog")).toHaveLength(1);
    expect(screen.getByRole("dialog").getAttribute("aria-label")).toBe("1枚目");
  });

  it("前のモーダルで出た動作の失敗が、次のモーダルに残らない", async () => {
    const app = setup();
    app.notify({
      tier: "warning",
      presentation: "modal",
      title: "1枚目",
      actions: [{ label: "再試行", run: () => Promise.reject(new Error("boom")) }],
    });

    await act(async () => screen.getByRole("button", { name: "再試行" }).click());
    await screen.findByText("「再試行」を実行できませんでした。");

    app.notify(shownAs("modal", { title: "2枚目" }));
    await act(async () => screen.getAllByRole("button", { name: "閉じる" })[0].click());

    expect(screen.getByRole("dialog").getAttribute("aria-label")).toBe("2枚目");
    expect(screen.queryByText("「再試行」を実行できませんでした。")).toBeNull();
  });

  it("まとめられて動作が差し替わっても、押していないボタンは押せる", async () => {
    const app = setup();
    const stuck = { label: "再試行", run: () => new Promise<void>(() => {}) };
    app.notify(request({ dedupeKey: "analysis", actions: [stuck] }));

    await act(async () => screen.getByRole("button", { name: "再試行" }).click());
    expect(screen.getByRole("button", { name: "再試行" }).getAttribute("aria-busy")).toBe("true");

    app.notify(
      request({ dedupeKey: "analysis", actions: [{ label: "エンジンを再起動", run: () => {} }] }),
    );

    const button = screen.getByRole("button", { name: "エンジンを再起動" });
    expect(button.getAttribute("aria-busy")).toBeNull();
    expect((button as HTMLButtonElement).disabled).toBe(false);
  });

  it("差し替えられた動作の失敗が、新しいボタンの下に残らない", async () => {
    const app = setup();
    app.notify(
      request({
        dedupeKey: "analysis",
        actions: [{ label: "再試行", run: () => Promise.reject(new Error("boom")) }],
      }),
    );

    await act(async () => screen.getByRole("button", { name: "再試行" }).click());
    await screen.findByText("「再試行」を実行できませんでした。");

    app.notify(
      request({ dedupeKey: "analysis", actions: [{ label: "エンジンを再起動", run: () => {} }] }),
    );

    expect(screen.queryByText("「再試行」を実行できませんでした。")).toBeNull();
  });

  describe("2件目から", () => {
    const three = () => {
      const app = setup();
      app.notify(request({ title: "1件目" }));
      app.notify(shownAs("banner", { title: "2件目" }));
      app.notify(request({ title: "3件目" }));
      return app;
    };

    it("見せ方が違っても新着の1件だけ見せ、残りは件数で言う", () => {
      three();

      expect(bandTitles()).toEqual(["3件目"]);
      expect(screen.getByRole("button", { name: "ほか 2件" })).toBeTruthy();
    });

    it("閉じると、次の通知を見せる", async () => {
      three();

      await act(async () => screen.getByRole("button", { name: "「3件目」を閉じる" }).click());
      expect(bandTitles()).toEqual(["2件目"]);
    });

    it("開いても閉じても、押したボタンが同じ要素のままフォーカスを持つ", async () => {
      three();
      const toggle = screen.getByRole("button", { name: "ほか 2件" });
      toggle.focus();

      await act(async () => toggle.click());
      expect(bandTitles()).toEqual(["3件目", "2件目", "1件目"]);
      expect(screen.getByRole("button", { name: "ほかを隠す" })).toBe(toggle);
      expect(toggle.getAttribute("aria-expanded")).toBe("true");
      expect(document.activeElement).toBe(toggle);

      await act(async () => toggle.click());
      expect(bandTitles()).toEqual(["3件目"]);
      expect(toggle.getAttribute("aria-expanded")).toBe("false");
      expect(document.activeElement).toBe(toggle);
    });

    it("1件なら、件数を出さない", () => {
      const app = setup();
      app.notify(request({ title: "1件目" }));

      expect(screen.queryByRole("button", { name: /^ほか/ })).toBeNull();
    });
  });

  it("帯が出ている間だけ、帯の高さを置く", async () => {
    vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockReturnValue(34);
    const height = () => document.documentElement.style.getPropertyValue("--notice-bands-h");
    const app = setup();
    expect(height()).toBe("");

    app.notify(request());
    expect(height()).toBe("34px");

    await act(async () => closeButton().click());
    expect(height()).toBe("");
  });

  it("閉じると消える", async () => {
    const app = setup();
    app.notify(request());

    await act(async () => closeButton().click());

    expect(screen.queryByText("検討を中断できませんでした")).toBeNull();
  });

  describe("件数", () => {
    it("まとめる鍵を持つ通知にだけ出す", () => {
      const app = setup();
      app.notify(request({ dedupeKey: "sfen", title: "局面を読めませんでした" }));
      app.notify(request({ dedupeKey: "sfen", title: "局面を読めませんでした" }));

      expect(screen.getByText("2件")).toBeTruthy();
    });

    it("鍵の無い通知には出さない", () => {
      const app = setup();
      app.notify(request());

      expect(screen.queryByText(/^\d+件$/)).toBeNull();
    });
  });

  describe("読み上げの領域", () => {
    const announce = () => boxOf(".notice-layer__announce");

    it("通知が1つも無くても木に在る", () => {
      setup();

      expect(announce()).not.toBeNull();
      expect(announce()!.getAttribute("aria-live")).toBe("polite");
    });

    it("最後に積まれた通知の題と本文が流れる", () => {
      const app = setup();
      app.notify(request({ title: "1件目" }));
      app.notify(shownAs("banner", { title: "2件目" }));

      expect(announce()!.textContent).toBe("2件目");
    });

    it("見せ方に関わらず流れる", () => {
      const app = setup();
      app.notify(shownAs("modal", { title: "ファイルを削除できませんでした" }));

      expect(announce()!.textContent).toContain("ファイルを削除できませんでした");
    });
  });

  it("silent は何も描かない", () => {
    const app = setup();
    app.notify({ tier: "silent", reason: "cancelSearch は no-op として通るのが仕様" });

    expect(screen.queryByText("検討を中断できませんでした")).toBeNull();
  });

  it("動作を押すと走る", async () => {
    const app = setup();
    let ran = false;
    app.notify(request({ actions: [{ label: "再試行", run: () => void (ran = true) }] }));

    await act(async () => screen.getByRole("button", { name: "再試行" }).click());

    expect(ran).toBe(true);
  });
});
