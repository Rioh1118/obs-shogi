// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";

import type { EngineFilesIndex } from "@/shared/api/wire.gen";
import type { EnginePreset, PresetId } from "@/entities/engine-presets";

const ENGINE_ROOT = "/Users/me/ai";

const scanEngineRoot = vi.fn<(root: string) => Promise<EngineFilesIndex>>();
const ensureEnginesDir = vi.fn<(root: string) => Promise<string>>();
const engineRootValue = { current: ENGINE_ROOT };

const PRESET: EnginePreset = {
  id: "p1" as PresetId,
  label: "テスト",
  profileName: "",
  enginePath: "",
  evalFilePath: "",
  bookEnabled: false,
  bookFilePath: null,
  options: {},
};

vi.mock("@/entities/app-config", () => ({
  useAppConfig: () => ({ config: { engine_root: engineRootValue.current } }),
}));

vi.mock("@/entities/engine-presets/model/useEnginePresets", () => ({
  useEnginePresets: () => ({
    state: { presets: [PRESET], writable: true },
    updatePreset: vi.fn(),
  }),
}));

vi.mock("@/entities/engine-files/api/engineFiles", () => ({
  scanEngineRoot: (root: string) => scanEngineRoot(root),
  ensureEnginesDir: (root: string) => ensureEnginesDir(root),
}));

const notify = vi.hoisted(() => vi.fn());
vi.mock("@/shared/lib/notification/useNotifications", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("@/shared/lib/notification/useNotifications")>();
  const mocked = {
    ...actual,
    useNotify: (() => ({
      notify,
      dismiss: vi.fn(),
      dismissByKey: vi.fn(),
    })) as typeof actual.useNotify,
  };
  return mocked satisfies typeof import("@/shared/lib/notification/useNotifications");
});

const { PresetEditPanel } =
  await import("@/features/settings/ui/engine-preset-dialog/PresetEditPanel");

function indexWithoutEngines(root: string): EngineFilesIndex {
  return {
    engine_root: root,
    engines_dir: { path: `${root}/engines`, exists: false, kind: "unknown" },
    engines: [],
    profiles: [],
  };
}

function band(): HTMLElement | undefined {
  return [...document.querySelectorAll<HTMLElement>(".presetDialog__hintWarn")].find((el) =>
    el.textContent?.includes("engines"),
  );
}

beforeEach(() => {
  scanEngineRoot.mockReset();
  ensureEnginesDir.mockReset().mockResolvedValue("");
  engineRootValue.current = ENGINE_ROOT;
});

afterEach(cleanup);

