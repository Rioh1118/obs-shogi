// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { act, cleanup, render } from "@testing-library/react";

import type {
  EnginePreset,
  EnginePresetsContextType,
  LoadedPresets,
} from "@/entities/engine-presets/model/types";
import { Err, Ok, type AsyncResult } from "@/shared/lib/result";

const loadPresets = vi.fn<() => Promise<LoadedPresets>>();
const savePresets = vi.fn<(presets: EnginePreset[], rev: string | null) => Promise<string>>();

vi.mock(
  "@/entities/engine-presets/api/presets",
  async (importActual) =>
    ({
      ...(await importActual<typeof import("@/entities/engine-presets/api/presets")>()),
      loadPresets: () => loadPresets(),
      savePresets: (presets: EnginePreset[], rev: string | null) => savePresets(presets, rev),
    }) satisfies typeof import("@/entities/engine-presets/api/presets"),
);
const appConfig = { isLoading: false, lastPresetId: "a" };
const setLastPresetId = vi.fn<(id: string | null) => AsyncResult<void, string>>();
vi.mock(
  "@/entities/app-config",
  async (importActual) =>
    ({
      ...(await importActual<typeof import("@/entities/app-config")>()),
      useAppConfig: () =>
        ({
          config: appConfig.isLoading
            ? null
            : { last_preset_id: appConfig.lastPresetId, engine_root: "/ai" },
          isLoading: appConfig.isLoading,
          setLastPresetId,
        }) as unknown as ReturnType<typeof import("@/entities/app-config").useAppConfig>,
    }) satisfies typeof import("@/entities/app-config"),
);

const { EnginePresetsProvider } = await import("@/entities/engine-presets/model/provider");
const { useEnginePresets } = await import("@/entities/engine-presets/model/useEnginePresets");

const PRESET: EnginePreset = {
  id: "a",
  label: "水匠",
  profileName: "suisho",
  enginePath: "/ai/engines/yaneuraou",
  evalFilePath: "/ai/suisho/eval/nn.bin",
  bookEnabled: false,
  bookFilePath: null,
  options: {},
};

function loaded(overrides: Partial<LoadedPresets> = {}): LoadedPresets {
  return {
    presets: [PRESET],
    revision: "r1",
    writable: true,
    unreadableCount: 0,
    loadNotice: null,
    ...overrides,
  };
}

async function mount() {
  let ctx!: EnginePresetsContextType;
  function Probe() {
    ctx = useEnginePresets();
    return null;
  }
  await act(async () => {
    render(
      <EnginePresetsProvider>
        <Probe />
      </EnginePresetsProvider>,
    );
  });
  return () => ctx;
}

