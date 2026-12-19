// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { act, cleanup, render } from "@testing-library/react";

import type {
  EnginePreset,
  EnginePresetsContextType,
  LoadedPresets,
} from "@/entities/engine-presets/model/types";

/**
 * プリセットの読み書き（`docs/state-transitions/presets-file.md` の「保存」）。
 *
 * **画面に出ている内容は、ディスクに書けた内容。** 書けなかった変更を画面にだけ残すと、
 * 次に開いたときに黙って消える（`failure-surfacing.md` の F-5）。
 */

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
// 読むのは `config` の2欄と `isLoading` と `setLastPresetId` だけ
const appConfig = { isLoading: false };
vi.mock(
  "@/entities/app-config",
  async (importActual) =>
    ({
      ...(await importActual<typeof import("@/entities/app-config")>()),
      useAppConfig: () =>
        ({
          config: appConfig.isLoading ? null : { last_preset_id: "a", ai_root: "/ai" },
          isLoading: appConfig.isLoading,
          setLastPresetId: async () => {},
        }) as unknown as ReturnType<typeof import("@/entities/app-config").useAppConfig>,
    }) satisfies typeof import("@/entities/app-config"),
);

const { EnginePresetsProvider } = await import("@/entities/engine-presets/model/provider");
const { useEnginePresets } = await import("@/entities/engine-presets/model/useEnginePresets");

const PRESET: EnginePreset = {
  id: "a",
  label: "水匠",
  aiName: "suisho",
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

  /** 読んだ版で書き、書いた版で次を書く（別の書き手の変更を Rust が見分ける） */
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

  /**
   * 次の一覧は最後に書けた一覧から組む。描画を挟まずに別の欄を続けて変えると、
   * 2回目が1回目を知らない一覧から組まれ、1回目の変更が黙って消える
   */
  test("描画を挟まずに続けた変更は、どちらも残る", async () => {
    loadPresets.mockResolvedValue(loaded({ revision: "r1" }));
    savePresets.mockResolvedValueOnce("r2").mockResolvedValueOnce("r3");
    const ctx = await mount();
    const { updatePreset } = ctx();

    await act(async () => {
      await updatePreset("a", { label: "新しい名前" });
      await updatePreset("a", { aiName: "naoetsu" });
    });

    const written = savePresets.mock.calls[1][0][0];
    expect(written.label).toBe("新しい名前");
    expect(written.aiName).toBe("naoetsu");
    expect(ctx().state.presets[0]).toMatchObject({ label: "新しい名前", aiName: "naoetsu" });
  });

  /**
   * 同時に2本書かない。2本目が1本目の前の版を持って書くと、自分の変更どうしが
   * `conflict` になる（「別の場所で変更されました」と誤って伝える）
   */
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
  /** 読み込みの版へ戻すと、次の保存は別の書き手の変更と判定されて断られる */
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

  /** 共有すると、複製の定義を書き換えただけで元のプリセットも変わる */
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
  /**
   * 新しい版・読めない・移せなかったファイル。**既定の1件も作らない**——作ると、
   * 読めていない中身の上に書く
   */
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

  /** 既定の1件を書けなかった理由は、取り込みと一緒に残る（取り込みが消すと、0件の理由がどこにも出ない） */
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
