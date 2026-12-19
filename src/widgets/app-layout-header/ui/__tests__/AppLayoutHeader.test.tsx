// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { adoptKeybindingsFile, forgetKeybindingsFile } from "@/entities/keybinding";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router";
import { TitleBarSlotContext } from "@/shared/ui/titleBarSlot";
import type { HeaderCenterInfo } from "@/widgets/app-layout-header/lib/useHeaderCenterInfo";
import { useKeybindingReceiver } from "@/entities/keybinding";

// 割り当てを読み終えるまでは受けない（受けない条件2）。ファイルが無いときと同じ、既定の割り当てで受ける
beforeEach(() => {
  adoptKeybindingsFile({ stage: "missing" });
});
afterEach(() => {
  forgetKeybindingsFile();
});

/**
 * ヘッダの押下と、開いている棋譜の表示。
 *
 * 押下は URL を書き換えてモーダルを開くので、行き先の綴りを固定する。
 * 綴りがずれると、押しても何も開かない画面になる。
 */

const info = vi.hoisted(() => ({ current: null as unknown as HeaderCenterInfo }));

vi.mock("@/widgets/app-layout-header/lib/useHeaderCenterInfo", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("@/widgets/app-layout-header/lib/useHeaderCenterInfo")>();
  const mocked = { ...actual, useHeaderCenterInfo: () => info.current };
  return mocked satisfies typeof import("@/widgets/app-layout-header/lib/useHeaderCenterInfo");
});

const openOfficialSite = vi.hoisted(() => vi.fn());

// 開いた先はブラウザなので、ここでは渡した鍵だけを見る。開く側は `officialSite.test.ts`
vi.mock("@/features/settings/model/useOpenOfficialSite", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("@/features/settings/model/useOpenOfficialSite")>();
  const mocked = { ...actual, useOpenOfficialSite: () => openOfficialSite };
  return mocked satisfies typeof import("@/features/settings/model/useOpenOfficialSite");
});

// macOS のメニューへの線。ここではメニューを見ない（`entities/keybinding/model/__tests__/appMenu.test.tsx`）
vi.mock("@/entities/keybinding/api/appMenu", () => {
  const mocked = {
    updateAppMenu: async () => {},
    listenAppMenuCommand: async () => () => {},
  };
  return mocked satisfies typeof import("@/entities/keybinding/api/appMenu");
});

const { default: AppLayoutHeader } = await import("@/widgets/app-layout-header/ui/AppLayoutHeader");

const LOADED: HeaderCenterInfo = {
  hasKifu: true,
  fileLabel: "a",
  fileTitle: "/ws/a.kif",
  tooltip: "a — 先手 先手A / 後手 （不明） — 後手番 3/10",
};

const EMPTY: HeaderCenterInfo = {
  hasKifu: false,
  fileLabel: "ファイル未選択",
  fileTitle: "ファイル未選択",
  tooltip: "ファイル未選択",
};

const location = { search: "" };

function LocationProbe() {
  location.search = useLocation().search;
  return null;
}

