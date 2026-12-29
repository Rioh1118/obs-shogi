// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";

import type { EngineFilesIndex, FsKind } from "@/shared/api/wire.gen";
import type { NotifyRequest } from "@/shared/lib/notification/types";

type OpenOfficialSite = typeof import("@/shared/api/shell/officialSite").openOfficialSite;

const ENGINE_ROOT = "/Users/me/ai";

const revealInFileManager =
  vi.fn<(path: string) => Promise<{ success: boolean; error?: string }>>();
const notify = vi.fn<(request: NotifyRequest) => void>();
const scanEngineRoot = vi.fn<(root: string) => Promise<EngineFilesIndex>>();
type PickResult = { success: true; data: string | null } | { success: false; error: string };
const chooseEngineRoot = vi.fn<() => Promise<PickResult>>();
const ensureEnginesDir = vi.fn<(root: string) => Promise<string>>();
type CreateResult = { success: true; data: string } | { success: false; error: { code: string } };
const createProfileDirs = vi.fn<(root: string, name: string) => Promise<CreateResult>>();

const engineRootValue = { current: ENGINE_ROOT };

function pickReturns(root: string) {
  chooseEngineRoot.mockImplementation(async () => {
    engineRootValue.current = root;
    return { success: true, data: root } as const;
  });
}

vi.mock("@/entities/app-config/model/useAppConfig", () => ({
  useAppConfig: () => ({ config: { engine_root: engineRootValue.current }, chooseEngineRoot }),
}));

vi.mock("@/entities/engine-files/api/engineFiles", () => ({
  scanEngineRoot: (root: string) => scanEngineRoot(root),
  ensureEnginesDir: (root: string) => ensureEnginesDir(root),
  createProfileDirs: (root: string, name: string) => createProfileDirs(root, name),
}));

vi.mock("@/shared/api/shell/revealInFileManager", () => ({
  revealInFileManager: (path: string) => revealInFileManager(path),
}));

const openOfficialSite = vi.fn<OpenOfficialSite>();
vi.mock("@/shared/api/shell/officialSite", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/shared/api/shell/officialSite")>();
  return {
    ...actual,
    openOfficialSite,
  } satisfies typeof import("@/shared/api/shell/officialSite");
});

vi.mock("@/shared/lib/notification/useNotifications", () => ({
  useNotify: () => ({ notify, dismiss: vi.fn(), dismissByKey: vi.fn() }),
}));

const { default: EngineFolderSections } =
  await import("@/features/settings/ui/engine-files-tab/EngineFolderSections");

function index(enginesDirExists: boolean, kind: FsKind = "dir"): EngineFilesIndex {
  return {
    engine_root: ENGINE_ROOT,
    engines_dir: {
      path: `${ENGINE_ROOT}/engines`,
      exists: enginesDirExists,
      kind: enginesDirExists ? kind : "unknown",
    },
    engines: [],
    profiles: [],
  };
}

function indexWithEngine(root = ENGINE_ROOT): EngineFilesIndex {
  return {
    ...index(true),
    engine_root: root,
    engines: [
      {
        entry: "YaneuraOu",
        path: `${root}/engines/YaneuraOu`,
        kind: "file",
        launchability: "ready",
      },
    ],
  };
}

function scanButton() {
  return screen.getAllByRole("button", { name: /もう一度読み込む$/ })[0];
}

async function renderScanned(enginesDirExists: boolean, kind: FsKind = "dir") {
  scanEngineRoot.mockResolvedValue(index(enginesDirExists, kind));
  render(<EngineFolderSections />);
  await scanSettled();

  return screen.getByTitle("engines/ を開く") as HTMLButtonElement;
}

beforeEach(() => {
  revealInFileManager.mockReset().mockResolvedValue({ success: true });
  openOfficialSite.mockReset().mockResolvedValue({ success: true, data: undefined });
  notify.mockReset();
  scanEngineRoot.mockReset();
  chooseEngineRoot.mockReset();
  ensureEnginesDir.mockReset().mockResolvedValue("");
  createProfileDirs.mockReset().mockResolvedValue({ success: true, data: "" });
  engineRootValue.current = ENGINE_ROOT;
});

afterEach(cleanup);

