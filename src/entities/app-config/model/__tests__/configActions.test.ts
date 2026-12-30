import { beforeEach, describe, expect, it, vi } from "vitest";

import type { AppConfig } from "@/entities/app-config/model/types";

const api = vi.hoisted(() => ({
  loadConfig: vi.fn(),
  saveConfig: vi.fn(),
  chooseEngineRoot: vi.fn(),
}));

vi.mock(
  "@/entities/app-config/api/config",
  () =>
    ({
      loadConfig: api.loadConfig,
      saveConfig: api.saveConfig,
      backupBrokenConfig: vi.fn(),
    }) satisfies typeof import("@/entities/app-config/api/config"),
);
vi.mock(
  "@/entities/app-config/api/directories",
  () =>
    ({
      chooseEngineRoot: api.chooseEngineRoot,
      chooseRootDir: vi.fn(),
      setRootDir: vi.fn(),
    }) satisfies typeof import("@/entities/app-config/api/directories"),
);

const { createConfigActions } = await import("@/entities/app-config/model/configActions");
const { configReducer } = await import("@/entities/app-config/model/configState");

const CONFIG: AppConfig = { root_dir: "/w", engine_root: null };

function setUp() {
  const dispatch = vi.fn();
  return { dispatch, ...createConfigActions(dispatch) };
}

beforeEach(() => {
  vi.resetAllMocks();
  api.loadConfig.mockResolvedValue(CONFIG);
});

describe("起動した時点の読み込み", () => {
  it("取り消した後は、成功も失敗も状態に反映しない", async () => {
    for (const answer of [Promise.resolve(CONFIG), Promise.reject(new Error("壊れている"))]) {
      api.loadConfig.mockReturnValueOnce(answer);
      const { dispatch, loadAtStartup } = setUp();

      loadAtStartup()();
      await answer.catch(() => null);
      await Promise.resolve();

      expect(dispatch.mock.calls).toEqual([[{ type: "loading" }]]);
    }
  });
});

describe("状態の変化", () => {
  it("エンジンのフォルダを保存した後の読み込みに失敗すると、読み込み中を終了する", async () => {
    api.chooseEngineRoot.mockResolvedValue("/ai");
    api.loadConfig.mockRejectedValue("壊れている");
    const { dispatch, actions } = setUp();

    await expect(actions.chooseEngineRoot()).resolves.toEqual({
      success: false,
      error: "壊れている",
    });
    expect(dispatch.mock.calls).toEqual([[{ type: "loading" }], [{ type: "settled" }]]);
  });

  it("使うプリセットを保存する間は、読み込み中にする", async () => {
    const { dispatch, actions } = setUp();

    await actions.setLastPresetId("p");

    expect(dispatch.mock.calls).toEqual([
      [{ type: "loading" }],
      [{ type: "loaded", payload: { ...CONFIG, last_preset_id: "p" } }],
    ]);
  });

  it("読み込みを開始すると、前の失敗の文を消す", () => {
    const error = { title: "失敗", hint: "", detail: "" };
    const failed = { config: CONFIG, isLoading: false, error };
    expect(configReducer(failed, { type: "loading" })).toEqual({
      config: CONFIG,
      isLoading: true,
      error: null,
    });
  });
});

it("失敗の文に設定の種類を含めるのは、表示の設定だけである", async () => {
  api.saveConfig.mockRejectedValue("書けない");
  const { actions } = setUp();

  const failures = await Promise.all([
    actions.setDisplayConfig({}),
    actions.setMateSearchConfig({}),
    actions.setGameStartConfig({}),
    actions.setSaveDirConfig({}),
  ]);

  expect(failures.map((result) => !result.success && result.error)).toEqual([
    "表示の設定を保存できませんでした: 書けない",
    "書けない",
    "書けない",
    "書けない",
  ]);
});
