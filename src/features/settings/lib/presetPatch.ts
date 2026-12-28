import { bookInUse, type EnginePreset, storedDefinitions } from "@/entities/engine-presets";

export type PresetFieldErrors = { label?: string; enginePath?: string };

const MAX_TIME_SECONDS = 3600;
const MAX_DEPTH = 999;
const MAX_NODES = 999_999_999;

/** 必須の項目の誤りを返す。誤りがない場合は、空のオブジェクトを返す。 */
export function presetFieldErrors(
  draft: Pick<EnginePreset, "label" | "enginePath">,
): PresetFieldErrors {
  const errors: PresetFieldErrors = {};
  if (!draft.label.trim()) errors.label = "名前を入力してください";
  if (!draft.enginePath.trim()) errors.enginePath = "エンジンを選択してください";
  return errors;
}

function stopLimit(value: number | undefined, max: number): number | undefined {
  if (value == null) return undefined;
  const limited = Math.min(value, max);
  return limited > 0 ? limited : undefined;
}

function analysisToSave(draft: EnginePreset): EnginePreset["analysis"] {
  const timeSeconds = stopLimit(draft.analysis?.timeSeconds, MAX_TIME_SECONDS);
  const depth = stopLimit(draft.analysis?.depth, MAX_DEPTH);
  const nodes = stopLimit(draft.analysis?.nodes, MAX_NODES);
  const mateSearch = draft.analysis?.mateSearch ?? false;
  return timeSeconds || depth || nodes || mateSearch
    ? { timeSeconds, depth, nodes, mateSearch }
    : undefined;
}

function optionsToSave(draft: EnginePreset): EnginePreset["options"] {
  const options: EnginePreset["options"] = {};
  for (const [name, raw] of Object.entries(draft.options)) {
    const value = raw.trim();
    if (value) options[name] = value;
  }
  return options;
}

/** 編集中のプリセットを、保存する値に変換する。前後の空白と空の値を除いて、上限を超えた値は上限にする。 */
export function presetPatchOf(draft: EnginePreset): Partial<EnginePreset> {
  const bookEnabled = bookInUse(draft);
  return {
    label: draft.label.trim(),
    profileName: draft.profileName.trim(),
    enginePath: draft.enginePath.trim(),
    evalFilePath: draft.evalFilePath.trim(),
    bookEnabled,
    bookFilePath: bookEnabled ? (draft.bookFilePath ?? "").trim() : null,
    options: optionsToSave(draft),
    analysis: analysisToSave(draft),
    definitions: storedDefinitions(draft.definitions),
    reservedNames: draft.reservedNames ?? null,
    definitionsFor: draft.definitionsFor ?? null,
    probedAt: draft.probedAt ?? null,
    engineName: draft.engineName ?? null,
    engineAuthor: draft.engineAuthor ?? null,
  };
}