describe("エンジンのフォルダの「開く」", () => {
  test("ルートが後から届いても読み直す", async () => {
    engineRootValue.current = "";
    const { rerender } = render(<EngineFolderSections />);
    expect(scanEngineRoot).not.toHaveBeenCalled();

    engineRootValue.current = ENGINE_ROOT;
    scanEngineRoot.mockResolvedValue(index(true));
    rerender(<EngineFolderSections />);

    await waitFor(() => expect(scanEngineRoot).toHaveBeenCalledWith(ENGINE_ROOT));

    await waitFor(() => expect(screen.queryByText("未設定")).toBeNull());
    expect((screen.getByTitle("engines/ を開く") as HTMLButtonElement).disabled).toBe(false);
  });

  test("開けなかった後に選び直したら、前のルートで読み直さない", async () => {
    await renderScanned(true);

    let failReveal!: (v: { success: false; error: string }) => void;
    revealInFileManager.mockReturnValue(new Promise((r) => (failReveal = r)));
    fireEvent.click(screen.getByTitle("engines/ を開く"));

    pickReturns("/Users/me/ai2");
    scanEngineRoot.mockResolvedValue({ ...index(true), engine_root: "/Users/me/ai2" });
    fireEvent.click(screen.getByRole("button", { name: /選択/ }));
    await waitFor(() => expect(scanEngineRoot).toHaveBeenCalledWith("/Users/me/ai2"));

    await act(async () => {
      failReveal({ success: false, error: "os error 2" });
    });

    expect(scanEngineRoot.mock.calls.map(([root]) => root).slice(1)).toEqual([
      "/Users/me/ai2",
      "/Users/me/ai2",
    ]);
  });

  test("再スキャン中も、読めていた engines/ は開ける", async () => {
    const button = await renderScanned(true);
    scanEngineRoot.mockReturnValue(new Promise(() => {}));

    fireEvent.click(scanButton());

    await waitFor(() => expect(scanEngineRoot).toHaveBeenCalledTimes(2));
    expect(button.disabled).toBe(false);
  });

  test("engines/ が無い間は押せない", async () => {
    expect((await renderScanned(false)).disabled).toBe(true);
  });

  test("engines がフォルダでなければ、開けて、作成は出ない", async () => {
    expect((await renderScanned(true, "file")).disabled).toBe(false);
    expect(screen.queryByRole("button", { name: "engines/ を作成" })).toBeNull();
    expect(screen.getByText("engines がフォルダではありません")).toBeTruthy();
    expect(scanButton()).toBeTruthy();
  });

  test("engines/ が在れば押せて、その場所を見せに行く", async () => {
    const button = await renderScanned(true);
    expect(button.disabled).toBe(false);

    fireEvent.click(button);

    await waitFor(() => expect(revealInFileManager).toHaveBeenCalledWith(`${ENGINE_ROOT}/engines`));
    expect(notify).not.toHaveBeenCalled();
    expect(scanEngineRoot).toHaveBeenCalledTimes(1);
  });

  test("エンジンのフォルダの「開く」も、その場所を見せに行く", async () => {
    await renderScanned(true);

    fireEvent.click(
      within(screen.getByRole("region", { name: "エンジンのフォルダ" })).getByRole("button", {
        name: "開く",
      }),
    );

    await waitFor(() => expect(revealInFileManager).toHaveBeenCalledWith(ENGINE_ROOT));
    expect(notify).not.toHaveBeenCalled();
  });

  test("ルートを選び直した直後は、前のルートの索引で開かない", async () => {
    const button = await renderScanned(true);
    pickReturns("/Users/me/ai2");
    scanEngineRoot.mockReturnValue(new Promise(() => {}));

    fireEvent.click(screen.getByRole("button", { name: /選択/ }));

    await waitFor(() => expect(scanEngineRoot).toHaveBeenCalledWith("/Users/me/ai2"));
    expect(button.disabled).toBe(true);
  });

  test("同じルートを選び直したら、読み直す", async () => {
    await renderScanned(true);
    expect(scanEngineRoot).toHaveBeenCalledTimes(1);

    pickReturns(ENGINE_ROOT);
    fireEvent.click(screen.getByRole("button", { name: /選択/ }));

    await waitFor(() => expect(scanEngineRoot).toHaveBeenCalledTimes(2));
    expect(scanEngineRoot.mock.calls[1][0]).toBe(ENGINE_ROOT);
  });

  test("別のルートを選んだら、そのルートの走査は1回だけ", async () => {
    await renderScanned(true);
    pickReturns("/Users/me/ai2");
    scanEngineRoot.mockResolvedValue({ ...index(true), engine_root: "/Users/me/ai2" });

    fireEvent.click(screen.getByRole("button", { name: /選択/ }));

    await waitFor(() => expect(scanEngineRoot).toHaveBeenCalledWith("/Users/me/ai2"));
    await scanSettled();

    expect(scanEngineRoot.mock.calls.filter(([root]) => root === "/Users/me/ai2")).toHaveLength(1);
  });

  test("選択を取り消したら、画面は何も変わらない", async () => {
    const button = await renderScanned(true);
    chooseEngineRoot.mockResolvedValue({ success: true, data: null });

    fireEvent.click(screen.getByRole("button", { name: /選択/ }));

    await waitFor(() => expect(chooseEngineRoot).toHaveBeenCalled());
    expect(scanEngineRoot).toHaveBeenCalledTimes(1);
    expect(button.disabled).toBe(false);
    expect(screen.queryByText(/できませんでした/)).toBeNull();
  });

  test("選択に失敗しても、読めていた engines/ は開ける", async () => {
    const button = await renderScanned(true);
    chooseEngineRoot.mockResolvedValue({ success: false, error: "dialog unavailable" });

    fireEvent.click(screen.getByRole("button", { name: /選択/ }));

    await waitFor(() =>
      expect(
        screen.getAllByText(/dialog unavailable/, { ignore: ".engineFolder__announce" }),
      ).toHaveLength(1),
    );
    expect(button.disabled).toBe(false);
  });

  test("ルートを読めなくなったら、古い索引で開かせない", async () => {
    const button = await renderScanned(true);
    scanEngineRoot.mockRejectedValue("engine_root does not exist");

    fireEvent.click(scanButton());

    await waitFor(() => expect(button.disabled).toBe(true));
    expect(screen.queryAllByRole("button", { name: "engines/ を作成" })).toEqual([]);
    expect(foundText()).toBe("—");
  });

  test("ルートを切り替えた後に返る作成の失敗は、画面に書かない", async () => {
    await renderScanned(false);

    let failEnsure!: (reason: string) => void;
    ensureEnginesDir.mockReturnValue(new Promise((_, reject) => (failEnsure = reject)));
    fireEvent.click(screen.getAllByRole("button", { name: "engines/ を作成" })[0]);

    pickReturns("/Users/me/ai2");
    scanEngineRoot.mockResolvedValue({ ...index(true), engine_root: "/Users/me/ai2" });
    fireEvent.click(screen.getByRole("button", { name: /選択/ }));
    await waitFor(() => expect(scanEngineRoot).toHaveBeenCalledWith("/Users/me/ai2"));

    await act(async () => {
      failEnsure("engine_root does not exist");
    });

    expect(screen.queryByText(/engine_root does not exist/)).toBeNull();
  });

  test("engines/ を作成している間は、もう一度作成できない", async () => {
    await renderScanned(false);
    ensureEnginesDir.mockReturnValue(new Promise(() => {}));
    const create = () =>
      screen.getAllByRole<HTMLButtonElement>("button", { name: "engines/ を作成" });

    fireEvent.click(create()[0]!);
    await waitFor(() => expect(create()).toHaveLength(1));

    expect(create()[0]!.disabled).toBe(true);
  });

  test("engines/ を作成したら、読み直して開けるようになる", async () => {
    const button = await renderScanned(false);
    expect(button.disabled).toBe(true);

    scanEngineRoot.mockResolvedValue(index(true));
    fireEvent.click(screen.getAllByRole("button", { name: "engines/ を作成" })[0]);

    await waitFor(() => expect(scanEngineRoot).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(button.disabled).toBe(false));
  });

  test("ルートを切り替えた後に返る作成の成功は、新しいルートの画面を壊さない", async () => {
    await renderScanned(false);

    let finishEnsure!: (path: string) => void;
    ensureEnginesDir.mockReturnValue(new Promise((r) => (finishEnsure = r)));
    fireEvent.click(screen.getAllByRole("button", { name: "engines/ を作成" })[0]);

    pickReturns("/Users/me/ai2");
    scanEngineRoot.mockResolvedValue({ ...index(true), engine_root: "/Users/me/ai2" });
    fireEvent.click(screen.getByRole("button", { name: /選択/ }));
    await waitFor(() => expect(scanEngineRoot).toHaveBeenCalledWith("/Users/me/ai2"));

    await act(async () => {
      finishEnsure("");
    });

    expect(screen.getByTitle("engines/ を開く")).toBeTruthy();
    expect((screen.getByTitle("engines/ を開く") as HTMLButtonElement).disabled).toBe(false);
  });

  test("作成の途中でルートを切り替えても、打った名前を消さない", async () => {
    scanEngineRoot.mockResolvedValue(indexWithEngine());
    render(<EngineFolderSections />);
    await scanSettled();

    fireEvent.change(screen.getByPlaceholderText("名前を入力"), { target: { value: "Suisho" } });

    let finishCreate!: (created: CreateResult) => void;
    createProfileDirs.mockReturnValue(new Promise((r) => (finishCreate = r)));
    fireEvent.click(screen.getByRole("button", { name: "作成" }));

    pickReturns("/Users/me/ai2");
    scanEngineRoot.mockResolvedValue(indexWithEngine("/Users/me/ai2"));
    fireEvent.click(screen.getByRole("button", { name: /選択/ }));
    await waitFor(() => expect(scanEngineRoot).toHaveBeenCalledWith("/Users/me/ai2"));

    await act(async () => {
      finishCreate({ success: true, data: `${ENGINE_ROOT}/Suisho` });
    });

    expect((screen.getByPlaceholderText("名前を入力") as HTMLInputElement).value).toBe("Suisho");
    expect(createError()).toBe("");
  });

  test("エンジンが0件なら、作成の節を出さない", async () => {
    await renderScanned(true);

    expect(screen.queryByRole("region", { name: "評価関数と定跡のフォルダを作成" })).toBeNull();
    expect(screen.queryByPlaceholderText("名前を入力")).toBeNull();
    expect(nextTitle()).toBe("エンジン実行ファイルを置いてください");
  });

  test("名前の失敗は欄のそばに出て、打った名前は残る", async () => {
    scanEngineRoot.mockResolvedValue(indexWithEngine());
    render(<EngineFolderSections />);
    await scanSettled();

    fireEvent.change(screen.getByPlaceholderText("名前を入力"), { target: { value: "Suisho/A" } });
    createProfileDirs.mockResolvedValue({
      success: false,
      error: { code: "invalid_name_separator" },
    });
    fireEvent.click(screen.getByRole("button", { name: "作成" }));

    await waitFor(() => expect(createError()).toBe("名前に / や \\ は使えません"));
    expect((screen.getByPlaceholderText("名前を入力") as HTMLInputElement).value).toBe("Suisho/A");
    expect(badgeText()).toBeUndefined();
    expect(nextTitle()).not.toBe("フォルダを作成できませんでした");
  });

  test("作れたら、打った名前は消える", async () => {
    scanEngineRoot.mockResolvedValue(indexWithEngine());
    render(<EngineFolderSections />);
    await scanSettled();

    fireEvent.change(screen.getByPlaceholderText("名前を入力"), { target: { value: "Suisho" } });
    fireEvent.click(screen.getByRole("button", { name: "作成" }));

    await waitFor(() =>
      expect((screen.getByPlaceholderText("名前を入力") as HTMLInputElement).value).toBe(""),
    );
  });

  test("宛先を失っても、前の失敗の赤字は消さない", async () => {
    scanEngineRoot.mockResolvedValue(indexWithEngine());
    render(<EngineFolderSections />);
    await scanSettled();

    const input = screen.getByPlaceholderText("名前を入力");
    fireEvent.change(input, { target: { value: "Suisho/A" } });
    createProfileDirs.mockResolvedValue({
      success: false,
      error: { code: "invalid_name_separator" },
    });
    fireEvent.click(screen.getByRole("button", { name: "作成" }));
    await waitFor(() =>
      expect(document.querySelector(".engineFolder__createError")?.textContent).not.toBe(""),
    );

    let finishCreate!: (created: CreateResult) => void;
    createProfileDirs.mockReturnValue(new Promise((r) => (finishCreate = r)));
    fireEvent.click(screen.getByRole("button", { name: "作成" }));

    pickReturns("/Users/me/ai2");
    scanEngineRoot.mockResolvedValue(indexWithEngine("/Users/me/ai2"));
    fireEvent.click(screen.getByRole("button", { name: /選択/ }));
    await waitFor(() => expect(scanEngineRoot).toHaveBeenCalledWith("/Users/me/ai2"));

    await act(async () => {
      finishCreate({ success: true, data: `${ENGINE_ROOT}/Suisho/A` });
    });

    expect(document.querySelector(".engineFolder__createError")?.textContent).toBe(
      "名前に / や \\ は使えません",
    );
  });

  test("宛先を失った作成は、旧ルートでの結果を通知に出す", async () => {
    scanEngineRoot.mockResolvedValue(indexWithEngine());
    render(<EngineFolderSections />);
    await scanSettled();

    fireEvent.change(screen.getByPlaceholderText("名前を入力"), { target: { value: "Suisho" } });

    let finishCreate!: (created: CreateResult) => void;
    createProfileDirs.mockReturnValue(new Promise((r) => (finishCreate = r)));
    fireEvent.click(screen.getByRole("button", { name: "作成" }));

    pickReturns("/Users/me/ai2");
    scanEngineRoot.mockResolvedValue(indexWithEngine("/Users/me/ai2"));
    fireEvent.click(screen.getByRole("button", { name: /選択/ }));
    await waitFor(() => expect(scanEngineRoot).toHaveBeenCalledWith("/Users/me/ai2"));

    await act(async () => {
      finishCreate({ success: true, data: `${ENGINE_ROOT}/Suisho` });
    });

    expect(notify).toHaveBeenCalledWith(
      expect.objectContaining({
        tier: "info",
        presentation: "toast",
        autoDismiss: true,
        title: "前のフォルダに「Suisho」を作成しました",
        body: "切り替える前のエンジンのフォルダでの結果です",
        dedupeKey: `create-profile:${ENGINE_ROOT}/Suisho`,
      }),
    );
  });

  test("宛先を失った作成が落ちていたら、tier も文面も分ける", async () => {
    scanEngineRoot.mockResolvedValue(indexWithEngine());
    render(<EngineFolderSections />);
    await scanSettled();

    fireEvent.change(screen.getByPlaceholderText("名前を入力"), { target: { value: "Suisho" } });

    let finishCreate!: (created: CreateResult) => void;
    createProfileDirs.mockReturnValue(new Promise((r) => (finishCreate = r)));
    fireEvent.click(screen.getByRole("button", { name: "作成" }));

    pickReturns("/Users/me/ai2");
    scanEngineRoot.mockResolvedValue(indexWithEngine("/Users/me/ai2"));
    fireEvent.click(screen.getByRole("button", { name: /選択/ }));
    await waitFor(() => expect(scanEngineRoot).toHaveBeenCalledWith("/Users/me/ai2"));

    await act(async () => {
      finishCreate({ success: false, error: { code: "already_exists" } });
    });

    expect(notify).toHaveBeenCalledWith(
      expect.objectContaining({
        tier: "warning",
        title: "前のフォルダに「Suisho」を作成できませんでした",
        body: "同じ名前で作成し直せます",
      }),
    );
  });

  test("宛先を失った作成が名前で落ちていたら、本文で名前を直させる", async () => {
    scanEngineRoot.mockResolvedValue(indexWithEngine());
    render(<EngineFolderSections />);
    await scanSettled();

    fireEvent.change(screen.getByPlaceholderText("名前を入力"), { target: { value: "Suisho/A" } });

    let finishCreate!: (created: CreateResult) => void;
    createProfileDirs.mockReturnValue(new Promise((r) => (finishCreate = r)));
    fireEvent.click(screen.getByRole("button", { name: "作成" }));

    pickReturns("/Users/me/ai2");
    scanEngineRoot.mockResolvedValue(indexWithEngine("/Users/me/ai2"));
    fireEvent.click(screen.getByRole("button", { name: /選択/ }));
    await waitFor(() => expect(scanEngineRoot).toHaveBeenCalledWith("/Users/me/ai2"));

    await act(async () => {
      finishCreate({ success: false, error: { code: "invalid_name_separator" } });
    });

    expect(notify).toHaveBeenCalledWith(
      expect.objectContaining({
        tier: "warning",
        body: "名前を直してから作成し直してください",
      }),
    );
  });

  test("engines/ が在ってエンジンが0件なら、置き場を案内する", async () => {
    await renderScanned(true);

    expect(
      screen.getByText(/エンジン実行ファイルが未検出です/, { ignore: ".engineFolder__announce" }),
    ).toBeTruthy();
  });

  test("別の OS 向けと読めないものしか無ければ、未検出と言う", async () => {
    scanEngineRoot.mockResolvedValue({
      ...index(true),
      engines: [
        {
          entry: "YaneuraOu_AVX2.exe",
          path: `${ENGINE_ROOT}/engines/YaneuraOu_AVX2.exe`,
          kind: "file",
          launchability: "wrongPlatform",
        },
        {
          entry: "locked/",
          path: `${ENGINE_ROOT}/engines/locked`,
          kind: "dir",
          launchability: "unreadable",
        },
      ],
    });
    render(<EngineFolderSections />);
    await scanSettled();

    expect(
      screen.getByText(/エンジン実行ファイルが未検出です/, { ignore: ".engineFolder__announce" }),
    ).toBeTruthy();
    expect(screen.queryByText("検出済み")).toBeNull();
  });

  test("engines がフォルダでなければ、その中へ置けとは言わない", async () => {
    await renderScanned(true, "file");

    expect(screen.queryByText(/エンジン実行ファイルが未検出です/)).toBeNull();
    expect(screen.getAllByText(/engines がフォルダではありません/).length).toBeGreaterThan(0);
  });

  test("選び直しと作成が続けて返っても、前のルートでは読み直さない", async () => {
    await renderScanned(false);

    let finishEnsure!: (path: string) => void;
    ensureEnginesDir.mockReturnValue(new Promise((r) => (finishEnsure = r)));
    fireEvent.click(screen.getAllByRole("button", { name: "engines/ を作成" })[0]);

    let finishPick!: (picked: PickResult) => void;
    chooseEngineRoot.mockImplementation(() => new Promise((r) => (finishPick = r)));
    fireEvent.click(screen.getByRole("button", { name: /選択/ }));
    await waitFor(() => expect(chooseEngineRoot).toHaveBeenCalled());

    scanEngineRoot.mockResolvedValue({ ...index(true), engine_root: "/Users/me/ai2" });

    await act(async () => {
      engineRootValue.current = "/Users/me/ai2";
      finishPick({ success: true, data: "/Users/me/ai2" });
      finishEnsure("");
    });

    expect(scanEngineRoot.mock.calls.map(([root]) => root).slice(1)).toEqual(["/Users/me/ai2"]);
  });

  test("追い越されたスキャンの結果は捨てる", async () => {
    const button = await renderScanned(true);

    let resolveStale!: (index: EngineFilesIndex) => void;
    scanEngineRoot.mockReturnValueOnce(new Promise((r) => (resolveStale = r)));
    fireEvent.click(scanButton());
    await waitFor(() => expect(scanEngineRoot).toHaveBeenCalledTimes(2));

    pickReturns("/Users/me/ai2");
    scanEngineRoot.mockResolvedValue({ ...index(true), engine_root: "/Users/me/ai2" });
    fireEvent.click(screen.getByRole("button", { name: /選択/ }));
    await waitFor(() => expect(scanEngineRoot).toHaveBeenCalledWith("/Users/me/ai2"));

    await act(async () => {
      resolveStale(index(true));
    });

    await waitFor(() => expect(button.disabled).toBe(false));
  });

  test("追い越されたスキャンの失敗も捨てる", async () => {
    const button = await renderScanned(true);

    let rejectStale!: (reason: string) => void;
    scanEngineRoot.mockReturnValueOnce(new Promise((_, reject) => (rejectStale = reject)));
    fireEvent.click(scanButton());
    await waitFor(() => expect(scanEngineRoot).toHaveBeenCalledTimes(2));

    pickReturns("/Users/me/ai2");
    scanEngineRoot.mockResolvedValue({ ...index(true), engine_root: "/Users/me/ai2" });
    fireEvent.click(screen.getByRole("button", { name: /選択/ }));
    await waitFor(() => expect(scanEngineRoot).toHaveBeenCalledWith("/Users/me/ai2"));

    await act(async () => {
      rejectStale("engine_root does not exist");
    });

    await waitFor(() => expect(button.disabled).toBe(false));
    expect(screen.queryByText(/engine_root does not exist/)).toBeNull();
  });

  test("見せられなかったら通知に出る。本文にできない指示を書かない", async () => {
    revealInFileManager.mockResolvedValue({ success: false, error: "os error 2" });
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});

    fireEvent.click(await renderScanned(true));

    await waitFor(() => expect(notify).toHaveBeenCalled());
    const request = notify.mock.calls[0][0];

    expect(request).toMatchObject({ tier: "info", presentation: "toast", autoDismiss: true });
    expect(request).toHaveProperty("dedupeKey", `reveal:${ENGINE_ROOT}/engines`);
    expect(request).toHaveProperty("title", "engines/を開けませんでした");

    const body = "body" in request ? (request.body ?? "") : "";
    expect(body.length).toBeLessThanOrEqual(40);
    expect(body).not.toContain("開いてください");
    expect(body).not.toContain("os error");
    expect(body).not.toContain(ENGINE_ROOT);

    expect(scanEngineRoot).toHaveBeenCalledTimes(2);

    expect(logged).toHaveBeenCalledWith(
      expect.stringContaining("[EngineFolderSections]"),
      `${ENGINE_ROOT}/engines`,
      "os error 2",
    );
    logged.mockRestore();
  });
});

