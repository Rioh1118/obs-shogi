import {
  type EnginePreset,
  hasCurrentDefinitions,
  MULTIPV_MAX,
  MULTIPV_MIN,
  MULTIPV_OPTION,
  parseSpinValue,
  type UsiOptionMap,
} from "@/entities/engine-presets";

/** 保存した整数の値を返す。保存していない場合と、整数として読み取れない場合は `null` を返す。 */
export function savedInt(options: UsiOptionMap, name: string): number | null {
  const raw = options[name];
  const n = raw == null ? null : parseSpinValue(raw);
  return n == null ? null : Number(n);
}

/** エンジンが送信した初期値を返す。現在のエンジンの情報がない場合と、初期値がない場合は `null` を返す。 */
export function engineDefaultOf(
  preset: Pick<EnginePreset, "enginePath" | "definitions" | "definitionsFor" | "reservedNames">,
  name: string,
): string | null {
  if (!hasCurrentDefinitions(preset)) return null;
  const def = preset.definitions?.find((d) => d.name === name);
  if (!def || def.type === "button" || def.default == null) return null;
  return String(def.default);
}

export function engineDefaultLabel(defaultValue: string | null, unit = ""): string {
  return defaultValue == null ? "初期値" : `初期値（${defaultValue}${unit}）`;
}

/** 候補手の数に入力できる最大値を返す。エンジンの上限と、アプリの上限の小さい方である。 */
export function multiPvMax(
  preset: Pick<EnginePreset, "enginePath" | "definitions" | "definitionsFor" | "reservedNames">,
): number {
  if (!hasCurrentDefinitions(preset)) return MULTIPV_MAX;
  const def = preset.definitions?.find((d) => d.name === MULTIPV_OPTION);
  if (def?.type !== "spin" || def.max == null) return MULTIPV_MAX;
  return Math.max(MULTIPV_MIN, Math.min(def.max, MULTIPV_MAX));
}

/** エンジンが返す候補手の数を、プリセットの値とエンジンの初期値から計算する。どちらもない場合は `null` を返す。 */
export function candidateCountOf(
  preset: Pick<
    EnginePreset,
    "options" | "enginePath" | "definitions" | "definitionsFor" | "reservedNames"
  >,
): number | null {
  const engineDefault = engineDefaultOf(preset, MULTIPV_OPTION);
  const count =
    savedInt(preset.options, MULTIPV_OPTION) ??
    (engineDefault == null ? null : Number(engineDefault));
  return count == null ? null : Math.max(MULTIPV_MIN, Math.min(count, multiPvMax(preset)));
}
