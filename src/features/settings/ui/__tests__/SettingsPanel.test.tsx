// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";

const world = vi.hoisted(() => ({
  tab: undefined as string | undefined,
  needs: new Set<"workspace" | "engine" | "display">(),
  updateParams: vi.fn(),
}));

vi.mock("@/shared/lib/router/useURLParams", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/shared/lib/router/useURLParams")>();
  return {
    ...actual,
    useURLParams: () =>
      ({
        params: { tab: world.tab },
        updateParams: world.updateParams,
      }) as unknown as ReturnType<typeof actual.useURLParams>,
  } satisfies typeof import("@/shared/lib/router/useURLParams");
});

vi.mock(
  "@/features/settings/ui/tabs/WorkspaceTab",
  () =>
    ({
      default: () => <p>中身:workspace</p>,
    }) satisfies typeof import("@/features/settings/ui/tabs/WorkspaceTab"),
);
vi.mock(
  "@/features/settings/ui/tabs/EngineTab",
  () =>
    ({
      default: () => <p>中身:engine</p>,
    }) satisfies typeof import("@/features/settings/ui/tabs/EngineTab"),
);
vi.mock(
  "@/features/settings/ui/tabs/DisplayTab",
  () =>
    ({
      default: () => <p>中身:display</p>,
    }) satisfies typeof import("@/features/settings/ui/tabs/DisplayTab"),
);

vi.mock(
  "@/features/settings/ui/keybindings-tab/KeybindingsTab",
  () =>
    ({
      default: () => <p>中身:keybindings</p>,
    }) satisfies typeof import("@/features/settings/ui/keybindings-tab/KeybindingsTab"),
);
vi.mock(
  "@/features/settings/ui/update-tab/AppUpdateSection",
  () =>
    ({
      default: () => <p>中身:update</p>,
    }) satisfies typeof import("@/features/settings/ui/update-tab/AppUpdateSection"),
);
vi.mock("@/features/settings/model/useSetupNeeds", () => {
  const mocked = { useSetupNeeds: () => world.needs };
  return mocked satisfies typeof import("@/features/settings/model/useSetupNeeds");
});

const { default: SettingsPanel } = await import("@/features/settings/ui/SettingsPanel");
const { SettingsLeaveProvider } = await import("@/features/settings/ui/SettingsLeaveProvider");
const { useUnsavedPreset } = await import("@/features/settings/model/settingsLeave");

const tabButton = (name: RegExp) => screen.getByRole("button", { name });

beforeEach(() => {
  world.tab = undefined;
  world.needs = new Set();
  world.updateParams.mockReset();
});

afterEach(cleanup);

describe("設定のパネル", () => {
  test.each([
    ["workspace", "中身:workspace"],
    ["engine", "中身:engine"],
    ["display", "中身:display"],
    ["keybindings", "中身:keybindings"],
    ["update", "中身:update"],
  ])("`tab=%s` の中身を出す", (tab, text) => {
    world.tab = tab;
    render(<SettingsPanel onClose={() => {}} />);

    expect(screen.getByText(text)).toBeTruthy();
  });

  test.each([undefined, "create", "toString", "aiLibrary"])(
    "知らない綴り %s は既定のタブへ落ちる",
    (tab) => {
      world.tab = tab;
      render(<SettingsPanel onClose={() => {}} />);

      expect(screen.getByText("中身:engine")).toBeTruthy();
    },
  );

  test("タブを押すと履歴を積まずに URL を書き換える", () => {
    render(<SettingsPanel onClose={() => {}} />);

    fireEvent.click(tabButton(/^表示/));

    expect(world.updateParams).toHaveBeenCalledWith({ tab: "display" }, { replace: true });
  });

  test("いまのタブだけを印す", () => {
    world.tab = "engine";
    render(<SettingsPanel onClose={() => {}} />);

    expect(tabButton(/^エンジン/).getAttribute("aria-current")).toBe("page");
    expect(tabButton(/^表示/).getAttribute("aria-current")).toBeNull();
    expect(tabButton(/^エンジン/).hasAttribute("data-initial-focus")).toBe(true);
    expect(tabButton(/^表示/).hasAttribute("data-initial-focus")).toBe(false);
    expect(tabButton(/^エンジン/).className).toContain("stab--active");
    expect(tabButton(/^表示/).className).not.toContain("stab--active");
  });

  test("設定が要るタブにだけ、名前の右に記号を付ける", () => {
    world.needs = new Set(["engine"]);
    render(<SettingsPanel onClose={() => {}} />);

    const nav = screen.getByRole("navigation", { name: "設定のタブ" });
    expect([...nav.querySelectorAll("button")].map((b) => b.textContent)).toEqual([
      "エンジン",
      "表示",
      "キーの割り当て",
      "ワークスペース",
      "アプリの更新",
    ]);
    expect(screen.getAllByRole("img", { name: "設定が要ります" })).toHaveLength(1);
    expect(tabButton(/^エンジン/).querySelector('[role="img"]')).not.toBeNull();
  });

  test("要らなければ何も付けない", () => {
    render(<SettingsPanel onClose={() => {}} />);

    expect(screen.queryByRole("img", { name: "設定が要ります" })).toBeNull();
  });

  test("いまのタブを、送り方の目印に出す", () => {
    world.tab = "engine";
    const { container } = render(<SettingsPanel onClose={() => {}} />);

    expect(container.querySelector<HTMLElement>(".settings__main")?.dataset.tab).toBe("engine");
  });

  test("「作業画面に戻る」で閉じる", () => {
    const onClose = vi.fn();
    render(<SettingsPanel onClose={onClose} />);

    fireEvent.click(screen.getByRole("button", { name: "作業画面に戻る" }));

    expect(onClose).toHaveBeenCalledTimes(1);
  });

  test("保存していない変更がある間は、確認で選択するまでタブを切り替えない", () => {
    world.tab = "engine";
    function Unsaved() {
      useUnsavedPreset("研究用");
      return null;
    }
    render(
      <SettingsLeaveProvider>
        <Unsaved />
        <SettingsPanel onClose={() => {}} />
      </SettingsLeaveProvider>,
    );

    fireEvent.click(tabButton(/^表示/));
    expect(world.updateParams).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "編集に戻る" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(world.updateParams).not.toHaveBeenCalled();

    fireEvent.click(tabButton(/^表示/));
    fireEvent.click(screen.getByRole("button", { name: "保存しないで続ける" }));
    expect(world.updateParams).toHaveBeenCalledWith({ tab: "display" }, { replace: true });
  });
});