function badgeText() {
  return foldButton(FOLDER)?.querySelector(".sbadge")?.textContent;
}

function nextBlock() {
  return document.querySelector<HTMLElement>(".engineFolder__next");
}

function nextTitle() {
  return nextBlock()?.querySelector(".engineFolder__nextTitle")?.textContent ?? null;
}

function nextDesc() {
  return nextBlock()?.querySelector(".engineFolder__nextDesc")?.textContent ?? null;
}

function nextButtons() {
  const block = nextBlock();
  return block
    ? within(block)
        .queryAllByRole("button")
        .map((b) => b.textContent)
    : [];
}

function next() {
  return within(nextBlock()!);
}

function foundText() {
  return document.querySelector(".engineFolder__count")?.textContent;
}

function foundRescan() {
  return screen.queryByRole("button", { name: "エンジンのフォルダをもう一度読み込む" });
}

function createError() {
  return document.querySelector(".engineFolder__createError")?.textContent;
}

function announcer(role: "alert" | "status") {
  return document.querySelector<HTMLElement>(`.engineFolder__announce[role="${role}"]`);
}

function announced(role: "alert" | "status") {
  return announcer(role)?.textContent;
}

const FOLDER = "エンジンのフォルダ";
const CREATE = "評価関数と定跡のフォルダを作成";
const RULES = "フォルダの決まり";

