// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { adoptKeybindingsFile, forgetKeybindingsFile } from "@/entities/keybinding";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router";
import { TitleBarSlotContext } from "@/shared/ui/titleBarSlot";
import type { HeaderCenterInfo } from "@/widgets/app-layout-header/model/useHeaderCenterInfo";
import { useKeybindingReceiver } from "@/entities/keybinding";

beforeEach(() => {
  adoptKeybindingsFile({ stage: "missing" });
});
afterEach(() => {
  forgetKeybindingsFile();
  session.current = { kind: "idle", eventsUnavailable: null };
});

const info = vi.hoisted(() => ({ current: null as unknown as HeaderCenterInfo }));

vi.mock("@/widgets/app-layout-header/model/useHeaderCenterInfo", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("@/widgets/app-layout-header/model/useHeaderCenterInfo")>();
  const mocked = { ...actual, useHeaderCenterInfo: () => info.current };
  return mocked satisfies typeof import("@/widgets/app-layout-header/model/useHeaderCenterInfo");
});

const session = vi.hoisted(() => ({
  current: { kind: "idle", eventsUnavailable: null } as unknown,
}));

vi.mock("@/entities/game-session", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/entities/game-session")>();
  const mocked = {
    ...actual,
    useGameSession: (() => ({
      view: session.current,
    })) as unknown as typeof actual.useGameSession,
  };
  return mocked satisfies typeof import("@/entities/game-session");
});

const openOfficialSite = vi.hoisted(() => vi.fn());

vi.mock("@/features/settings/model/useOpenOfficialSite", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("@/features/settings/model/useOpenOfficialSite")>();
  const mocked = { ...actual, useOpenOfficialSite: () => openOfficialSite };
  return mocked satisfies typeof import("@/features/settings/model/useOpenOfficialSite");
});

const updateAppMenu = vi.hoisted(() =>
  vi.fn<typeof import("@/entities/keybinding/api/appMenu").updateAppMenu>(async () => {}),
);

