// @vitest-environment happy-dom
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { NotificationProvider } from "@/shared/lib/notification/provider";
import { useNotifications } from "@/shared/lib/notification/useNotifications";
import { trackFileWrite, useUnsavedInput } from "@/shared/lib/pendingWork";

/**
 * ウィンドウを閉じる要求を受けたとき、書き込み中なら閉じずに伝え、保存していない入力があれば聞く。
 * 閉じる要求そのものは Tauri が送るので、受け手を捕まえて直に呼ぶ
 */
const window = vi.hoisted(() => ({
  keepOpen: null as (() => boolean) | null,
  destroyed: 0,
  destroyFails: false,
}));

vi.mock(
  "@/shared/api/window/appWindow",
  () =>
    ({
      minimizeWindow: async () => {},
      toggleMaximizeWindow: async () => {},
      closeWindow: async () => {},
      onWindowCloseRequested: async (keepOpen: () => boolean) => {
        window.keepOpen = keepOpen;
        return () => {
          window.keepOpen = null;
        };
      },
      destroyWindow: async () => {
        if (window.destroyFails) throw new Error("denied");
        window.destroyed += 1;
      },
      watchMaximized: async () => () => {},
    }) satisfies typeof import("@/shared/api/window/appWindow"),
);

const { CloseGuard } = await import("@/features/app-window/ui/CloseGuard");

beforeEach(() => {
  window.keepOpen = null;
  window.destroyed = 0;
  window.destroyFails = false;
});
afterEach(cleanup);

function Notices() {
  const { notifications } = useNotifications();
  return <output data-testid="notices">{notifications.map((n) => n.title).join("|")}</output>;
}

function Input({ name }: { name: string | null }) {
  useUnsavedInput(name);
  return null;
}

async function mount(unsaved: string | null = null) {
  const view = render(
    <NotificationProvider>
      <Notices />
      <Input name={unsaved} />
      <CloseGuard />
    </NotificationProvider>,
  );
  await act(async () => {});
  return view;
}

/** 閉じる要求を送る。返り値は「閉じないか」 */
function requestClose(): Promise<boolean> {
  return act(async () => window.keepOpen!());
}

describe("ウィンドウを閉じる要求", () => {
  test("書き込みも保存していない入力も無ければ、そのまま閉じる", async () => {
    await mount();

    expect(await requestClose()).toBe(false);
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  test("書き込み中なら閉じず、終わってから閉じ直すよう伝える", async () => {
    await mount("貼った棋譜");
    let finish = () => {};
    const write = trackFileWrite(new Promise<void>((resolve) => (finish = resolve)));

    expect(await requestClose()).toBe(true);
    expect(screen.getByTestId("notices").textContent).toContain(
      "ファイルへの書き込みが終わるまで閉じません",
    );
    // 書き込みを先に見る。捨てるかは書き終えてから聞く
    expect(screen.queryByRole("dialog")).toBeNull();

    await act(async () => {
      finish();
      await write;
    });
    expect(await requestClose()).toBe(true);
    expect(screen.getByRole("dialog").textContent).toContain("貼った棋譜は保存されていません。");
  });

  test("保存していない入力があれば閉じずに聞き、「閉じる」で閉じる", async () => {
    await mount("プリセット「A」の変更");

    expect(await requestClose()).toBe(true);
    expect(screen.getByRole("dialog").textContent).toContain(
      "プリセット「A」の変更は保存されていません。",
    );

    await act(async () => {
      screen.getByRole("button", { name: "閉じる" }).click();
    });
    expect(window.destroyed).toBe(1);
  });

  test("「閉じない」なら閉じず、次の要求でまた聞く", async () => {
    await mount("組んだ局面");

    await requestClose();
    await act(async () => {
      screen.getByRole("button", { name: "閉じない" }).click();
    });
    expect(window.destroyed).toBe(0);
    expect(screen.queryByRole("dialog")).toBeNull();

    expect(await requestClose()).toBe(true);
    expect(screen.getByRole("dialog")).not.toBeNull();
  });

  test("聞いている間の要求では、閉じずに確認を重ねない", async () => {
    await mount("組んだ局面");

    await requestClose();
    expect(await requestClose()).toBe(true);
    expect(screen.getAllByRole("dialog")).toHaveLength(1);
  });

  test("聞いている間に書き込みが始まったら、「閉じる」でも閉じずに伝える", async () => {
    await mount("組んだ局面");
    await requestClose();
    let finish = () => {};
    const write = trackFileWrite(new Promise<void>((resolve) => (finish = resolve)));

    await act(async () => {
      screen.getByRole("button", { name: "閉じる" }).click();
    });

    expect(window.destroyed).toBe(0);
    expect(screen.getByTestId("notices").textContent).toContain(
      "ファイルへの書き込みが終わるまで閉じません",
    );
    // もう待つよう伝えたので、次の要求では途中で閉じてよいかを聞く
    expect(await requestClose()).toBe(true);
    expect(screen.getByRole("dialog").textContent).toContain(
      "ファイルへの書き込みが終わっていません。",
    );
    await act(async () => {
      finish();
      await write;
    });
  });

  test("待つよう伝えた後も書き込みが終わらなければ、途中で閉じてよいかを聞き、「閉じる」で閉じる", async () => {
    await mount("組んだ局面");
    // 返ってこない書き込み。後のテストへ数えを残さないよう、最後に返す
    let finish = () => {};
    const write = trackFileWrite(new Promise<void>((resolve) => (finish = resolve)));

    expect(await requestClose()).toBe(true);
    expect(screen.queryByRole("dialog")).toBeNull();

    expect(await requestClose()).toBe(true);
    const dialog = screen.getByRole("dialog").textContent;
    expect(dialog).toContain("ファイルへの書き込みが終わっていません。");
    expect(dialog).toContain("組んだ局面も失われます。");

    await act(async () => {
      screen.getByRole("button", { name: "閉じる" }).click();
    });
    expect(window.destroyed).toBe(1);
    finish();
    await write;
  });

  test("待つよう伝えた書き込みが終わった後の、別の書き込みでは、また待つよう伝える", async () => {
    await mount();
    let finishA = () => {};
    const a = trackFileWrite(new Promise<void>((resolve) => (finishA = resolve)));
    await requestClose();
    await act(async () => {
      finishA();
      await a;
    });

    let finishB = () => {};
    const b = trackFileWrite(new Promise<void>((resolve) => (finishB = resolve)));
    expect(await requestClose()).toBe(true);

    expect(screen.queryByRole("dialog")).toBeNull();
    await act(async () => {
      finishB();
      await b;
    });
  });

  test("閉じられなかったら、そう伝える", async () => {
    await mount("組んだ局面");
    window.destroyFails = true;
    vi.spyOn(console, "error").mockImplementation(() => {});

    await requestClose();
    await act(async () => {
      screen.getByRole("button", { name: "閉じる" }).click();
    });

    expect(screen.getByTestId("notices").textContent).toContain("ウィンドウを閉じられませんでした");
  });

  test("外れたら受け手も外す", async () => {
    const view = await mount();
    view.unmount();
    await act(async () => {});
    expect(window.keepOpen).toBeNull();
  });
});
