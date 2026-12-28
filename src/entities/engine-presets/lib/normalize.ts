import type { EnginePreset, PresetId, UsiOptionMap } from "@/entities/engine-presets/model/types";

export function genPresetId(): PresetId {
  return crypto.randomUUID();
}

const NEW_PRESET_OPTIONS: UsiOptionMap = { MultiPV: "5" };

/**
 * プリセットを作成して返す。保存はしない。`partial` に ID がない場合は新しい ID を発行して、
 * 候補手の数（`MULTIPV_OPTION`）がない場合は既定の数を設定する
 */
export function createDefaultPreset(partial: Partial<EnginePreset> = {}): EnginePreset {
  return withDefaults(partial, NEW_PRESET_OPTIONS);
}

function withDefaults(partial: Partial<EnginePreset>, options: UsiOptionMap): EnginePreset {
  const id = partial.id ?? genPresetId();
  const base: EnginePreset = {
    id,
    label: "",

    profileName: "",
    enginePath: "",
    evalFilePath: "",
    bookEnabled: false,
    bookFilePath: null,
    options: { ...options },
    analysis: undefined,
  };

  const merged: EnginePreset = {
    ...base,
    ...partial,
    options: {
      ...base.options,
      ...partial.options,
    },
    analysis: partial.analysis ? { ...partial.analysis } : base.analysis,
  };
  return merged;
}

/**
 * 前後の空白、空の値、0 以下の終了条件を削除したプリセットを返す。値がないオプションに、既定値を
 * 追加しない
 */
export function normalizeOnePreset(raw: Partial<EnginePreset>): EnginePreset {
  const p = withDefaults(raw, {});

  p.label = (p.label ?? "").trim();
  p.profileName = (p.profileName ?? "").trim();
  p.enginePath = (p.enginePath ?? "").trim();
  p.evalFilePath = (p.evalFilePath ?? "").trim();

  p.bookEnabled = Boolean(p.bookEnabled);
  const bp = (p.bookFilePath ?? "").trim();
  p.bookFilePath = bp.length > 0 ? bp : null;

  const nextOptions: UsiOptionMap = {};
  for (const [k, v] of Object.entries(p.options ?? {})) {
    const vv = String(v ?? "").trim();
    if (!vv) continue;
    nextOptions[k] = vv;
  }
  p.options = nextOptions;

  if (p.analysis) {
    const a = { ...p.analysis };
    if (a.timeSeconds != null && a.timeSeconds <= 0) delete a.timeSeconds;
    if (a.depth != null && a.depth <= 0) delete a.depth;
    if (a.nodes != null && a.nodes <= 0) delete a.nodes;
    p.analysis = a;
  }

  return p;
}

/**
 * 全部のプリセットに `normalizeOnePreset` を適用する。ID がないプリセットと、ID が重複した
 * プリセットには、新しい ID を設定する
 */
export function normalizeLoadedPresets(presets: EnginePreset[]): EnginePreset[] {
  const normalized = presets.map((p) => normalizeOnePreset(p));

  const seen = new Set<string>();
  for (let i = 0; i < normalized.length; i++) {
    const id = normalized[i].id;
    if (!id || seen.has(id)) normalized[i].id = genPresetId();
    seen.add(normalized[i].id);
  }

  return normalized;
}