describe("プリセットを編集するパネルの、engines の状態の表示", () => {
  test("engines/ が無ければ、その場所を名乗って作成を出す", async () => {
    scanEngineRoot.mockResolvedValue(indexWithoutEngines(ENGINE_ROOT));
    render(<PresetEditPanel onEdit={() => {}} presetId={PRESET.id} onClose={() => {}} />);

    await waitFor(() => expect(band()).not.toBeUndefined(), { timeout: 5000 });
    expect(band()?.textContent).toContain(`${ENGINE_ROOT}/engines`);
    expect(screen.getByRole("button", { name: "フォルダを作成" })).toBeTruthy();
  }, 20000);

  function enabledRescans() {
    return screen
      .queryAllByRole("button", { name: "エンジンのフォルダをもう一度読み込む" })
      .filter((b) => !(b as HTMLButtonElement).disabled).length;
  }

  test("初回の走査が返らない間も、押せる探し直すが残る", async () => {
    scanEngineRoot.mockReturnValue(new Promise(() => {}));
    render(<PresetEditPanel onEdit={() => {}} presetId={PRESET.id} onClose={() => {}} />);

    await waitFor(() => expect(scanEngineRoot).toHaveBeenCalled(), { timeout: 5000 });
    expect(enabledRescans()).toBeGreaterThan(0);
  }, 20000);

  test("engines/ が在るルートの読み直しが返らない間も、押せる探し直すが残る", async () => {
    scanEngineRoot.mockResolvedValue({
      ...indexWithoutEngines(ENGINE_ROOT),
      engines_dir: { path: `${ENGINE_ROOT}/engines`, exists: true, kind: "dir" },
    });
    render(<PresetEditPanel onEdit={() => {}} presetId={PRESET.id} onClose={() => {}} />);
    await waitFor(() => expect(enabledRescans()).toBeGreaterThan(0), { timeout: 5000 });

    scanEngineRoot.mockReturnValue(new Promise(() => {}));
    fireEvent.click(
      screen.getAllByRole("button", { name: "エンジンのフォルダをもう一度読み込む" })[0],
    );

    await waitFor(() => expect(scanEngineRoot).toHaveBeenCalledTimes(2), { timeout: 5000 });
    expect(band()).toBeUndefined();
    expect(enabledRescans()).toBeGreaterThan(0);
  }, 20000);

  test("ルートを選び直したら、走査が返るまで帯を出さない", async () => {
    scanEngineRoot.mockResolvedValue(indexWithoutEngines(ENGINE_ROOT));
    const { rerender } = render(
      <PresetEditPanel onEdit={() => {}} presetId={PRESET.id} onClose={() => {}} />,
    );
    await waitFor(() => expect(band()).not.toBeUndefined(), { timeout: 5000 });

    scanEngineRoot.mockReturnValue(new Promise(() => {}));
    engineRootValue.current = "/Users/me/ai2";
    rerender(<PresetEditPanel onEdit={() => {}} presetId={PRESET.id} onClose={() => {}} />);

    expect(band()).toBeUndefined();
  }, 20000);

  test("作成の途中でルートを切り替えたら、前のルートの失敗を書かない", async () => {
    scanEngineRoot.mockResolvedValue(indexWithoutEngines(ENGINE_ROOT));
    const { rerender } = render(
      <PresetEditPanel onEdit={() => {}} presetId={PRESET.id} onClose={() => {}} />,
    );
    await waitFor(() => expect(band()).not.toBeUndefined(), { timeout: 5000 });

    let failEnsure!: (reason: string) => void;
    ensureEnginesDir.mockReturnValue(new Promise((_, reject) => (failEnsure = reject)));
    fireEvent.click(screen.getByRole("button", { name: "フォルダを作成" }));

    scanEngineRoot.mockResolvedValue(indexWithoutEngines("/Users/me/ai2"));
    engineRootValue.current = "/Users/me/ai2";
    rerender(<PresetEditPanel onEdit={() => {}} presetId={PRESET.id} onClose={() => {}} />);
    await waitFor(() => expect(scanEngineRoot).toHaveBeenCalledWith("/Users/me/ai2"), {
      timeout: 5000,
    });

    await act(async () => {
      failEnsure("engine_root does not exist");
    });

    expect(screen.queryByText(/engine_root does not exist/)).toBeNull();
  }, 20000);

  test("同じルートを読み直している間は、帯の作成だけ押せない", async () => {
    scanEngineRoot.mockResolvedValue(indexWithoutEngines(ENGINE_ROOT));
    render(<PresetEditPanel onEdit={() => {}} presetId={PRESET.id} onClose={() => {}} />);
    await waitFor(() => expect(band()).not.toBeUndefined(), { timeout: 5000 });

    scanEngineRoot.mockReturnValue(new Promise(() => {}));
    fireEvent.click(
      within(band() as HTMLElement).getByRole("button", {
        name: "エンジンのフォルダをもう一度読み込む",
      }),
    );

    await waitFor(
      () =>
        expect(
          (screen.getByRole("button", { name: "フォルダを作成" }) as HTMLButtonElement).disabled,
        ).toBe(true),
      { timeout: 5000 },
    );

    expect(
      (
        within(band() as HTMLElement).getByRole("button", {
          name: "エンジンのフォルダをもう一度読み込む",
        }) as HTMLButtonElement
      ).disabled,
    ).toBe(false);
  }, 20000);
});
