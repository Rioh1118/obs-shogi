// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { act, cleanup, render } from "@testing-library/react";

import { GameProvider } from "@/entities/game";
import type { JKFData } from "@/entities/kifu/model/jkf";
import type { NotifyRequest } from "@/shared/lib/notification/types";

const tree = {
  activeKifuPath: null as string | null,
  jkfData: null as JKFData | null,
  kifuFormat: "kif" as string | null,
};

const notify = vi.fn<(request: NotifyRequest) => void>();

vi.mock("@/entities/file-tree", () => ({ useFileTree: () => tree }));
vi.mock("@/shared/lib/notification/useNotifications", () => ({
  useNotify: () => ({ notify, dismiss: vi.fn(), dismissByKey: vi.fn() }),
}));

const { GameFileTreeBridge } = await import("@/app/providers/bridges/GameFileTreeBridge");

const OK: JKFData = { header: {}, moves: [{}] };

const UNLOADABLE = {
  header: {},
  initial: { preset: "OTHER" },
  moves: [{}],
} as unknown as JKFData;

const app = () => (
  <GameProvider>
    <GameFileTreeBridge />
  </GameProvider>
);

async function mountWith(path: string | null, jkf: JKFData | null) {
  tree.activeKifuPath = path;
  tree.jkfData = jkf;

  let view!: ReturnType<typeof render>;
  await act(async () => {
    view = render(app());
  });

  return async (nextPath: string, nextJkf: JKFData) => {
    tree.activeKifuPath = nextPath;
    tree.jkfData = nextJkf;
    await act(async () => {
      view.rerender(app());
    });
  };
}

beforeEach(() => {
  notify.mockClear();
  tree.kifuFormat = "kif";
});

afterEach(() => cleanup());

describe("ツリーが開いた棋譜を盤に載せる橋", () => {
  test("盤に載せられなければ、どのファイルかを添えて出す", async () => {
    await mountWith("/ws/こわれた.kif", UNLOADABLE);

    expect(notify).toHaveBeenCalledTimes(1);
    const req = notify.mock.calls[0][0];
    expect(req.tier).toBe("danger");
    expect(req).toHaveProperty("presentation", "modal");
    expect(req).toHaveProperty("title", expect.stringContaining("こわれた.kif"));
    const [reason, advice] = (req as { body: string }).body.split("直してから開き直すか");
    expect(reason).not.toBe("");
    expect(advice).toBeTruthy();
  });

  test("押しても直らないので、動作は付けない", async () => {
    await mountWith("/ws/こわれた.kif", UNLOADABLE);

    const req = notify.mock.calls[0][0];
    expect(req).not.toHaveProperty("actions", expect.anything());
  });

  test("本文に、次に何をすればよいかを書く", async () => {
    await mountWith("/ws/こわれた.kif", UNLOADABLE);

    expect(notify.mock.calls[0][0]).toHaveProperty(
      "body",
      expect.stringContaining("別の棋譜を選択して"),
    );
  });

  test("ファイルを直して開き直す道を塞がない", async () => {
    await mountWith("/ws/こわれた.kif", UNLOADABLE);

    expect(notify.mock.calls[0][0]).toHaveProperty(
      "body",
      expect.stringContaining("直してから開き直す"),
    );
  });

  test("盤に残った棋譜を編集できる状態へ戻す操作も書く", async () => {
    await mountWith("/ws/こわれた.kif", UNLOADABLE);

    expect(notify.mock.calls[0][0]).toHaveProperty(
      "body",
      expect.stringContaining("ツリーでもう一度選択して"),
    );
  });

  test("前の棋譜が無くても嘘にならない本文にする", async () => {
    await mountWith("/ws/こわれた.kif", UNLOADABLE);

    expect(notify.mock.calls[0][0]).toHaveProperty(
      "body",
      expect.stringContaining("残っている場合"),
    );
  });

  test("同じ棋譜で重複をまとめる鍵を持つ", async () => {
    await mountWith("/ws/こわれた.kif", UNLOADABLE);

    expect(notify.mock.calls[0][0]).toHaveProperty(
      "dedupeKey",
      expect.stringContaining("/ws/こわれた.kif"),
    );
  });

  test("盤に載せられたら何も出さない", async () => {
    await mountWith("/ws/a.kif", OK);

    expect(notify).not.toHaveBeenCalled();
  });

  test("開いている棋譜が無ければ何も出さない", async () => {
    await mountWith(null, null);

    expect(notify).not.toHaveBeenCalled();
  });

  test("載っている棋譜から載せられない棋譜へ切り替えたときに出す", async () => {
    const switchTo = await mountWith("/ws/a.kif", OK);
    expect(notify).not.toHaveBeenCalled();

    await switchTo("/ws/こわれた.kif", UNLOADABLE);

    expect(notify).toHaveBeenCalledTimes(1);
    expect(notify.mock.calls[0][0]).toHaveProperty(
      "title",
      expect.stringContaining("こわれた.kif"),
    );
  });

  test("載せられなかった後に載る棋譜へ切り替えれば、それ以上出さない", async () => {
    const switchTo = await mountWith("/ws/こわれた.kif", UNLOADABLE);
    expect(notify).toHaveBeenCalledTimes(1);

    await switchTo("/ws/b.kif", OK);

    expect(notify).toHaveBeenCalledTimes(1);
  });
});
