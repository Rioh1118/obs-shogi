// @vitest-environment happy-dom
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NotificationProvider } from "@/shared/lib/notification/provider";
import { useNotifications, useNotify } from "@/shared/lib/notification/useNotifications";
import type { NotifyRequest, VisibleTier } from "@/shared/lib/notification/types";

function Probe({ onReady }: { onReady: (api: ReturnType<typeof useNotifications>) => void }) {
  const api = useNotifications();
  onReady(api);
  return (
    <ul>
      {api.notifications.map((n) => (
        <li key={n.id} data-testid="notice">
          {n.id}:{n.title}:{n.count}
        </li>
      ))}
    </ul>
  );
}

function setup() {
  let api!: ReturnType<typeof useNotifications>;
  render(
    <NotificationProvider>
      <Probe
        onReady={(next) => {
          api = next;
        }}
      />
    </NotificationProvider>,
  );
  return {
    notify: (request: NotifyRequest) => act(() => api.notify(request)),
    dismissByKey: (key: string) => act(() => api.dismissByKey(key)),
    ids: () => screen.queryAllByTestId("notice").map((el) => el.textContent),
  };
}

const toast = (
  over: { tier?: VisibleTier; title?: string; dedupeKey?: string } = {},
): NotifyRequest => ({
  tier: "info",
  presentation: "toast",
  title: "開けませんでした",
  ...over,
});

const timedToast = (over: { title?: string; dedupeKey?: string } = {}): NotifyRequest => ({
  tier: "info",
  presentation: "toast",
  title: "開けませんでした",
  autoDismiss: true,
  ...over,
});

describe("通知の provider", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });

  it.each([
    ["useNotifications", () => render(<Probe onReady={() => {}} />)],
    [
      "useNotify",
      () => {
        function Sender() {
          useNotify();
          return null;
        }
        return render(<Sender />);
      },
    ],
  ] as const)("%s は provider の外で使うと落ちる", (_name, mount) => {
    expect(mount).toThrow(/NotificationProvider/);
  });

  it("出したものが読み手に届く", () => {
    const app = setup();
    app.notify(toast());

    expect(app.ids()).toEqual(["notice-1:開けませんでした:1"]);
  });

  it("autoDismiss を付けたものは時間で消える", () => {
    const app = setup();
    app.notify(timedToast());

    act(() => vi.advanceTimersByTime(5999));
    expect(app.ids()).toHaveLength(1);

    act(() => vi.advanceTimersByTime(1));
    expect(app.ids()).toEqual([]);
  });

  it("付けなければ消えない", () => {
    const app = setup();
    app.notify(toast());

    act(() => vi.advanceTimersByTime(60_000));
    expect(app.ids()).toHaveLength(1);
  });

  it("あとから別の通知が出ても、先に出た通知の残り時間は巻き戻らない", () => {
    const app = setup();
    app.notify(timedToast());

    act(() => vi.advanceTimersByTime(3000));
    app.notify(timedToast({ title: "2件目" }));

    act(() => vi.advanceTimersByTime(3000));
    expect(app.ids()).toEqual(["notice-2:2件目:1"]);
  });

  it("後ろで待つ通知の時計は、前の通知が消えてから始まる", () => {
    const app = setup();
    app.notify(timedToast());

    act(() => vi.advanceTimersByTime(1800));
    app.notify(timedToast({ title: "2件目" }));

    act(() => vi.advanceTimersByTime(4200));
    expect(app.ids()).toEqual(["notice-2:2件目:1"]);

    act(() => vi.advanceTimersByTime(5999));
    expect(app.ids()).toEqual(["notice-2:2件目:1"]);

    act(() => vi.advanceTimersByTime(1));
    expect(app.ids()).toEqual([]);
  });

  it("同じ鍵でまとめられたら残り時間を数え直す", () => {
    const app = setup();
    app.notify(timedToast({ dedupeKey: "sfen" }));

    act(() => vi.advanceTimersByTime(5000));
    app.notify(timedToast({ dedupeKey: "sfen", title: "2件目" }));

    act(() => vi.advanceTimersByTime(5000));
    expect(app.ids()).toEqual(["notice-1:2件目:2"]);

    act(() => vi.advanceTimersByTime(1000));
    expect(app.ids()).toEqual([]);
  });

  it("鍵で引っ込められる", () => {
    const app = setup();
    app.notify({
      tier: "warning",
      presentation: "banner",
      title: "開けませんでした",
      actions: [{ label: "設定を開く", run: () => {} }],
      dedupeKey: "engine",
    });
    app.dismissByKey("engine");

    expect(app.ids()).toEqual([]);
  });

  it("出すだけの部品は、通知が出入りしても再描画しない", () => {
    let renders = 0;
    let notify!: (request: NotifyRequest) => void;

    function Sender() {
      renders += 1;
      notify = useNotify().notify;
      return null;
    }

    render(
      <NotificationProvider>
        <Sender />
      </NotificationProvider>,
    );

    expect(renders).toBe(1);

    act(() => notify(toast()));
    act(() => notify(toast({ title: "2件目" })));

    expect(renders).toBe(1);
  });

  it("silent は何も出さない", () => {
    const app = setup();
    app.notify({ tier: "silent", reason: "cancelSearch は no-op として通るのが仕様" });

    expect(app.ids()).toEqual([]);
  });
});