function foldButton(title: string) {
  return screen
    .queryAllByRole("button", { name: new RegExp(`^${title}`) })
    .find((button) => button.hasAttribute("aria-expanded"));
}

function isOpen(title: string) {
  const button = foldButton(title);
  return button ? button.getAttribute("aria-expanded") === "true" : null;
}

function toggleFold(title: string) {
  fireEvent.click(foldButton(title)!);
}

type FolderFiles = { evalFiles?: number; bookFiles?: number };

function indexWithFolder(name: string, { evalFiles = 1, bookFiles = 1 }: FolderFiles = {}) {
  const files = (dir: string, count: number) =>
    Array.from({ length: count }, (_, i) => ({
      entry: `${i}.bin`,
      path: `${ENGINE_ROOT}/${name}/${dir}/${i}.bin`,
      kind: "file" as const,
    }));
  return {
    ...indexWithEngine(),
    profiles: [
      {
        name,
        path: `${ENGINE_ROOT}/${name}`,
        has_eval_dir: true,
        has_book_dir: true,
        eval_files: files("eval", evalFiles),
        eval_options: [],
        eval_options_outside_eval: false,
        book_files: files("book", bookFiles),
      },
    ],
  };
}

async function scanSettled() {
  await waitFor(() => expect(scanEngineRoot).toHaveBeenCalled());
  await act(async () => {});
}

async function renderIndex(scanned: EngineFilesIndex) {
  scanEngineRoot.mockResolvedValue(scanned);
  render(<EngineFolderSections />);
  await scanSettled();
}

describe("エンジンのフォルダの題に添える語", () => {
  test("ルートが無ければ未設定で、走査しない", async () => {
    engineRootValue.current = "";
    render(<EngineFolderSections />);

    expect(badgeText()).toBe("未設定");
    expect(scanEngineRoot).not.toHaveBeenCalled();
  });

  test("読んでいる間は何も言わない", () => {
    scanEngineRoot.mockReturnValue(new Promise(() => {}));
    render(<EngineFolderSections />);

    expect(badgeText()).toBeUndefined();
  });

  test("読めなければエラー", async () => {
    scanEngineRoot.mockRejectedValue("読めません");
    render(<EngineFolderSections />);

    await waitFor(() => expect(badgeText()).toBe("エラー"));
  });

  test("評価関数の無いフォルダがあれば注意あり", async () => {
    await renderIndex(indexWithFolder("Suisho", { evalFiles: 0 }));

    expect(badgeText()).toBe("注意あり");
  });

  test("定跡の無いフォルダしか無ければ何も言わない", async () => {
    await renderIndex(indexWithFolder("Suisho", { bookFiles: 0 }));

    expect(badgeText()).toBeUndefined();
  });
});

