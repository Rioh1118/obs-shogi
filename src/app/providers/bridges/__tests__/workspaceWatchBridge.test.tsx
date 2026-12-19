// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { act, cleanup, render } from "@testing-library/react";

import type { WatchStatus } from "@/entities/file-tree";
import type { NotifyRequest } from "@/shared/lib/notification/types";
import type { Platform } from "@/shared/lib/platform";

/**
 * ワークスペースの監視が変化を拾えていないことを伝える橋。
 */

const tree = { watchStatus: "pending" as WatchStatus };
const notify = vi.fn<(request: NotifyRequest) => void>();
const dismissByKey = vi.fn<(key: string) => void>();
let platform: Platform = "linux";

// 読むのは `watchStatus` だけ
vi.mock(
  "@/entities/file-tree",
  async (importActual) =>
    ({
      ...(await importActual<typeof import("@/entities/file-tree")>()),
      useFileTree: () =>
        tree as unknown as ReturnType<typeof import("@/entities/file-tree").useFileTree>,
    }) satisfies typeof import("@/entities/file-tree"),
);
vi.mock(
  "@/shared/lib/notification/useNotifications",
  async (importActual) =>
    ({
      ...(await importActual<typeof import("@/shared/lib/notification/useNotifications")>()),
      useNotify: () =>
        ({ notify, dismiss: vi.fn(), dismissByKey }) as unknown as ReturnType<
          typeof import("@/shared/lib/notification/useNotifications").useNotify
        >,
    }) satisfies typeof import("@/shared/lib/notification/useNotifications"),
);
vi.mock(
  "@/shared/lib/platform",
  async (importActual) =>
    ({
      ...(await importActual<typeof import("@/shared/lib/platform")>()),
      currentPlatform: () => platform,
    }) satisfies typeof import("@/shared/lib/platform"),
);

const { WorkspaceWatchBridge } = await import("@/app/providers/bridges/WorkspaceWatchBridge");

async function mountWith(status: WatchStatus) {
  tree.watchStatus = status;
  const view = await act(async () => render(<WorkspaceWatchBridge />));
  return {
    rerenderWith: async (next: WatchStatus) => {
      tree.watchStatus = next;
      await act(async () => view.rerender(<WorkspaceWatchBridge />));
    },
  };
}

function toast() {
  const req = notify.mock.calls[0][0];
  if (req.tier === "silent" || req.presentation !== "toast" || req.autoDismiss) {
    throw new Error("消えないトーストでない");
  }
  return req;
}

beforeEach(() => {
  notify.mockClear();
  dismissByKey.mockClear();
  platform = "linux";
});
afterEach(cleanup);

describe("監視が変化を拾えていないことを伝える", () => {
  test("`lost` なら、外の変更がいつ出るかと、直し方を info のトーストで伝える", async () => {
    await mountWith("lost");

    const req = toast();
    expect(req.tier).toBe("info");
    expect(req.title).toBe("アプリ外での変更を自動で反映できません");
    expect(req.body).toContain("ウィンドウに戻ったときと、このアプリで操作したときに反映します。");
    expect(req.body).toContain("fs.inotify.max_user_watches");
  });

  test("Linux でなければ、inotify の上限の話はしない", async () => {
    platform = "macos";
    await mountWith("lost");

    expect(toast().body).not.toContain("inotify");
    expect(toast().body).toContain("アプリを再起動すると、監視をもう一度始めます。");
  });

  test.each<WatchStatus>(["watching", "pending"])("`%s` なら何も出さない", async (status) => {
    await mountWith(status);
    expect(notify).not.toHaveBeenCalled();
  });

  test("ワークスペースを開き直して拾えるようになったら引っ込める", async () => {
    const view = await mountWith("lost");
    await view.rerenderWith("watching");

    expect(dismissByKey).toHaveBeenCalledWith("workspace-watch-lost");
  });
});
