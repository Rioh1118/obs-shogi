// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";

import type { AiRootIndex } from "@/entities/ai-library/api/aiLibrary";
import type { EnginePreset, PresetId } from "@/entities/engine-presets";

/**
 * 帯（`engines` の状態）が、**いつの索引を映すか**。
 *
 * AI ルートは開いている間にも設定（エンジン管理タブの「エンジンのフォルダ」）から変わりうるので、走査の最中に画面が指すルートと
 * 索引のルートがずれる区間がある。ずれたまま帯を出すと、旧ルートの絶対パスを名指ししながら
 * 隣のボタンは新しいルートに対して働く——本文と動作の宛先が食い違う。
 */

const AI_ROOT = "/Users/me/ai";

const scanAiRoot = vi.fn<(root: string) => Promise<AiRootIndex>>();
const ensureEnginesDir = vi.fn<(root: string) => Promise<string>>();
const aiRootValue = { current: AI_ROOT };

const PRESET: EnginePreset = {
  id: "p1" as PresetId,
  label: "テスト",
  aiName: "",
  enginePath: "",
  evalFilePath: "",
  bookEnabled: false,
  bookFilePath: null,
  options: {},
};

// 差し替えるのは実体の側。barrel を差し替えると再 export の全部が消える
vi.mock("@/entities/app-config", () => ({
  useAppConfig: () => ({ config: { ai_root: aiRootValue.current } }),
}));

vi.mock("@/entities/engine-presets/model/useEnginePresets", () => ({
  useEnginePresets: () => ({
    state: { presets: [PRESET] },
    updatePreset: vi.fn(),
  }),
}));