describe("エンジンのフォルダの「検出された問題」", () => {
  function warnings() {
    return [...document.querySelectorAll(".engineFolder__warning")].map((w) => w.textContent);
  }

  test("engines/ が無ければ作成を案内し、置き場の話はしない", async () => {
    await renderIndex(index(false));

    expect(warnings()).toEqual(["engines/ が見つかりません。『engines/ を作成』で生成できます。"]);
  });

  test("engines がフォルダでなければ、同じ名前のものを外させる", async () => {
    await renderIndex(index(true, "file"));

    expect(warnings()).toEqual([
      "engines がフォルダではありません。同じ名前のものを削除してください。",
    ]);
  });

  test("評価関数が無ければ、そのフォルダの名前で置き場を言い、定跡が無いことは言わない", async () => {
    await renderIndex(indexWithFolder("Suisho", { evalFiles: 0, bookFiles: 0 }));

    expect(warnings()).toEqual([
      "「Suisho」: 評価関数が未検出です（Suisho/eval/ に nn.bin などを置いてください）。",
    ]);
  });

  test("eval_options.txt が eval/ の外にあれば、中に置かないと読まれないと言う（AC-E3）", async () => {
    const scanned = indexWithFolder("Tuyoura");
    scanned.profiles[0].eval_options_outside_eval = true;
    await renderIndex(scanned);

    expect(warnings()).toEqual([
      "「Tuyoura」: eval_options.txt が eval/ の外にあります。eval/ の中に置かないとエンジンに読まれません。",
    ]);
  });

  test("問題は読み上げの領域に出し、領域は問題が無いときから在る", async () => {
    await renderIndex(index(true, "file"));
    expect(announced("status")).toContain("engines がフォルダではありません。");

    cleanup();
    await renderIndex(indexWithFolder("Suisho"));
    toggleFold(FOLDER);
    expect(announced("status")).toBe("");
  });

  test("読み直している間は前の一覧を出さない", async () => {
    await renderIndex(index(true));
    expect(warnings()).toHaveLength(1);

    scanEngineRoot.mockReturnValue(new Promise(() => {}));
    fireEvent.click(scanButton());

    expect(warnings()).toEqual([]);
  });
});

describe("エンジンのフォルダの「次にやること」", () => {
  test("ルートが無ければフォルダの選択を勧め、フォルダの決まりを開いておく", async () => {
    engineRootValue.current = "";
    chooseEngineRoot.mockResolvedValue({ success: true, data: null });
    render(<EngineFolderSections />);

    expect(nextTitle()).toBe("エンジンのフォルダを選択してください");
    expect(nextDesc()).toBe(
      "エンジン・評価関数・定跡を置くフォルダを1つ選択してください。新しく作成した空のフォルダから始めます。",
    );
    expect(nextButtons()).toEqual(["フォルダを選択…"]);
    expect(isOpen(RULES)).toBe(true);

    fireEvent.click(next().getByRole("button", { name: "フォルダを選択…" }));
    await waitFor(() => expect(chooseEngineRoot).toHaveBeenCalledTimes(1));
  });

  test("読んでいる間は出さず、見つかったものは読み込み中と言う", () => {
    scanEngineRoot.mockReturnValue(new Promise(() => {}));
    render(<EngineFolderSections />);
    toggleFold(FOLDER);

    expect(nextBlock()).toBeNull();
    expect(foundText()).toBe("読み込み中…");
  });

  test("読めなければ種類の題と次にすることを読み上げ、理由は1か所だけに出す", async () => {
    scanEngineRoot.mockRejectedValue(new Error("ルートがありません"));
    render(<EngineFolderSections />);

    await waitFor(() => expect(nextTitle()).toBe("エンジンのフォルダを読み込めませんでした"));
    expect(nextDesc()).toBe(
      "フォルダがあるか（外付けならつながっているか）を確認して、「もう一度読み込む」を押してください（ルートがありません）",
    );
    expect(nextButtons()).toEqual(["もう一度読み込む", "選択…"]);
    expect(announced("alert")).toContain("エンジンのフォルダを読み込めませんでした");
    expect(
      screen.getAllByText(/ルートがありません/, { ignore: ".engineFolder__announce" }),
    ).toHaveLength(1);
    expect(foundText()).toBe("—");

    scanEngineRoot.mockClear();
    scanEngineRoot.mockResolvedValue(index(true));
    fireEvent.click(next().getByRole("button", { name: "もう一度読み込む" }));
    await waitFor(() => expect(scanEngineRoot).toHaveBeenCalledWith(ENGINE_ROOT));
    await waitFor(() => expect(badgeText()).toBe("注意あり"));
    expect(screen.queryByText(/ルートがありません/)).toBeNull();
    expect(announced("alert")).toBe("");
  });

  test("失敗を読み上げる領域は、失敗の前から同じ要素として在る", async () => {
    let fail!: (reason: Error) => void;
    scanEngineRoot.mockReturnValue(new Promise((_, reject) => (fail = reject)));
    render(<EngineFolderSections />);
    const before = announcer("alert");
    expect(before).not.toBeNull();

    await act(async () => fail(new Error("ルートがありません")));

    expect(announcer("alert")).toBe(before);
    expect(before!.textContent).toContain("エンジンのフォルダを読み込めませんでした");
  });

  test("選ぶダイアログが落ちたら、選択の題にする", async () => {
    await renderIndex(index(true));
    chooseEngineRoot.mockResolvedValue({ success: false, error: "dialog unavailable" });

    fireEvent.click(screen.getByRole("button", { name: /選択/ }));

    await waitFor(() => expect(nextTitle()).toBe("エンジンのフォルダを選択できませんでした"));
    expect(nextDesc()).toBe("もう一度選択してください（dialog unavailable）");
    expect(nextButtons()).toEqual(["選択…"]);
  });

  test("フォルダを選んでいないときも、選ぶダイアログの失敗を出す", async () => {
    engineRootValue.current = "";
    render(<EngineFolderSections />);
    chooseEngineRoot.mockResolvedValue({ success: false, error: "dialog unavailable" });

    fireEvent.click(next().getByRole("button", { name: "フォルダを選択…" }));

    await waitFor(() => expect(nextTitle()).toBe("エンジンのフォルダを選択できませんでした"));
    expect(nextDesc()).toBe("もう一度選択してください（dialog unavailable）");
    expect(badgeText()).toBe("エラー");
    expect(announced("alert")).toContain("dialog unavailable");
  });

  test("engines/ の作成が落ちたら、作成の題にする", async () => {
    await renderIndex(index(false));
    ensureEnginesDir.mockRejectedValue(new Error("作れません"));

    fireEvent.click(next().getByRole("button", { name: "engines/ を作成" }));

    await waitFor(() => expect(nextTitle()).toBe("フォルダを作成できませんでした"));
    expect(nextDesc()).toBe(
      "「もう一度読み込む」でフォルダの状態を読み直してから、もう一度作成してください（作れません）",
    );
    expect(nextButtons()).toEqual(["もう一度読み込む"]);
    expect(screen.queryByText(/読み込めませんでした/)).toBeNull();
  });

  test("engines がフォルダでなければ、開いて確認させる", async () => {
    await renderIndex(index(true, "symlink"));

    expect(nextTitle()).toBe("engines がフォルダではありません");
    expect(nextButtons()).toEqual(["engines/ を開く", "もう一度読み込む"]);

    fireEvent.click(next().getByRole("button", { name: "engines/ を開く" }));
    await waitFor(() => expect(revealInFileManager).toHaveBeenCalledWith(`${ENGINE_ROOT}/engines`));
  });

  test("engines/ が無ければ作成を主にし、エンジンのフォルダを開けるようにする", async () => {
    await renderIndex(index(false));

    expect(nextTitle()).toBe("engines/ フォルダを作成してください");
    expect(nextButtons()).toEqual(["engines/ を作成", "エンジンのフォルダを開く"]);

    fireEvent.click(next().getByRole("button", { name: "エンジンのフォルダを開く" }));
    await waitFor(() => expect(revealInFileManager).toHaveBeenCalledWith(ENGINE_ROOT));

    fireEvent.click(next().getByRole("button", { name: "engines/ を作成" }));
    await waitFor(() => expect(ensureEnginesDir).toHaveBeenCalledWith(ENGINE_ROOT));
  });

  test("エンジンが0件なら、置き場を開いて読み直させる", async () => {
    await renderIndex(index(true));

    expect(nextTitle()).toBe("エンジン実行ファイルを置いてください");
    expect(nextButtons()).toEqual(["engines/ を開く", "もう一度読み込む"]);
  });

  test("評価関数と定跡のフォルダが0件なら、名前の欄へ運ぶ", async () => {
    await renderIndex(indexWithEngine());

    expect(nextTitle()).toBe("評価関数と定跡のフォルダを作成してください");
    expect(nextDesc()).toBe("名前を入力して作成すると、中に eval/ と book/ も作成します。");
    expect(nextButtons()).toEqual(["名前を入力"]);

    fireEvent.click(next().getByRole("button", { name: "名前を入力" }));
    expect(document.activeElement).toBe(screen.getByPlaceholderText("名前を入力"));
  });

  test("評価関数の無いフォルダがあれば、その名前で置き場を言う", async () => {
    await renderIndex(indexWithFolder("Suisho", { evalFiles: 0 }));

    expect(nextTitle()).toBe("「Suisho」に評価関数を置いてください");
    expect(nextDesc()).toBe(
      "エンジンのフォルダの場所を表示します。その中の Suisho/eval/ に nn.bin などを置いてから、もう一度読み込んでください。",
    );
    expect(nextButtons()).toEqual(["エンジンのフォルダを開く", "もう一度読み込む"]);
  });

  test("全部そろったら出さない。定跡が無くても同じ", async () => {
    await renderIndex(indexWithFolder("Suisho", { bookFiles: 0 }));
    toggleFold(FOLDER);

    expect(nextBlock()).toBeNull();
    expect(screen.queryByText(/完成/)).toBeNull();
  });
});

