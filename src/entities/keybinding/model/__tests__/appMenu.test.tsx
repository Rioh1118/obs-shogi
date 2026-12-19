// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import {
  adoptKeybindingsFile,
  forgetKeybindingsFile,
} from "@/entities/keybinding/model/keybindingsStore";
import { act, cleanup, render } from "@testing-library/react";

import type { CommandItemState } from "@/entities/keybinding/api/appMenu";
import { useCommandHandlers } from "@/entities/keybinding/model/commandHandlers";
import { defaultKeybindingsFor } from "@/entities/keybinding/model/defaultKeybindings";
import { useKeybindingReceiver } from "@/entities/keybinding/model/useKeybindingReceiver";

// 割り当てを読み終えるまでは受けない（受けない条件2）。ファイルが無いときと同じ、既定の割り当てで受ける
beforeEach(() => {
  adoptKeybindingsFile({ stage: "missing" });
});
afterEach(() => {
  forgetKeybindingsFile();
});

/**
 * macOS のメニューの操作の項目を、ページの操作に繋ぐ（仕様の「macOS のメニュー」、AC-K12、AC-K17）。
 *
 * Rust との線（`update_app_menu` とイベント）は差し替え、送った状態と、押したときに呼ぶ手を見る。
 */

const menu = vi.hoisted(() => ({
  sent: [] as CommandItemState[][],
  press: null as ((id: string) => void) | null,
}));

vi.mock("@/entities/keybinding/api/appMenu", () => {
  const mocked = {
    updateAppMenu: async (items: CommandItemState[]) => {
      menu.sent.push(items);
    },
    listenAppMenuCommand: async (onCommand: (id: string) => void) => {
      menu.press = onCommand;
      return () => {
        menu.press = null;
      };
    },
  };
  return mocked satisfies typeof import("@/entities/keybinding/api/appMenu");
});

const { menuAccelerators } = await import("@/entities/keybinding/model/appMenu");

const openSettings = vi.fn();

function Page({
  modal = false,
  sidebarOpen = true,
  sameDom = false,
}: {
  modal?: boolean;
  sidebarOpen?: boolean;
  /** サイドバーの開閉を DOM に出さない */
  sameDom?: boolean;
}) {
  useKeybindingReceiver();
  useCommandHandlers("workspace", {
    "settings.open": { run: openSettings },
    "sidebar.toggle": {
      run: () => {},
      menuLabel: () => (sidebarOpen ? "サイドバーを非表示" : "サイドバーを表示"),
    },
  });
  if (modal) return <div role="dialog" aria-modal="true" />;
  return sameDom ? <div /> : <div className={String(sidebarOpen)} />;
}

const last = () => menu.sent[menu.sent.length - 1];
const item = (id: string) => last().find((state) => state.id === id)!;

/** DOM の変化から1フレーム後に送る */
async function nextFrame() {
  await act(() => new Promise((resolve) => requestAnimationFrame(resolve)));
}

beforeEach(() => {
  vi.spyOn(navigator, "userAgent", "get").mockReturnValue("Mozilla/5.0 (Macintosh)");
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  openSettings.mockClear();
  menu.sent = [];
  menu.press = null;
});