vi.mock("@/entities/keybinding/api/appMenu", () => {
  const mocked = {
    updateAppMenu,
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
  fileLabel: "棋譜を選択していません",
  fileTitle: "棋譜を選択していません",
  tooltip: "棋譜を選択していません",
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

  test("設定のボタンは設定のワークスペースのタブを開く", () => {
    mount(LOADED);

    fireEvent.click(screen.getByRole("button", { name: "設定" }));

    const params = new URLSearchParams(location.search);
    expect(params.get("modal")).toBe("settings");
    expect(params.get("tab")).toBe("workspace");
  });

  test("設定の説明に設定のキーを出し、キーの無い対局には説明を出さない（AC-K35）", () => {
    mount(LOADED);

    expect(screen.getByRole("button", { name: "設定" }).title).toBe("設定（Ctrl+,）");
    expect(screen.getByRole("button", { name: "対局を始める" }).title).toBe("");
  });

  test("キーを割り当てた操作は、説明にキーを出す", () => {
    adoptKeybindingsFile({
      stage: "read",
      version: 1,
      entries: [
        { command: "sidebar.toggle", key: "alt+1" },
        { command: "game.start", key: "alt+2" },
        { command: "guide.open", key: "alt+3" },
      ],
    });
    mount(LOADED);

    const titleOf = (name: string) => screen.getByRole("button", { name }).title;
    expect(titleOf("サイドバーを閉じる")).toBe("サイドバーを閉じる（Alt+1）");
    expect(titleOf("対局を始める")).toBe("対局を始める（Alt+2）");
    expect(titleOf("ガイド")).toBe("公式サイトの使い方ガイドをブラウザで開く（Alt+3）");
  });

  test("ガイドの説明は、キーがなくても出す", () => {
    adoptKeybindingsFile({
      stage: "read",
      version: 1,
      entries: [{ command: "-guide.open", key: "f1" }],
    });
    mount(LOADED);

    expect(screen.getByRole("button", { name: "ガイド" }).title).toContain(
      "公式サイトの使い方ガイドをブラウザで開く",
    );
  });

  test("サイドバーのボタンは、開いている間と閉じている間で、別の記号を出す", () => {
    mount(LOADED, true);
    const opened = screen.getByRole("button", { name: "サイドバーを閉じる" }).innerHTML;
    cleanup();
    mount(LOADED, false);

    expect(screen.getByRole("button", { name: "サイドバーを開く" }).innerHTML).not.toBe(opened);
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

  test.each([
    [true, "サイドバーを非表示"],
    [false, "サイドバーを表示"],
  ])("メニューの項目の文言は、実行した後の状態を示す（開いている: %s）", async (isOpen, text) => {
    updateAppMenu.mockClear();
    mountWithKeys(isOpen);

    const sentTexts = () =>
      updateAppMenu.mock.calls.map(
        ([items]) => items.find((item) => item.id === "sidebar.toggle")?.text,
      );
    await vi.waitFor(() => expect(sentTexts()).toContain(text));
  });

  test("棋譜の情報を編集に割り当てたキーで、そのダイアログを開く（AC-M3）", () => {
    adoptKeybindingsFile({
      stage: "read",
      version: 1,
      entries: [{ command: "kifuHeader.open", key: "mod+i" }],
    });
    mountWithKeys();

    expect(screen.getByRole("button", { name: "棋譜の情報" }).title).toBe("棋譜の情報（⌘I）");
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

  test("課題局面に割り当てたキーで、課題局面のモーダルを開く", () => {
    adoptKeybindingsFile({
      stage: "read",
      version: 1,
      entries: [{ command: "studyPositions.open", key: "mod+j" }],
    });
    mountWithKeys();

    fireEvent.keyDown(document.body, { key: "j", code: "KeyJ", metaKey: true });

    expect(new URLSearchParams(location.search).get("modal")).toBe("study-positions");
  });

  test("対局中は、割り当てたキーでも開かない", () => {
    adoptKeybindingsFile({
      stage: "read",
      version: 1,
      entries: [{ command: "game.start", key: "mod+g" }],
    });
    session.current = { kind: "live" };
    mountWithKeys();

    fireEvent.keyDown(document.body, { key: "g", code: "KeyG", metaKey: true });

    expect(new URLSearchParams(location.search).get("modal")).toBeNull();
  });

  test("操作「対局を始める」に割り当てたキーで、同じパネルを開く（AC-P1）", () => {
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

    const button = screen.getByRole("button", { name: "棋譜の情報" });
    fireEvent.click(button);

    expect(new URLSearchParams(location.search).get("modal")).toBe("kifu-header");
  });

  test("棋譜を開いていなければ、ボタンを出さない（AC-M2）", () => {
    mount(EMPTY);

    expect(screen.queryByRole("button", { name: "棋譜の情報" })).toBeNull();
  });
});

describe("対局の入口", () => {
  test("「対局を始める」で、開始のパネルを開く。棋譜を開いていなくても出す（AC-P1）", () => {
    mount(EMPTY);

    const button = screen.getByRole("button", { name: "対局を始める" });
    fireEvent.click(button);

    expect(new URLSearchParams(location.search).get("modal")).toBe("game-start");
  });
});

describe("対局中", () => {
  test.each(["starting", "live"])(
    "%s の間は「対局を始める」を押せない。理由を説明に出す",
    (kind) => {
      session.current = { kind };
      mount(LOADED);

      const button = screen.getByRole<HTMLButtonElement>("button", { name: "対局を始める" });
      expect(button.disabled).toBe(true);
      expect(button.title).toBe("対局中です。終局してから、次の対局を始めてください");
    },
  );
});

describe("開いている棋譜", () => {
  test("名前を出し、パスと1行の説明は題にだけ出す", () => {
    const { text } = mount(LOADED);

    expect(screen.getByTitle("/ws/a.kif").textContent).toBe("a");
    expect(screen.getByTitle(LOADED.tooltip)).toBeTruthy();
    expect(text()).not.toContain("先手A");
  });

  test("棋譜が無ければ棋譜を選択していませんとだけ出す", () => {
    mount(EMPTY);

    const name = screen.getByText("棋譜を選択していません");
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