describe("エンジンのフォルダの見つかったもの", () => {
  test("自分の OS 向けのエンジンと、評価関数と定跡のフォルダを数える", async () => {
    await renderIndex({
      ...indexWithFolder("A"),
      engines: [
        { entry: "win.exe", path: "/w", kind: "file", launchability: "wrongPlatform" },
        { entry: "bad", path: "/b", kind: "file", launchability: "unreadable" },
        { entry: "off", path: "/o", kind: "file", launchability: "notExecutable" },
      ],
    });
    toggleFold(FOLDER);

    expect(foundText()).toBe("エンジン 1件・評価関数と定跡のフォルダ 1件");
  });

  test("engines/ にエンジンを置いて読み直すと、エンジンの数が増える", async () => {
    await renderIndex(index(true));
    expect(foundText()).toBe("エンジン 0件・評価関数と定跡のフォルダ 0件");

    scanEngineRoot.mockResolvedValue(indexWithEngine());
    fireEvent.click(scanButton());

    await waitFor(() => expect(foundText()).toBe("エンジン 1件・評価関数と定跡のフォルダ 0件"));
  });

  test("ルートが無ければ行を出さない", () => {
    engineRootValue.current = "";
    render(<EngineFolderSections />);

    expect(foundText()).toBeUndefined();
  });

  test("行の「もう一度読み込む」は、エンジンのフォルダを読み直すと読み上げる", async () => {
    await renderIndex(indexWithFolder("Suisho"));
    toggleFold(FOLDER);
    scanEngineRoot.mockClear();

    fireEvent.click(foundRescan()!);

    expect(foundRescan()!.textContent).toBe("もう一度読み込む");
    await waitFor(() => expect(scanEngineRoot).toHaveBeenCalledWith(ENGINE_ROOT));
  });

  test("「次にやること」が読み直しを出している間は、行に出さない", async () => {
    await renderIndex(index(true));
    expect(nextButtons()).toContain("もう一度読み込む");
    expect(foundRescan()).toBeNull();

    cleanup();
    scanEngineRoot.mockRejectedValue("読めません");
    render(<EngineFolderSections />);
    await waitFor(() => expect(badgeText()).toBe("エラー"));
    expect(foundRescan()).toBeNull();

    cleanup();
    await renderIndex(indexWithEngine());
    expect(nextButtons()).not.toContain("もう一度読み込む");
    expect(foundRescan()).not.toBeNull();
  });

  test("読み直している間は押せない", async () => {
    await renderIndex(indexWithEngine());
    scanEngineRoot.mockReturnValue(new Promise(() => {}));

    fireEvent.click(foundRescan()!);

    expect((foundRescan() as HTMLButtonElement).disabled).toBe(true);
  });
});