describe("項目の状態", () => {
  test("手があって受ける場所が効いていれば押せ、手の無い操作は灰色", async () => {
    render(<Page />);
    await nextFrame();

    expect(item("settings.open").enabled).toBe(true);
    expect(item("kifu.create").enabled).toBe(false);
  });

  test("モーダルが開くと、作業画面の操作の項目は灰色になる（AC-K12）", async () => {
    const view = render(<Page />);
    view.rerender(<Page modal />);
    await nextFrame();

    expect(item("settings.open").enabled).toBe(false);
  });

  test("サイドバーの項目の語は、手のいまの語", async () => {
    const view = render(<Page />);
    await nextFrame();
    expect(item("sidebar.toggle").text).toBe("サイドバーを非表示");

    view.rerender(<Page sidebarOpen={false} />);
    await nextFrame();
    expect(item("sidebar.toggle").text).toBe("サイドバーを表示");
  });

  test("DOM が変わらなくても、手が変われば送り直す", async () => {
    // 項目を押したときの更新は Tauri のイベントから来るので、React は手を置き直す effect を描いた後に回す。
    // DOM の変化だけを見ていると、閉じた後もサイドバーの項目が「サイドバーを非表示」のまま残る
    const view = render(<Page sameDom />);
    await nextFrame();
    view.rerender(<Page sameDom sidebarOpen={false} />);
    await nextFrame();

    expect(item("sidebar.toggle").text).toBe("サイドバーを表示");
  });

  test("変わらなければ送り直さない", async () => {
    const view = render(<Page />);
    await nextFrame();
    const count = menu.sent.length;

    view.rerender(<Page />);
    await nextFrame();
    expect(menu.sent.length).toBe(count);
  });

  test("ページが外れたら、全部を灰色にし、項目を受けるのをやめる", async () => {
    const view = render(<Page />);
    await nextFrame();
    view.unmount();
    await act(async () => {});

    expect(last().every((state) => !state.enabled)).toBe(true);
    expect(menu.press).toBeNull();
  });
});

describe("項目を押したとき", () => {
  test("キーを受けたときと同じ判定で手を呼ぶ", async () => {
    const view = render(<Page />);
    await act(async () => {});

    menu.press!("settings.open");
    expect(openSettings).toHaveBeenCalledTimes(1);

    view.rerender(<Page modal />);
    menu.press!("settings.open");
    expect(openSettings).toHaveBeenCalledTimes(1);
  });

  test("日本語の変換中は呼ばない", async () => {
    render(<Page />);
    await act(async () => {});

    act(() => {
      window.dispatchEvent(new CompositionEvent("compositionstart"));
    });
    menu.press!("settings.open");
    expect(openSettings).not.toHaveBeenCalled();
  });
});

describe("割り当てのファイル", () => {
  test("読み直して割り当てが変わると、DOM が変わらなくても右に出すキーを送り直す（AC-K35）", async () => {
    render(<Page sameDom />);
    await nextFrame();
    expect(item("fileSearch.open").accelerator).toBe("Command+KeyO");

    act(() => {
      adoptKeybindingsFile({
        stage: "read",
        version: 1,
        entries: [
          { command: "fileSearch.open", key: "space f f" },
          { command: "settings.open", key: "mod+;" },
          { command: "-kifu.create", key: "mod+n" },
        ],
      });
    });
    await nextFrame();

    // 並びの1つ目の Space F F は出せないので、次の ⌘O を出す
    expect(item("fileSearch.open").accelerator).toBe("Command+KeyO");
    expect(item("settings.open").accelerator).toBe("Command+Semicolon");
    expect(item("kifu.create").accelerator).toBeNull();
  });

  test("読み終えるまでは押せず、メニューが受けるキーだけを出す（受けない条件2）", async () => {
    forgetKeybindingsFile();
    render(<Page />);
    await nextFrame();

    expect(item("settings.open")).toMatchObject({ enabled: false, accelerator: null });
    expect(item("window.minimize").accelerator).toBe("Command+KeyM");
    menu.press!("settings.open");
    expect(openSettings).not.toHaveBeenCalled();

    act(() => {
      adoptKeybindingsFile({ stage: "missing" });
    });
    await nextFrame();
    expect(item("settings.open")).toMatchObject({ enabled: true, accelerator: "Command+Comma" });
  });
});

describe("右に出すキー（AC-K17）", () => {
  test("macOS の既定の割り当てから選ぶ。メニューが受けるキーはその項目に出し、ヘルプには出さない", () => {
    expect(menuAccelerators(defaultKeybindingsFor("macos"))).toEqual({
      "settings.open": "Command+Comma",
      "kifu.create": "Command+KeyN",
      "fileSearch.open": "Command+KeyO",
      "sidebar.toggle": "Control+Command+KeyS",
      "window.minimize": "Command+KeyM",
      "window.zoom": null,
      "guide.open": null,
    });
  });
});
