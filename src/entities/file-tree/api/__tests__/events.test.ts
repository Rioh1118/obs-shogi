import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * ツリーを取り直すきっかけは2つ。監視の合図と、ウィンドウにフォーカスが戻ったとき。
 * フォーカスは監視が止まっているときの保険なので、外れたときに取り直しても意味が無い。
 * 3つ目は監視の具合が変わった合図で、取り直しではなく監視に聞き直すきっかけ。
 */

type Handler = (event: { payload: unknown }) => void;
const listened = new Map<string, Handler>();
let onFocus: Handler | null = null;
const unlisten = vi.fn();

vi.mock("@tauri-apps/api/event", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@tauri-apps/api/event")>();
  const mocked = {
    ...actual,
    listen: (async (name: string, handler: Handler) => {
      listened.set(name, handler);
      return unlisten;
    }) as unknown as typeof actual.listen,
  };
  return mocked satisfies typeof import("@tauri-apps/api/event");
});

vi.mock("@tauri-apps/api/window", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@tauri-apps/api/window")>();
  const mocked = {
    ...actual,
    getCurrentWindow: (() => ({
      onFocusChanged: async (handler: Handler) => {
        onFocus = handler;
        return unlisten;
      },
    })) as unknown as typeof actual.getCurrentWindow,
  };
  return mocked satisfies typeof import("@tauri-apps/api/window");
});

const { listenWorkspaceChanges } = await import("@/entities/file-tree/api/events");

beforeEach(() => {
  listened.clear();
  onFocus = null;
  unlisten.mockClear();
});

describe("listenWorkspaceChanges", () => {
  it("監視の合図で取り直す", async () => {
    const onChange = vi.fn();
    const onFocusBack = vi.fn();
    await listenWorkspaceChanges(onChange, onFocusBack, vi.fn());

    listened.get("workspace-changed")!({ payload: null });

    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onFocusBack).not.toHaveBeenCalled();
  });

  it("フォーカスが戻ったときだけ知らせ、外れたときは知らせない", async () => {
    const onChange = vi.fn();
    const onFocusBack = vi.fn();
    await listenWorkspaceChanges(onChange, onFocusBack, vi.fn());

    onFocus!({ payload: false });
    expect(onFocusBack).not.toHaveBeenCalled();
    onFocus!({ payload: true });
    expect(onFocusBack).toHaveBeenCalledTimes(1);
    expect(onChange).not.toHaveBeenCalled();
  });

  it("監視の具合が変わった合図は、取り直しと分けて知らせる", async () => {
    const onChange = vi.fn();
    const onWatchChange = vi.fn();
    await listenWorkspaceChanges(onChange, vi.fn(), onWatchChange);

    listened.get("workspace-watch-changed")!({ payload: null });

    expect(onWatchChange).toHaveBeenCalledTimes(1);
    expect(onChange).not.toHaveBeenCalled();
  });

  it("解除で全部を外す", async () => {
    const stop = await listenWorkspaceChanges(vi.fn(), vi.fn(), vi.fn());
    stop();
    expect(unlisten).toHaveBeenCalledTimes(3);
  });
});