function mount(next: HeaderCenterInfo, isSidebarOpen = true) {
  info.current = next;
  const toggleSidebar = vi.fn();
  const view = render(
    <MemoryRouter initialEntries={["/app"]}>
      <AppLayoutHeader toggleSidebar={toggleSidebar} isSidebarOpen={isSidebarOpen} />
      <LocationProbe />
    </MemoryRouter>,
  );
  return { toggleSidebar, text: () => view.container.textContent ?? "" };
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("ヘッダの押下", () => {
  test("サイドバーの開閉は、いまの向きと逆の題を出して呼び出し側へ渡す", () => {
    const { toggleSidebar } = mount(LOADED, true);

    fireEvent.click(screen.getByTitle("サイドバーを閉じる"));
    expect(toggleSidebar).toHaveBeenCalledTimes(1);

    cleanup();
    mount(LOADED, false);
    expect(screen.getByTitle("サイドバーを開く")).toBeTruthy();
  });

  test("課題局面のボタンは課題局面のモーダルを開く", () => {
    mount(LOADED);

    fireEvent.click(screen.getByRole("button", { name: "課題局面" }));

    expect(new URLSearchParams(location.search).get("modal")).toBe("study-positions");
  });

  test("設定のボタンは設定のワークスペースのタブを開く", () => {
    mount(LOADED);

    fireEvent.click(screen.getByRole("button", { name: "設定" }));

    const params = new URLSearchParams(location.search);
    expect(params.get("modal")).toBe("settings");
    expect(params.get("tab")).toBe("workspace");
  });

  test("設定の説明に設定のキーを出し、キーの無い課題局面には説明を出さない（AC-K35）", () => {
    mount(LOADED);

    expect(screen.getByRole("button", { name: "設定" }).title).toBe("設定（Ctrl+,）");
    expect(screen.getByRole("button", { name: "課題局面" }).title).toBe("");
  });

  test("ガイドのボタンは公式サイトのガイドの一覧を開き、モーダルは開かない", () => {
    openOfficialSite.mockClear();
    mount(LOADED);

    fireEvent.click(screen.getByRole("button", { name: "ガイド" }));

    expect(openOfficialSite).toHaveBeenCalledWith("guide");
    expect(new URLSearchParams(location.search).get("modal")).toBeNull();
  });
});

describe("ボタンと同じ働きのキー（macOS）", () => {
  function Receiver() {
    useKeybindingReceiver();
    return null;
  }

  function mountWithKeys(isSidebarOpen = true) {
    vi.spyOn(navigator, "userAgent", "get").mockReturnValue("Mozilla/5.0 (Macintosh)");
    info.current = LOADED;
    const toggleSidebar = vi.fn();
    render(
      <MemoryRouter initialEntries={["/app"]}>
        <Receiver />
        <AppLayoutHeader toggleSidebar={toggleSidebar} isSidebarOpen={isSidebarOpen} />
        <LocationProbe />
      </MemoryRouter>,
    );
    return { toggleSidebar };
  }

  test("⌘, は設定のワークスペースのタブを開く（AC-K11）", () => {
    mountWithKeys();

    fireEvent.keyDown(document.body, { key: ",", code: "Comma", metaKey: true });

    const params = new URLSearchParams(location.search);
    expect(params.get("modal")).toBe("settings");
    expect(params.get("tab")).toBe("workspace");
  });

  test("⌃⌘S はサイドバーを開閉する（AC-K15）", () => {
    const { toggleSidebar } = mountWithKeys();

    fireEvent.keyDown(document.body, { key: "s", code: "KeyS", metaKey: true, ctrlKey: true });

    expect(toggleSidebar).toHaveBeenCalledTimes(1);
  });

  test("棋譜の情報を編集に割り当てたキーで、そのダイアログを開く（AC-M3）", () => {
    adoptKeybindingsFile({
      stage: "read",
      version: 1,
      entries: [{ command: "kifuHeader.open", key: "mod+i" }],
    });
    mountWithKeys();

    expect(screen.getByRole("button", { name: "棋譜の情報を編集" }).title).toBe(
      "棋譜の情報を編集（⌘I）",
    );
    fireEvent.keyDown(document.body, { key: "i", code: "KeyI", metaKey: true });

    expect(new URLSearchParams(location.search).get("modal")).toBe("kifu-header");
  });

  test("棋譜を開いていなければ、割り当てたキーでも開かない（AC-M2）", () => {
    adoptKeybindingsFile({
      stage: "read",
      version: 1,
      entries: [{ command: "kifuHeader.open", key: "mod+i" }],
    });
    mountWithKeys();
    cleanup();
    info.current = EMPTY;
    render(
      <MemoryRouter initialEntries={["/app"]}>
        <Receiver />
        <AppLayoutHeader toggleSidebar={vi.fn()} isSidebarOpen />
        <LocationProbe />
      </MemoryRouter>,
    );

    fireEvent.keyDown(document.body, { key: "i", code: "KeyI", metaKey: true });

    expect(new URLSearchParams(location.search).get("modal")).toBeNull();
  });
  test("操作「対局を始める」に割り当てたキーで、同じダイアログを開く（AC-P1）", () => {
    adoptKeybindingsFile({
      stage: "read",
      version: 1,
      entries: [{ command: "game.start", key: "mod+g" }],
    });
    mountWithKeys();

    expect(screen.getByRole("button", { name: "対局を始める" }).title).toBe("対局を始める（⌘G）");
    fireEvent.keyDown(document.body, { key: "g", code: "KeyG", metaKey: true });

    expect(new URLSearchParams(location.search).get("modal")).toBe("game-start");
  });
});

describe("棋譜の情報の入口", () => {
  test("ファイル名の右のボタンで、棋譜の情報のダイアログを開く（AC-M1）", () => {
    mount(LOADED);

    const button = screen.getByRole("button", { name: "棋譜の情報を編集" });
    expect(button.title).toBe("棋譜の情報を編集");
    fireEvent.click(button);

    expect(new URLSearchParams(location.search).get("modal")).toBe("kifu-header");
  });

  test("棋譜を開いていなければ、ボタンを出さない（AC-M2）", () => {
    mount(EMPTY);

    expect(screen.queryByRole("button", { name: "棋譜の情報を編集" })).toBeNull();
  });
});

describe("対局の入口", () => {
  test("記号のボタンで、開始のダイアログを開く。棋譜を開いていなくても出す（AC-P1）", () => {
    mount(EMPTY);

    const button = screen.getByRole("button", { name: "対局を始める" });
    expect(button.title).toBe("対局を始める");
    fireEvent.click(button);

    expect(new URLSearchParams(location.search).get("modal")).toBe("game-start");
  });
});

describe("開いている棋譜", () => {
  test("名前を出し、パスと1行の説明は題にだけ出す", () => {
    const { text } = mount(LOADED);

    expect(screen.getByTitle("/ws/a.kif").textContent).toBe("a");
    expect(screen.getByTitle(LOADED.tooltip)).toBeTruthy();
    expect(text()).not.toContain("先手A");
  });

  test("棋譜が無ければファイル未選択とだけ出す", () => {
    mount(EMPTY);

    const name = screen.getByText("ファイル未選択");
    expect(name.className).toContain("app-header__filename--none");
  });
});

describe("置き場所", () => {
  test("タイトルバーに入れ先があれば、その中へ描く", () => {
    info.current = LOADED;
    const slot = document.createElement("div");
    document.body.append(slot);
    const { container } = render(
      <MemoryRouter initialEntries={["/app"]}>
        <TitleBarSlotContext value={slot}>
          <AppLayoutHeader toggleSidebar={vi.fn()} isSidebarOpen />
        </TitleBarSlotContext>
      </MemoryRouter>,
    );

    expect(within(slot).getByRole("button", { name: "設定" })).toBeTruthy();
    expect(container.textContent).toBe("");
    slot.remove();
  });
});