vi.mock("@/entities/ai-library/api/aiLibrary", () => ({
  scanAiRoot: (root: string) => scanAiRoot(root),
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

const { default: EnginePresetEditDialogPanel } =
  await import("@/features/settings/ui/engine-preset-dialog/EnginePresetEditDialogPanel");

/** `engines/` が無いルートの索引。帯が出る2つの分類のうち、作成ボタンも出る `missing` */
function indexWithoutEngines(root: string): AiRootIndex {
  return {
    ai_root: root,
    engines_dir: { path: `${root}/engines`, exists: false, kind: "unknown" },
    engines: [],
    profiles: [],
  };
}

/** `engines` の帯だけを引く。同じ class の帯は、AI のフォルダが未設定のときと読み込みの失敗にもある */
function band(): HTMLElement | undefined {
  return [...document.querySelectorAll<HTMLElement>(".presetDialog__hintWarn")].find((el) =>
    el.textContent?.includes("engines"),
  );
}

beforeEach(() => {
  scanAiRoot.mockReset();
  ensureEnginesDir.mockReset().mockResolvedValue("");
  aiRootValue.current = AI_ROOT;
});

afterEach(cleanup);

describe("プリセット編集ダイアログの engines の帯", () => {
  test("engines/ が無ければ、その場所を名乗って作成を出す", async () => {
    scanAiRoot.mockResolvedValue(indexWithoutEngines(AI_ROOT));
    render(<EnginePresetEditDialogPanel presetId={PRESET.id} onClose={() => {}} />);

    await waitFor(() => expect(band()).not.toBeUndefined(), { timeout: 5000 });
    expect(band()?.textContent).toContain(`${AI_ROOT}/engines`);
    expect(screen.getByRole("button", { name: "フォルダを作成" })).toBeTruthy();
  }, 20000);

  /** 押せる「もう一度読み込む」の数。帯は `engines` が無い／フォルダでない回にしか出ない */
  function enabledRescans() {
    return screen
      .queryAllByRole("button", { name: "エンジンのフォルダをもう一度読み込む" })
      .filter((b) => !(b as HTMLButtonElement).disabled).length;
  }

  /**
   * 走査が返らない環境（応答しないボリューム）でも、探し直すボタンを残す。
   * 塞ぐと、閉じて開き直す以外に手が無く、編集中の下書きが消える
   */
  test("初回の走査が返らない間も、押せる探し直すが残る", async () => {
    scanAiRoot.mockReturnValue(new Promise(() => {}));
    render(<EnginePresetEditDialogPanel presetId={PRESET.id} onClose={() => {}} />);

    await waitFor(() => expect(scanAiRoot).toHaveBeenCalled(), { timeout: 5000 });
    expect(enabledRescans()).toBeGreaterThan(0);
  }, 20000);

  // 帯が出ない構成（`engines/` が普通に在る）でも同じ
  test("engines/ が在るルートの読み直しが返らない間も、押せる探し直すが残る", async () => {
    scanAiRoot.mockResolvedValue({
      ...indexWithoutEngines(AI_ROOT),
      engines_dir: { path: `${AI_ROOT}/engines`, exists: true, kind: "dir" },
    });
    render(<EnginePresetEditDialogPanel presetId={PRESET.id} onClose={() => {}} />);
    await waitFor(() => expect(enabledRescans()).toBeGreaterThan(0), { timeout: 5000 });

    scanAiRoot.mockReturnValue(new Promise(() => {}));
    fireEvent.click(
      screen.getAllByRole("button", { name: "エンジンのフォルダをもう一度読み込む" })[0],
    );

    await waitFor(() => expect(scanAiRoot).toHaveBeenCalledTimes(2), { timeout: 5000 });
    expect(band()).toBeUndefined();
    expect(enabledRescans()).toBeGreaterThan(0);
  }, 20000);

  /**
   * 切り替えた直後の走査中は前のルートの索引で描かない。
   * 描くと、帯は旧ルートの絶対パスを名指しするのに、その隣の「フォルダを作成」は
   * 新しいルートに対して働く
   */
  test("ルートを選び直したら、走査が返るまで帯を出さない", async () => {
    scanAiRoot.mockResolvedValue(indexWithoutEngines(AI_ROOT));
    const { rerender } = render(
      <EnginePresetEditDialogPanel presetId={PRESET.id} onClose={() => {}} />,
    );
    await waitFor(() => expect(band()).not.toBeUndefined(), { timeout: 5000 });

    // 新しいルートの走査は返さない。切り替えた直後の区間をそのまま観測する
    scanAiRoot.mockReturnValue(new Promise(() => {}));
    aiRootValue.current = "/Users/me/ai2";
    // ルートは設定（エンジンのフォルダ）で変わる。本番では設定の provider が再描画する。ここは手で促す。
    // 帯が消えるのはこの描画の中（索引を突き合わせた結果なので、走査を待たない）
    rerender(<EnginePresetEditDialogPanel presetId={PRESET.id} onClose={() => {}} />);

    expect(band()).toBeUndefined();
  }, 20000);

  /**
   * 作成の途中でルートを切り替えた回は、前のルートの失敗を新しいルートの画面に書かない。
   * 書くと、もう指していないフォルダの失敗が赤字で出るうえ、読めている候補が全部塞がる
   */
  test("作成の途中でルートを切り替えたら、前のルートの失敗を書かない", async () => {
    scanAiRoot.mockResolvedValue(indexWithoutEngines(AI_ROOT));
    const { rerender } = render(
      <EnginePresetEditDialogPanel presetId={PRESET.id} onClose={() => {}} />,
    );
    await waitFor(() => expect(band()).not.toBeUndefined(), { timeout: 5000 });

    let failEnsure!: (reason: string) => void;
    ensureEnginesDir.mockReturnValue(new Promise((_, reject) => (failEnsure = reject)));
    fireEvent.click(screen.getByRole("button", { name: "フォルダを作成" }));

    scanAiRoot.mockResolvedValue(indexWithoutEngines("/Users/me/ai2"));
    aiRootValue.current = "/Users/me/ai2";
    rerender(<EnginePresetEditDialogPanel presetId={PRESET.id} onClose={() => {}} />);
    await waitFor(() => expect(scanAiRoot).toHaveBeenCalledWith("/Users/me/ai2"), {
      timeout: 5000,
    });

    await act(async () => {
      failEnsure("ai_root does not exist");
    });

    expect(screen.queryByText(/ai_root does not exist/)).toBeNull();
  }, 20000);

  /**
   * 読み直している間の帯は前の索引のままなので、作成は押せると「効かなかった」と読まれる。
   * 「もう一度読み込む」は塞がない。塞ぐと、走査が返らない環境で再試行の手が無くなる
   */
  test("同じルートを読み直している間は、帯の作成だけ押せない", async () => {
    scanAiRoot.mockResolvedValue(indexWithoutEngines(AI_ROOT));
    render(<EnginePresetEditDialogPanel presetId={PRESET.id} onClose={() => {}} />);
    await waitFor(() => expect(band()).not.toBeUndefined(), { timeout: 5000 });

    scanAiRoot.mockReturnValue(new Promise(() => {}));
    // 帯の中の「もう一度読み込む」。同じ名前のボタンはエンジンの欄にもある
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