beforeEach(() => {
  appConfig.isLoading = false;
  appConfig.lastPresetId = "a";
  setLastPresetId.mockReset().mockResolvedValue(Ok(undefined));
  loadPresets.mockReset();
  savePresets.mockReset();
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("起動", () => {
  test("設定の読み込みを待たずにプリセットを読み始め、選ぶのは設定が揃ってから", async () => {
    appConfig.isLoading = true;
    loadPresets.mockResolvedValue(loaded());
    let ctx!: EnginePresetsContextType;
    function Probe() {
      ctx = useEnginePresets();
      return null;
    }
    const tree = () => (
      <EnginePresetsProvider>
        <Probe />
      </EnginePresetsProvider>
    );
    let view!: ReturnType<typeof render>;
    await act(async () => {
      view = render(tree());
    });
    expect(loadPresets).toHaveBeenCalledTimes(1);
    expect(ctx.state.selectedPresetId).toBeNull();

    appConfig.isLoading = false;
    await act(async () => {
      view.rerender(tree());
    });
    expect(loadPresets).toHaveBeenCalledTimes(1);
    expect(ctx.state.selectedPresetId).toBe("a");
  });
});

describe("プリセットの保存は、書けてから画面に反映する", () => {
  test("保存が断られたら、画面は変えずに理由を残す", async () => {
    loadPresets.mockResolvedValue(loaded());
    savePresets.mockRejectedValue({ kind: "conflict", message: "changed" });
    const ctx = await mount();

    let result: boolean | undefined;
    await act(async () => {
      result = await ctx().updatePreset("a", { label: "書けなかった名前" });
    });

    expect(result).toBe(false);
    expect(ctx().state.presets[0].label).toBe("水匠");
    expect(ctx().state.saveFailure?.kind).toBe("conflict");
  });

  test("作成・削除も書けなければ画面に出さない", async () => {
    loadPresets.mockResolvedValue(loaded());
    savePresets.mockRejectedValue({ kind: "io", message: "disk full" });
    const ctx = await mount();

    await act(async () => {
      expect(await ctx().createPreset({ label: "新規" })).toBeNull();
      expect(await ctx().deletePreset("a")).toBe(false);
    });

    expect(ctx().state.presets.map((p) => p.id)).toEqual(["a"]);
  });

  test("読んだ版を保存に渡し、書けたら版を差し替える", async () => {
    loadPresets.mockResolvedValue(loaded({ revision: "r1" }));
    savePresets.mockResolvedValueOnce("r2").mockResolvedValueOnce("r3");
    const ctx = await mount();

    await act(async () => {
      await ctx().updatePreset("a", { label: "1回目" });
      await ctx().updatePreset("a", { label: "2回目" });
    });

    expect(savePresets.mock.calls.map((call) => call[1])).toEqual(["r1", "r2"]);
    expect(ctx().state.presets[0].label).toBe("2回目");
    expect(ctx().state.saveFailure).toBeNull();
  });

  test("描画を挟まずに続けた変更は、どちらも残る", async () => {
    loadPresets.mockResolvedValue(loaded({ revision: "r1" }));
    savePresets.mockResolvedValueOnce("r2").mockResolvedValueOnce("r3");
    const ctx = await mount();
    const { updatePreset } = ctx();

    await act(async () => {
      await updatePreset("a", { label: "新しい名前" });
      await updatePreset("a", { profileName: "naoetsu" });
    });

    const written = savePresets.mock.calls[1][0][0];
    expect(written.label).toBe("新しい名前");
    expect(written.profileName).toBe("naoetsu");
    expect(ctx().state.presets[0]).toMatchObject({ label: "新しい名前", profileName: "naoetsu" });
  });

  test("同時に呼んだ変更は1本ずつ通り、どちらも書ける", async () => {
    let disk = "r1";
    let n = 1;
    loadPresets.mockResolvedValue(loaded({ revision: "r1" }));
    savePresets.mockImplementation(async (_presets, rev) => {
      if (rev !== disk) throw { kind: "conflict", message: "changed" };
      disk = `r${++n}`;
      return disk;
    });
    const ctx = await mount();
    const { createPreset } = ctx();

    let made: unknown[] = [];
    await act(async () => {
      made = await Promise.all([createPreset({ label: "1" }), createPreset({ label: "2" })]);
    });

    expect(made.every((p) => p !== null)).toBe(true);
    expect(ctx().state.presets.map((p) => p.label)).toEqual(["水匠", "1", "2"]);
    expect(ctx().state.saveFailure).toBeNull();
  });
});

describe("初回の読み込みで書いた既定の1件", () => {
  test("書いた版で次の保存を行う", async () => {
    loadPresets.mockResolvedValue(loaded({ presets: [], revision: null }));
    savePresets.mockResolvedValueOnce("r1").mockResolvedValueOnce("r2");
    const ctx = await mount();
    const id = ctx().state.presets[0].id;

    await act(async () => {
      await ctx().updatePreset(id, { label: "変えた名前" });
    });

    expect(savePresets.mock.calls.map((call) => call[1])).toEqual([null, "r1"]);
  });
});

describe("プリセットの複製", () => {
  test("新しい id と名前で末尾に足し、複製を選ぶ", async () => {
    loadPresets.mockResolvedValue(loaded());
    savePresets.mockResolvedValue("r2");
    const ctx = await mount();

    let copy: EnginePreset | null = null;
    await act(async () => {
      copy = await ctx().duplicatePreset("a");
    });

    const presets = ctx().state.presets;
    expect(presets.map((p) => p.label)).toEqual(["水匠", "水匠 (copy)"]);
    expect(presets[1].id).not.toBe("a");
    expect(ctx().state.selectedPresetId).toBe(presets[1].id);
    expect(copy).toBe(presets[1]);
  });

  test("入れ子の欄も元と共有しない", async () => {
    const analysis = { mateSearch: true };
    const definitions = [{ name: "Threads", type: "button" as const }];
    const original = { ...PRESET, analysis, definitions };
    loadPresets.mockResolvedValue(loaded({ presets: [original] }));
    savePresets.mockResolvedValue("r2");
    const ctx = await mount();

    let copy: EnginePreset | null = null;
    await act(async () => {
      copy = await ctx().duplicatePreset("a");
    });

    const made = copy as unknown as EnginePreset;
    expect(made.definitions).toEqual(definitions);
    expect(made.definitions).not.toBe(ctx().state.presets[0].definitions);
  });

  test("読み込んだ一覧で中身が同じ定義は、1つの配列にまとめて持つ", async () => {
    const definitions = () => [{ name: "Threads", type: "button" as const }];
    loadPresets.mockResolvedValue(
      loaded({
        presets: [
          { ...PRESET, id: "a", definitions: definitions() },
          { ...PRESET, id: "b", definitions: definitions() },
        ],
      }),
    );
    const ctx = await mount();

    const [a, b] = ctx().state.presets;
    expect(b!.definitions).toBe(a!.definitions);
  });

  test("元が無ければ何も書かない", async () => {
    loadPresets.mockResolvedValue(loaded());
    const ctx = await mount();

    await act(async () => {
      expect(await ctx().duplicatePreset("missing")).toBeNull();
    });

    expect(savePresets).not.toHaveBeenCalled();
  });
});

describe("書けないファイルには書かない", () => {
  test("書けない状態で開いたら、0件でも既定の1件を書かず、変更も断る", async () => {
    loadPresets.mockResolvedValue(
      loaded({
        presets: [],
        revision: null,
        writable: false,
        loadNotice: { kind: "unreadable", reason: "EACCES" },
      }),
    );
    const ctx = await mount();

    expect(savePresets).not.toHaveBeenCalled();
    expect(ctx().state.writable).toBe(false);
    expect(ctx().state.loadNotice?.kind).toBe("unreadable");

    await act(async () => {
      expect(await ctx().createPreset()).toBeNull();
    });
    expect(savePresets).not.toHaveBeenCalled();
    expect(ctx().state.saveFailure?.kind).toBe("readOnly");
  });

  test("0件で開いて既定の1件を書けなかったら、その理由が残る", async () => {
    loadPresets.mockResolvedValue(loaded({ presets: [], revision: null }));
    savePresets.mockRejectedValue({ kind: "io", message: "EACCES" });
    const ctx = await mount();

    expect(ctx().state.presets).toHaveLength(0);
    expect(ctx().state.saveFailure?.kind).toBe("io");
  });

  test("書ける状態で0件なら、既定の1件を書いてから出す", async () => {
    loadPresets.mockResolvedValue(loaded({ presets: [], revision: null }));
    savePresets.mockResolvedValue("r1");
    const ctx = await mount();

    expect(savePresets).toHaveBeenCalledTimes(1);
    expect(savePresets.mock.calls[0][1]).toBeNull();
    expect(ctx().state.presets).toHaveLength(1);
  });
});

describe("選択の保存", () => {
  test("保存できなくても選択は変わり、理由が残る。次に保存できたら消える", async () => {
    loadPresets.mockResolvedValue(loaded({ presets: [PRESET, { ...PRESET, id: "b" }] }));
    const ctx = await mount();
    setLastPresetId.mockResolvedValueOnce(Err("書けない"));

    await act(() => ctx().selectPreset("b"));

    expect(ctx().state.selectedPresetId).toBe("b");
    expect(ctx().state.selectionSaveFailure).toEqual({ reason: "書けない" });

    await act(() => ctx().selectPreset("a"));

    expect(ctx().state.selectionSaveFailure).toBeNull();
  });

  test("起動時に自動で変えた選択を保存できなくても、一覧を読み込んで、理由が残る", async () => {
    appConfig.lastPresetId = "消えたプリセット";
    loadPresets.mockResolvedValue(loaded());
    setLastPresetId.mockResolvedValue(Err("書けない"));

    const ctx = await mount();

    expect(ctx().state.status).toBe("ok");
    expect(ctx().state.selectedPresetId).toBe("a");
    expect(ctx().state.selectionSaveFailure).toEqual({ reason: "書けない" });
  });
});
