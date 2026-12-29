// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { StrictMode } from "react";
import { act, cleanup, render, screen } from "@testing-library/react";

import type { IndexWarnPayload } from "@/shared/api/wire.gen";

const openProjectApi = vi.fn();

type Handlers = { onIndexWarn: (p: IndexWarnPayload) => void };

let listenImpl: (handlers: Handlers) => Promise<() => void> = () => Promise.resolve(() => {});

vi.mock("@/entities/search/api/tauri", () => ({
  openProject: (rootDir: string) => openProjectApi(rootDir),
  listenSearchEvents: (handlers: Handlers) => listenImpl(handlers),
  searchPosition: vi.fn(),
  cancelSearch: vi.fn(),
}));

const { PositionSearchProvider } = await import("@/entities/search/model/provider");
const { usePositionSearch } = await import("@/entities/search/model/usePositionSearch");

const app = (rootDir: string | null) => (
  <PositionSearchProvider rootDir={rootDir}>
    <div />
  </PositionSearchProvider>
);

const openedRoots = () => openProjectApi.mock.calls.map(([rootDir]) => rootDir);

beforeEach(() => {
  listenImpl = () => Promise.resolve(() => {});
  openProjectApi.mockReset().mockResolvedValue({ indexedCount: 0 });
});

afterEach(() => cleanup());

function WarnPaths() {
  const { state } = usePositionSearch();
  return <p>{state.warns.map((w) => w.path).join(",") || "警告なし"}</p>;
}

describe("ルートが変わったときの警告", () => {
  const warned = (rootDir: string) => (
    <PositionSearchProvider rootDir={rootDir}>
      <WarnPaths />
    </PositionSearchProvider>
  );
  const warnAt = (path: string): IndexWarnPayload => ({
    kind: "place",
    path,
    message: "読めません",
  });

  test("前のルートの警告を消し、新しいルートの警告は残す", async () => {
    let handlers!: Handlers;
    listenImpl = (h) => {
      handlers = h;
      return Promise.resolve(() => {});
    };
    let view!: ReturnType<typeof render>;
    await act(async () => {
      view = render(warned("/old"));
    });
    await act(async () => handlers.onIndexWarn(warnAt("/old/a")));
    expect(screen.getByText("/old/a")).toBeTruthy();

    await act(async () => view.rerender(warned("/new")));
    expect(screen.getByText("警告なし")).toBeTruthy();

    await act(async () => handlers.onIndexWarn(warnAt("/new/b")));
    expect(screen.getByText("/new/b")).toBeTruthy();
  });
});

describe("索引を開く合図", () => {
  test("ルートが無いうちは開かない", async () => {
    await act(async () => {
      render(app(null));
    });

    expect(openedRoots()).toEqual([]);
  });

  test("ルートが決まったら開く", async () => {
    await act(async () => {
      render(app("/ws"));
    });

    expect(openedRoots()).toEqual(["/ws"]);
  });

  test("前の open が終わっていれば、ルートが変わったときに開き直す", async () => {
    let view!: ReturnType<typeof render>;
    await act(async () => {
      view = render(app("/ws"));
    });

    await act(async () => {
      view.rerender(app("/other"));
    });

    expect(openedRoots()).toEqual(["/ws", "/other"]);
  });

  test("購読が張り終わるまで開かない", async () => {
    let letListenFinish!: (unlisten: () => void) => void;
    listenImpl = () => new Promise((resolve) => (letListenFinish = resolve));

    await act(async () => {
      render(app("/ws"));
    });
    expect(openedRoots()).toEqual([]);

    await act(async () => {
      letListenFinish(() => {});
    });
    expect(openedRoots()).toEqual(["/ws"]);
  });

  test("購読が張れなくても索引は開く", async () => {
    listenImpl = () => Promise.reject(new Error("listen failed"));

    await act(async () => {
      render(app("/ws"));
    });

    expect(openedRoots()).toEqual(["/ws"]);
  });

  test("unmount された回の購読が決着しても、生きている回の判定は立たない", async () => {
    let letSecondListenFinish!: (unlisten: () => void) => void;
    let attempt = 0;
    listenImpl = () => {
      attempt += 1;
      if (attempt === 1) return Promise.reject(new Error("listen failed"));
      return new Promise((resolve) => (letSecondListenFinish = resolve));
    };

    await act(async () => {
      render(
        <StrictMode>
          <PositionSearchProvider rootDir="/ws">
            <div />
          </PositionSearchProvider>
        </StrictMode>,
      );
    });
    expect(attempt).toBe(2);
    expect(openedRoots()).toEqual([]);

    await act(async () => {
      letSecondListenFinish(() => {});
    });
    expect(openedRoots()).toEqual(["/ws"]);
  });

  test("購読が張り終わる前に unmount されても、張り終わったら解除する", async () => {
    const unlisten = vi.fn();
    let settle!: () => void;
    listenImpl = () => new Promise((resolve) => (settle = () => resolve(unlisten)));
    let view!: ReturnType<typeof render>;
    await act(async () => {
      view = render(app("/kifu"));
    });

    view.unmount();
    expect(unlisten).not.toHaveBeenCalled();
    await act(async () => settle());

    expect(unlisten).toHaveBeenCalledTimes(1);
  });

  test("unmount されたら購読を解除する", async () => {
    const unlisten = vi.fn();
    listenImpl = () => Promise.resolve(unlisten);
    let view!: ReturnType<typeof render>;
    await act(async () => {
      view = render(app("/kifu"));
    });

    view.unmount();

    expect(unlisten).toHaveBeenCalledTimes(1);
  });

  test("同じルートのまま描き直しても開き直さない", async () => {
    let view!: ReturnType<typeof render>;
    await act(async () => {
      view = render(app("/ws"));
    });

    await act(async () => {
      view.rerender(app("/ws"));
    });

    expect(openedRoots()).toEqual(["/ws"]);
  });
});
