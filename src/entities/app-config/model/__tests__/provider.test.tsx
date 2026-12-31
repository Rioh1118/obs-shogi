// @vitest-environment happy-dom
import {
  act,
  cleanup,
  fireEvent,
  render,
  renderHook,
  screen,
  waitFor,
} from "@testing-library/react";
import { useRef, useState, type ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { AppConfigProvider } from "@/entities/app-config/model/provider";
import { useAppConfig } from "@/entities/app-config/model/useAppConfig";
import type { AppConfig } from "@/entities/app-config/model/types";

let disk: AppConfig = { root_dir: "/old", engine_root: null };
const loadConfig = vi.fn();
const saveConfig = vi.fn();
const setRootDirApi = vi.fn();
const chooseRootDirApi = vi.fn();
const chooseEngineRootApi = vi.fn();

vi.mock("@/entities/app-config/api/config", () => ({
  loadConfig: (...args: unknown[]) => loadConfig(...args),
  saveConfig: (...args: unknown[]) => saveConfig(...args),
  backupBrokenConfig: vi.fn(),
}));

vi.mock("@/entities/app-config/api/directories", () => ({
  setRootDir: (...args: unknown[]) => setRootDirApi(...args),
  chooseRootDir: (...args: unknown[]) => chooseRootDirApi(...args),
  chooseEngineRoot: (...args: unknown[]) => chooseEngineRootApi(...args),
}));

function Probe() {
  const { isLoading, error, setRootDir, chooseRootDir } = useAppConfig();
  return (
    <div>
      <span data-testid="loading">{String(isLoading)}</span>
      <span data-testid="error">{error?.title ?? "-"}</span>
      <button
        data-testid="set"
        onClick={() => {
          void setRootDir("/next");
        }}
      >
        set
      </button>
      <button
        data-testid="choose"
        onClick={() => {
          void chooseRootDir({ force: true });
        }}
      >
        choose
      </button>
    </div>
  );
}

function loadingText() {
  return screen.getByTestId("loading").textContent;
}

function DisplayProbe() {
  const { setDisplayConfig } = useAppConfig();
  return (
    <div>
      <button
        data-testid="startup"
        onClick={() => {
          void setDisplayConfig({ dock_startup_tab: "analysis" }); // async-result-ignored: 保存した内容だけを検査するので、結果を使用しない
        }}
      >
        startup
      </button>
      <button
        data-testid="gauge"
        onClick={() => {
          void setDisplayConfig({ show_evaluation_bar: true }); // async-result-ignored: 保存した内容だけを検査するので、結果を使用しない
        }}
      >
        gauge
      </button>
    </div>
  );
}

function StalePresetProbe() {
  const { config, setLastPresetId } = useAppConfig();
  const captured = useRef<typeof setLastPresetId | null>(null);
  if (config && !captured.current) captured.current = setLastPresetId;
  return (
    <button
      data-testid="preset"
      onClick={() => {
        void captured.current?.("preset-1");
      }}
    >
      preset
    </button>
  );
}

async function mountAndFail() {
  setRootDirApi.mockRejectedValue(new Error("書けない"));

  render(
    <AppConfigProvider>
      <Probe />
    </AppConfigProvider>,
  );
  await waitFor(() => expect(loadingText()).toBe("false"));

  fireEvent.click(screen.getByTestId("set"));
  expect(loadingText()).toBe("true");
}

describe("AppConfigProvider", () => {
  afterEach(cleanup);

  beforeEach(() => {
    loadConfig.mockReset();
    saveConfig.mockReset();
    setRootDirApi.mockReset();
    disk = { root_dir: "/old", engine_root: null };
    loadConfig.mockImplementation(async () => ({ ...disk }));
    saveConfig.mockImplementation(async (next: AppConfig) => {
      disk = { ...next };
    });
  });

  it("設定の更新に失敗しても isLoading を降ろす", async () => {
    await mountAndFail();

    await waitFor(() => expect(loadingText()).toBe("false"));
  });

  it("選び直しを取り消しても、元の失敗の理由を消さない", async () => {
    loadConfig.mockRejectedValue(new Error("壊れている"));
    chooseRootDirApi.mockResolvedValue(null);

    render(
      <AppConfigProvider>
        <Probe />
      </AppConfigProvider>,
    );
    await waitFor(() =>
      expect(screen.getByTestId("error").textContent).toContain("設定を読み込めませんでした"),
    );

    fireEvent.click(screen.getByTestId("choose"));
    await waitFor(() => expect(loadingText()).toBe("false"));

    expect(screen.getByTestId("error").textContent).toContain("設定を読み込めませんでした");
    expect(screen.getByTestId("error").textContent).not.toContain(
      "ワークスペースを開けませんでした",
    );
  });

  it("保存が返る前に押した2件目が、1件目の欄を消さない", async () => {
    let release: () => void = () => {};
    const write = saveConfig.getMockImplementation()!;
    saveConfig.mockImplementation(
      (next: AppConfig) =>
        new Promise<void>((resolve) => {
          release = () => {
            void write(next);
            resolve();
          };
        }),
    );

    render(
      <AppConfigProvider>
        <DisplayProbe />
      </AppConfigProvider>,
    );
    await waitFor(() => expect(loadConfig).toHaveBeenCalled());

    fireEvent.click(screen.getByTestId("startup"));
    await waitFor(() => expect(saveConfig).toHaveBeenCalledTimes(1));
    fireEvent.click(screen.getByTestId("gauge"));
    await act(async () => {});
    expect(saveConfig).toHaveBeenCalledTimes(1);

    release();
    await waitFor(() => expect(saveConfig).toHaveBeenCalledTimes(2));

    expect(saveConfig.mock.calls[1][0]).toMatchObject({
      dock_startup_tab: "analysis",
      show_evaluation_bar: true,
    });
  });

  it("間に別の書き手が挟まっても、その欄を書き戻さない", async () => {
    setRootDirApi.mockImplementation(async (next: string) => {
      disk = { ...disk, root_dir: next };
    });

    render(
      <AppConfigProvider>
        <DisplayProbe />
        <Probe />
      </AppConfigProvider>,
    );
    await waitFor(() => expect(loadConfig).toHaveBeenCalled());

    fireEvent.click(screen.getByTestId("gauge"));
    await waitFor(() => expect(saveConfig).toHaveBeenCalledTimes(1));

    fireEvent.click(screen.getByTestId("set"));
    await waitFor(() => expect(disk.root_dir).toBe("/next"));

    fireEvent.click(screen.getByTestId("startup"));
    await waitFor(() => expect(saveConfig).toHaveBeenCalledTimes(2));

    expect(disk.root_dir).toBe("/next");
    expect(disk.show_evaluation_bar).toBe(true);
    expect(disk.dock_startup_tab).toBe("analysis");
  });

  it("表示の設定の保存と重なったワークスペースの差し替えを、書き戻さない", async () => {
    setRootDirApi.mockImplementation(async (next: string) => {
      disk = { ...disk, root_dir: next };
    });
    let release: () => void = () => {};
    const write = saveConfig.getMockImplementation()!;
    saveConfig.mockImplementationOnce(
      (next: AppConfig) =>
        new Promise<void>((resolve) => {
          release = () => {
            void write(next);
            resolve();
          };
        }),
    );

    render(
      <AppConfigProvider>
        <DisplayProbe />
        <Probe />
      </AppConfigProvider>,
    );
    await waitFor(() => expect(loadingText()).toBe("false"));

    fireEvent.click(screen.getByTestId("gauge"));
    await waitFor(() => expect(saveConfig).toHaveBeenCalledTimes(1));
    fireEvent.click(screen.getByTestId("set"));
    await act(async () => {});
    expect(setRootDirApi).not.toHaveBeenCalled();

    release();
    await waitFor(() => expect(disk.root_dir).toBe("/next"));
    expect(disk.show_evaluation_bar).toBe(true);
  });

  it("使うプリセットの保存が、描画より後に書かれた欄を書き戻さない", async () => {
    render(
      <AppConfigProvider>
        <DisplayProbe />
        <StalePresetProbe />
      </AppConfigProvider>,
    );
    await waitFor(() => expect(loadConfig).toHaveBeenCalled());
    await waitFor(() => expect(screen.getByTestId("preset")).toBeTruthy());
    await act(async () => {});

    fireEvent.click(screen.getByTestId("gauge"));
    await waitFor(() => expect(disk.show_evaluation_bar).toBe(true));

    fireEvent.click(screen.getByTestId("preset"));
    await waitFor(() => expect(disk.last_preset_id).toBe("preset-1"));

    expect(disk.show_evaluation_bar).toBe(true);
  });

  it("関係のない設定を保存しても、setLastPresetId は同じ関数のまま", async () => {
    const wrapper = ({ children }: { children: ReactNode }) => (
      <AppConfigProvider>{children}</AppConfigProvider>
    );
    const { result } = renderHook(() => useAppConfig(), { wrapper });
    await waitFor(() => expect(result.current.config).not.toBeNull());
    const before = result.current.setLastPresetId;

    await act(async () => {
      await result.current.setDisplayConfig({ show_evaluation_bar: true });
    });

    expect(disk.show_evaluation_bar).toBe(true);
    expect(result.current.setLastPresetId).toBe(before);
  });

  it("関係のない設定を保存しても、ワークスペースを選ぶ関数は同じまま", async () => {
    const wrapper = ({ children }: { children: ReactNode }) => (
      <AppConfigProvider>{children}</AppConfigProvider>
    );
    const { result } = renderHook(() => useAppConfig(), { wrapper });
    await waitFor(() => expect(result.current.config).not.toBeNull());
    const { setRootDir, chooseRootDir, chooseEngineRoot } = result.current;

    await act(async () => {
      await result.current.setDisplayConfig({ show_evaluation_bar: true });
    });

    expect(result.current.setRootDir).toBe(setRootDir);
    expect(result.current.chooseRootDir).toBe(chooseRootDir);
    expect(result.current.chooseEngineRoot).toBe(chooseEngineRoot);
  });

  it("親が描き直しても、設定が同じなら値は同じまま", async () => {
    let rerenderParent: () => void = () => {};
    function Parent({ children }: { children: ReactNode }) {
      const [, setTick] = useState(0);
      rerenderParent = () => setTick((n) => n + 1);
      return <AppConfigProvider>{children}</AppConfigProvider>;
    }
    const { result } = renderHook(() => useAppConfig(), { wrapper: Parent });
    await waitFor(() => expect(result.current.config).not.toBeNull());
    const before = result.current;

    act(() => rerenderParent());

    expect(result.current).toBe(before);
  });

  it("設定の更新の失敗を error に積まない", async () => {
    await mountAndFail();

    await waitFor(() => expect(loadingText()).toBe("false"));
    expect(screen.getByTestId("error").textContent).toBe("-");
  });
});

describe("成否の返し方", () => {
  function wrapper({ children }: { children: ReactNode }) {
    return <AppConfigProvider>{children}</AppConfigProvider>;
  }

  async function mounted() {
    const view = renderHook(() => useAppConfig(), { wrapper });
    await waitFor(() => expect(view.result.current.isLoading).toBe(false));
    return view;
  }

  afterEach(cleanup);

  beforeEach(() => {
    loadConfig.mockReset();
    saveConfig.mockReset();
    setRootDirApi.mockReset();
    chooseRootDirApi.mockReset();
    chooseEngineRootApi.mockReset();
    disk = { root_dir: "/old", engine_root: null };
    loadConfig.mockImplementation(async () => ({ ...disk }));
    saveConfig.mockImplementation(async (next: AppConfig) => {
      disk = { ...next };
    });
  });

  it("起動時に読めなければ error に積み、config は null のまま", async () => {
    loadConfig.mockRejectedValue("壊れている");
    const view = await mounted();

    expect(view.result.current.config).toBeNull();
    expect(view.result.current.error?.detail).toContain("壊れている");
  });

  it("ワークスペースを選べたら読み直して、選んだ先を返す", async () => {
    const view = await mounted();
    chooseRootDirApi.mockImplementation(async () => {
      disk = { ...disk, root_dir: "/picked" };
      return "/picked";
    });

    let picked: unknown;
    await act(async () => {
      picked = await view.result.current.chooseRootDir({ force: true });
    });

    expect(picked).toEqual({ success: true, data: "/picked" });
    expect(chooseRootDirApi).toHaveBeenCalledWith({ force: true });
    expect(view.result.current.config?.root_dir).toBe("/picked");
  });

  it("ワークスペースを選べなければ Err で返し、error に積まず、前の設定を残す", async () => {
    const view = await mounted();
    chooseRootDirApi.mockRejectedValue("書けない");

    const before = view.result.current.config;
    let picked: unknown;
    await act(async () => {
      picked = await view.result.current.chooseRootDir();
    });

    expect(picked).toEqual({ success: false, error: "書けない" });
    expect(view.result.current.error).toBeNull();
    expect(view.result.current.isLoading).toBe(false);
    expect(view.result.current.config).toBe(before);
  });

  it("エンジンのフォルダを選べたら読み直して、選んだ先を Ok で返す", async () => {
    const view = await mounted();
    chooseEngineRootApi.mockImplementation(async () => {
      disk = { ...disk, engine_root: "/ai" };
      return "/ai";
    });

    let result: unknown;
    await act(async () => {
      result = await view.result.current.chooseEngineRoot({ force: true });
    });

    expect(result).toEqual({ success: true, data: "/ai" });
    expect(chooseEngineRootApi).toHaveBeenCalledWith({ force: true });
    expect(view.result.current.config?.engine_root).toBe("/ai");
  });

  it("エンジンのフォルダの選択の取り消しは Ok(null) で、読み直さない", async () => {
    const view = await mounted();
    chooseEngineRootApi.mockResolvedValue(null);
    const reads = loadConfig.mock.calls.length;

    let result: unknown;
    await act(async () => {
      result = await view.result.current.chooseEngineRoot();
    });

    expect(result).toEqual({ success: true, data: null });
    expect(loadConfig.mock.calls.length).toBe(reads);
  });

  it("エンジンのフォルダを選べなければ Err で返し、error に積まず、isLoading を降ろす", async () => {
    const view = await mounted();
    chooseEngineRootApi.mockImplementation(async () => {
      await loadConfig();
      throw new Error("書けない");
    });

    let result: { success: boolean; error?: string } | undefined;
    await act(async () => {
      result = await view.result.current.chooseEngineRoot();
    });

    expect(result?.success).toBe(false);
    expect(result?.error).toBe("Error: 書けない");
    expect(view.result.current.error).toBeNull();
    expect(view.result.current.isLoading).toBe(false);
  });

  it("ワークスペースの差し替えが通れば読み直して Ok を返す", async () => {
    const view = await mounted();
    setRootDirApi.mockImplementation(async (next: string) => {
      disk = { ...disk, root_dir: next };
    });

    let result: unknown;
    await act(async () => {
      result = await view.result.current.setRootDir("/next");
    });

    expect(result).toEqual({ success: true, data: undefined });
    expect(view.result.current.config?.root_dir).toBe("/next");
  });

  it("使うプリセットを書けたら config へ載せる", async () => {
    const view = await mounted();

    await act(async () => {
      await view.result.current.setLastPresetId("preset-1");
    });

    expect(disk.last_preset_id).toBe("preset-1");
    expect(view.result.current.config?.last_preset_id).toBe("preset-1");
    expect(view.result.current.isLoading).toBe(false);
  });

  it("使うプリセットの保存は、ファイルを読めなければ書かずに Err を返し、error に積まない", async () => {
    const view = await mounted();
    loadConfig.mockRejectedValue("壊れている");

    let saved: unknown;
    await act(async () => {
      saved = await view.result.current.setLastPresetId("preset-1");
    });

    expect(saveConfig).not.toHaveBeenCalled();
    expect(saved).toEqual({ success: false, error: "壊れている" });
    expect(view.result.current.error).toBeNull();
  });

  it("使うプリセットを書けなければ Err を返し、error に積まない", async () => {
    const view = await mounted();
    saveConfig.mockRejectedValue("書けない");

    let saved: unknown;
    await act(async () => {
      saved = await view.result.current.setLastPresetId("preset-1");
    });

    expect(saved).toEqual({ success: false, error: "書けない" });
    expect(view.result.current.error).toBeNull();
    expect(view.result.current.isLoading).toBe(false);
  });

  it("表示の設定を書けなければ Err を返し、次の書き込みは通る", async () => {
    const view = await mounted();
    saveConfig.mockRejectedValueOnce("書けない");

    let failed: { success: boolean; error?: string } | undefined;
    await act(async () => {
      failed = await view.result.current.setDisplayConfig({ show_evaluation_bar: true });
    });
    expect(failed?.success).toBe(false);
    expect(failed?.error).toContain("書けない");
    expect(view.result.current.error).toBeNull();

    let retried: unknown;
    await act(async () => {
      retried = await view.result.current.setDisplayConfig({ show_evaluation_bar: true });
    });
    expect(retried).toEqual({ success: true, data: undefined });
    expect(disk.show_evaluation_bar).toBe(true);
    expect(view.result.current.config?.show_evaluation_bar).toBe(true);
  });
});

describe("useAppConfig", () => {
  it("provider の外では投げる", () => {
    expect(() => renderHook(() => useAppConfig())).toThrow("AppConfigProvider");
  });
});