describe("エンジンのフォルダの3つの節の開閉", () => {
  test("全部そろっていれば、エンジンのフォルダを閉じ、残りの2つを出さない", async () => {
    await renderIndex(indexWithFolder("Suisho", { bookFiles: 0 }));

    expect([isOpen(FOLDER), isOpen(CREATE), isOpen(RULES)]).toEqual([false, null, null]);
    expect(screen.queryByText("場所")).toBeNull();

    toggleFold(FOLDER);
    expect([isOpen(FOLDER), isOpen(CREATE), isOpen(RULES)]).toEqual([true, false, false]);
    expect(nextBlock()).toBeNull();
    expect(document.querySelector(".engineFolder__warnings")).toBeNull();
    expect(screen.getByText("場所")).toBeTruthy();
    expect(screen.getByText("見つかったもの")).toBeTruthy();
    expect(screen.getByRole("button", { name: "ガイドを開く" })).toBeTruthy();
  });

  test("開き直すと、既定の開閉に戻る", async () => {
    await renderIndex(indexWithFolder("Suisho"));
    toggleFold(FOLDER);
    toggleFold(RULES);
    cleanup();

    await renderIndex(indexWithFolder("Suisho"));
    expect([isOpen(FOLDER), isOpen(CREATE), isOpen(RULES)]).toEqual([false, null, null]);
  });

  test("エンジンが0件なら、エンジンのフォルダと決まりを開き、作成は出さない", async () => {
    await renderIndex(index(true));

    expect([isOpen(FOLDER), isOpen(CREATE), isOpen(RULES)]).toEqual([true, null, true]);
  });

  test("読めなければ、エンジンのフォルダを開く", async () => {
    scanEngineRoot.mockRejectedValue("読めません");
    render(<EngineFolderSections />);

    await waitFor(() => expect(isOpen(FOLDER)).toBe(true));
  });

  test("やり残しが無く問題だけがあれば、エンジンのフォルダだけを開く", async () => {
    await renderIndex(indexWithFolder("Suisho", { evalFiles: 0 }));

    expect([isOpen(FOLDER), isOpen(CREATE), isOpen(RULES)]).toEqual([true, false, false]);
  });

  test("フォルダが0件なら作成を開き、作成が通っても開いたままにする", async () => {
    await renderIndex(indexWithEngine());
    expect([isOpen(FOLDER), isOpen(CREATE), isOpen(RULES)]).toEqual([true, true, true]);

    scanEngineRoot.mockResolvedValue(indexWithFolder("Suisho"));
    fireEvent.change(screen.getByPlaceholderText("名前を入力"), { target: { value: "Suisho" } });
    fireEvent.click(screen.getByRole("button", { name: "作成" }));

    await waitFor(() => expect(foundText()).toBe("エンジン 1件・評価関数と定跡のフォルダ 1件"));
    expect(createProfileDirs).toHaveBeenCalledWith(ENGINE_ROOT, "Suisho");
    expect([isOpen(FOLDER), isOpen(CREATE), isOpen(RULES)]).toEqual([true, true, true]);
  });

  test("一度閉じたら、やり残しができても閉じたままにする", async () => {
    await renderIndex(index(true));
    toggleFold(RULES);

    scanEngineRoot.mockResolvedValue(index(false));
    fireEvent.click(scanButton());
    await waitFor(() => expect(nextTitle()).toBe("engines/ フォルダを作成してください"));

    expect(isOpen(RULES)).toBe(false);
  });

  test("読み終えるまでは開かず、読み終えたら決める", async () => {
    let finish!: (index: EngineFilesIndex) => void;
    scanEngineRoot.mockReturnValue(new Promise((r) => (finish = r)));
    render(<EngineFolderSections />);
    expect(isOpen(FOLDER)).toBe(false);

    await act(async () => finish(index(true)));
    expect([isOpen(FOLDER), isOpen(RULES)]).toEqual([true, true]);
  });

  test("読み終える前にフォルダの節を開いても、決まりの節は既定で開く", async () => {
    let finish!: (index: EngineFilesIndex) => void;
    scanEngineRoot.mockReturnValue(new Promise((r) => (finish = r)));
    render(<EngineFolderSections />);
    toggleFold(FOLDER);

    await act(async () => finish(index(true)));

    expect([isOpen(FOLDER), isOpen(RULES)]).toEqual([true, true]);
  });

  test("作成を閉じた後で「名前を入力」を押すと、開いて欄へ運ぶ", async () => {
    await renderIndex(indexWithEngine());
    toggleFold(CREATE);
    expect(screen.queryByPlaceholderText("名前を入力")).toBeNull();

    fireEvent.click(next().getByRole("button", { name: "名前を入力" }));

    expect(isOpen(CREATE)).toBe(true);
    expect(document.activeElement).toBe(screen.getByPlaceholderText("名前を入力"));
  });

  test("作成の途中で閉じても、名前のせいで落ちたら開いて赤字を出す", async () => {
    await renderIndex(indexWithEngine());
    let finishCreate!: (created: CreateResult) => void;
    createProfileDirs.mockReturnValue(new Promise((r) => (finishCreate = r)));
    fireEvent.change(screen.getByPlaceholderText("名前を入力"), { target: { value: "a/b" } });
    fireEvent.click(screen.getByRole("button", { name: "作成" }));
    toggleFold(CREATE);

    await act(async () => {
      finishCreate({ success: false, error: { code: "invalid_name_separator" } });
    });

    expect(isOpen(CREATE)).toBe(true);
    expect(createError()).toBe("名前に / や \\ は使えません");
  });

  test("作成の途中でフォルダの節を閉じても、名前のせいで落ちたら開いて赤字を出す", async () => {
    await renderIndex(indexWithEngine());
    let finishCreate!: (created: CreateResult) => void;
    createProfileDirs.mockReturnValue(new Promise((r) => (finishCreate = r)));
    fireEvent.change(screen.getByPlaceholderText("名前を入力"), { target: { value: "a/b" } });
    fireEvent.click(screen.getByRole("button", { name: "作成" }));
    toggleFold(FOLDER);

    await act(async () => {
      finishCreate({ success: false, error: { code: "invalid_name_separator" } });
    });

    expect([isOpen(FOLDER), isOpen(CREATE)]).toEqual([true, true]);
    expect(createError()).toBe("名前に / や \\ は使えません");
  });
});

describe("タブの直下に並ぶ形", () => {
  test.each([
    ["閉じている", false, indexWithFolder("Suisho")],
    ["開いている", true, indexWithEngine()],
  ])("%s間も、後ろの節との区切りが引かれる", async (_, open, scanned) => {
    scanEngineRoot.mockResolvedValue(scanned);
    render(
      <div>
        <EngineFolderSections />
        <section className="sui-section" data-testid="after" />
      </div>,
    );
    await scanSettled();

    expect(isOpen(FOLDER)).toBe(open);
    expect(screen.getByTestId("after").matches(".sui-section + .sui-section")).toBe(true);
  });
});

describe("フォルダの決まり", () => {
  test("例の木は入れ子のリストで、ファイルは入っているフォルダの項目の中にある", async () => {
    await renderIndex(indexWithEngine());
    const tree = within(screen.getByRole("region", { name: RULES })).getByRole("list", {
      name: "例",
    });
    const pathOf = (name: string) => {
      const names: string[] = [];
      let item = within(tree).getByText(name).closest("li");
      while (item && tree.contains(item)) {
        names.unshift(item.querySelector(".folderRules__mono")!.textContent!);
        item = item.parentElement?.closest("li") ?? null;
      }
      return names;
    };

    expect(pathOf("nn.bin")).toEqual(["shogi-ai/", "suisho5/", "eval/", "nn.bin"]);
    expect(pathOf("user_book1.db")).toEqual(["shogi-ai/", "suisho5/", "book/", "user_book1.db"]);
  });

  test("置く場所の表と、eval_options.txt を eval/ に置くことを言う", async () => {
    await renderIndex(index(true));
    const rules = within(screen.getByRole("region", { name: RULES }));

    expect(
      rules.getAllByRole("row").map((row) => [...row.children].map((cell) => cell.textContent)),
    ).toEqual([
      ["置く場所", "置くもの", "例"],
      ["engines/", "エンジン", "YaneuraOu-…"],
      ["<名前>/eval/", "評価関数", "nn.bin"],
      ["<名前>/book/", "定跡（任意）", "user_book1.db"],
    ]);
    expect(rules.getByText(/eval_options\.txt は eval\/ に置きます。/)).toBeTruthy();
    expect(
      rules.getByText(/エンジンは engines\/ の直下か、1階層下のフォルダに置きます。/),
    ).toBeTruthy();
    expect(rules.getByText("評価関数の推奨設定（あれば）")).toBeTruthy();
  });
});

describe("評価関数と定跡のフォルダの作成の欄", () => {
  test("空の名前では呼ばず、作成のボタンも押せない", async () => {
    await renderIndex(indexWithEngine());
    const input = screen.getByPlaceholderText("名前を入力");

    expect((screen.getByRole("button", { name: "作成" }) as HTMLButtonElement).disabled).toBe(true);

    fireEvent.change(input, { target: { value: "   " } });
    fireEvent.keyDown(input, { key: "Enter" });
    await act(async () => {});

    expect(createProfileDirs).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(input);
  });

  test("Enter で作り、名前の前後の空白は落として渡す", async () => {
    await renderIndex(indexWithEngine());
    const input = screen.getByPlaceholderText("名前を入力");

    fireEvent.change(input, { target: { value: " Suisho " } });
    fireEvent.keyDown(input, { key: "Enter" });

    await waitFor(() => expect(createProfileDirs).toHaveBeenCalledWith(ENGINE_ROOT, "Suisho"));
  });

  test("Enter 以外のキーでは作らない", async () => {
    await renderIndex(indexWithEngine());
    const input = screen.getByPlaceholderText("名前を入力");

    fireEvent.change(input, { target: { value: "Suisho" } });
    fireEvent.keyDown(input, { key: "a" });
    await act(async () => {});

    expect(createProfileDirs).not.toHaveBeenCalled();
  });

  test("作っている間の Enter の連打は1回にまとめる", async () => {
    await renderIndex(indexWithEngine());
    const input = screen.getByPlaceholderText("名前を入力");
    createProfileDirs.mockReturnValue(new Promise(() => {}));

    fireEvent.change(input, { target: { value: "Suisho" } });
    fireEvent.keyDown(input, { key: "Enter" });
    fireEvent.keyDown(input, { key: "Enter" });
    fireEvent.keyDown(input, { key: "Enter" });
    await act(async () => {});

    expect(createProfileDirs).toHaveBeenCalledTimes(1);
  });

  test("打ち直すと前の赤字が消える", async () => {
    await renderIndex(indexWithEngine());
    const input = screen.getByPlaceholderText("名前を入力");
    createProfileDirs.mockResolvedValue({
      success: false,
      error: { code: "invalid_name_separator" },
    });

    fireEvent.change(input, { target: { value: "a/b" } });
    fireEvent.click(screen.getByRole("button", { name: "作成" }));
    await waitFor(() => expect(createError()).not.toBe(""));
    expect(input.getAttribute("aria-invalid")).toBe("true");

    fireEvent.change(input, { target: { value: "ab" } });
    expect(createError()).toBe("");
  });

  test("名前では直せない失敗は、作成の題で「次にやること」へ回す", async () => {
    await renderIndex(indexWithEngine());
    createProfileDirs.mockResolvedValue({ success: false, error: { code: "not_found" } });

    fireEvent.change(screen.getByPlaceholderText("名前を入力"), { target: { value: "Suisho" } });
    fireEvent.click(screen.getByRole("button", { name: "作成" }));

    await waitFor(() => expect(badgeText()).toBe("エラー"));
    expect(nextTitle()).toBe("フォルダを作成できませんでした");
    expect(createError()).toBe("");
    expect(notify).not.toHaveBeenCalled();
  });

  test("名前では直せない失敗でも、打った名前は残す", async () => {
    await renderIndex(indexWithEngine());
    const input = screen.getByPlaceholderText("名前を入力") as HTMLInputElement;
    createProfileDirs.mockResolvedValue({ success: false, error: { code: "already_exists" } });

    fireEvent.change(input, { target: { value: "Suisho" } });
    fireEvent.click(screen.getByRole("button", { name: "作成" }));

    await waitFor(() => expect(badgeText()).toBe("エラー"));
    expect(input.value).toBe("Suisho");
    expect(document.activeElement).not.toBe(input);
  });

  test("作れたらそのルートを読み直す", async () => {
    await renderIndex(indexWithEngine());
    scanEngineRoot.mockClear();

    fireEvent.change(screen.getByPlaceholderText("名前を入力"), { target: { value: "Suisho" } });
    fireEvent.click(screen.getByRole("button", { name: "作成" }));

    await waitFor(() => expect(scanEngineRoot).toHaveBeenCalledWith(ENGINE_ROOT));
  });
});

describe("エンジンのフォルダの場所", () => {
  test("走査は空白を落とした値で、開くとコピーは表示のままの値で渡す", async () => {
    const root = ` ${ENGINE_ROOT} `;
    engineRootValue.current = root;
    const writeText = vi.fn<(text: string) => Promise<void>>().mockResolvedValue();
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText } });

    await renderIndex(index(true));
    expect(scanEngineRoot).toHaveBeenCalledWith(ENGINE_ROOT);

    const main = within(screen.getByRole("region", { name: FOLDER }));
    fireEvent.click(main.getByRole("button", { name: "開く" }));
    await waitFor(() => expect(revealInFileManager).toHaveBeenCalledWith(root));

    fireEvent.click(main.getByRole("button", { name: "コピー" }));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith(root));
  });

  test("どの経路でも写せなければ、通知に出す", async () => {
    const writeText = vi.fn<(text: string) => Promise<void>>().mockRejectedValue(new Error("no"));
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText } });

    await renderIndex(index(true));
    const main = within(screen.getByRole("region", { name: FOLDER }));
    fireEvent.click(main.getByRole("button", { name: "コピー" }));

    await waitFor(() =>
      expect(notify).toHaveBeenCalledWith(
        expect.objectContaining({ title: "パスをコピーできませんでした" }),
      ),
    );
  });

  test("ルートが無ければ開くとコピーは押せない", () => {
    engineRootValue.current = "";
    render(<EngineFolderSections />);
    const main = within(screen.getByRole("region", { name: FOLDER }));

    expect((main.getByRole("button", { name: "開く" }) as HTMLButtonElement).disabled).toBe(true);
    expect((main.getByRole("button", { name: "コピー" }) as HTMLButtonElement).disabled).toBe(true);
  });

  test("開けなかったフォルダの名前を題に出し、鍵はパスごとに分ける", async () => {
    revealInFileManager.mockResolvedValue({ success: false, error: "no" });
    await renderIndex(index(true));
    const main = within(screen.getByRole("region", { name: FOLDER }));

    fireEvent.click(main.getByRole("button", { name: "開く" }));
    await waitFor(() => expect(notify).toHaveBeenCalledTimes(1));

    expect(notify.mock.calls[0][0]).toMatchObject({
      title: "エンジンのフォルダを開けませんでした",
      dedupeKey: `reveal:${ENGINE_ROOT}`,
    });
  });

  test("engines/ の作成が落ちても、読めていた engines/ の扱いを残す", async () => {
    await renderIndex(index(false));
    ensureEnginesDir.mockRejectedValue(new Error("作れません"));

    fireEvent.click(next().getByRole("button", { name: "engines/ を作成" }));

    await waitFor(() => expect(badgeText()).toBe("エラー"));
    expect(screen.getByRole("button", { name: "engines/ を作成" })).toBeTruthy();
    expect(foundText()).toBe("エンジン 0件・評価関数と定跡のフォルダ 0件");
  });
});

describe("エンジンのフォルダの文面", () => {
  test("ガイドを開くと、公式サイトのエンジンのガイドを開く", async () => {
    await renderIndex(index(true));

    expect(screen.getByText("置き方の手順は、公式サイトのガイドで説明しています。")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "ガイドを開く" }));

    await waitFor(() => expect(openOfficialSite).toHaveBeenCalledWith("engineRegister"));
  });

  test("どの状態でも、今の表と手順書と古い語を出さない", async () => {
    const states: (() => Promise<void>)[] = [
      async () => {
        engineRootValue.current = "";
        render(<EngineFolderSections />);
      },
      () => renderIndex(index(false)),
      () => renderIndex(index(true)),
      () => renderIndex(indexWithEngine()),
      () => renderIndex(indexWithFolder("Suisho", { evalFiles: 0 })),
      async () => {
        await renderIndex(indexWithFolder("Suisho"));
        toggleFold(FOLDER);
        toggleFold(RULES);
      },
      async () => {
        scanEngineRoot.mockRejectedValue("読めません");
        render(<EngineFolderSections />);
        await waitFor(() => expect(badgeText()).toBe("エラー"));
      },
    ];
    for (const show of states) {
      cleanup();
      engineRootValue.current = ENGINE_ROOT;
      await show();
      const text = document.body.textContent ?? "";
      const labels = [...document.querySelectorAll("[aria-label], [placeholder], [title]")]
        .map((el) =>
          ["aria-label", "placeholder", "title"].map((name) => el.getAttribute(name)).join(" "),
        )
        .join(" ");
      for (const old of ["AI ライブラリ", "AI フォルダ", "AI 名", "検出されたAI"]) {
        expect(text + labels).not.toContain(old);
      }
      for (const removed of ["現在の状態", "セットアップ手順", "詳しい手順", "診断中"]) {
        expect(text).not.toContain(removed);
      }
    }
  });

  test("フォルダ名がプリセットの名前になるとは言わない", async () => {
    await renderIndex(indexWithEngine());

    expect(screen.queryByText(/プリセット名/)).toBeNull();
  });
});
