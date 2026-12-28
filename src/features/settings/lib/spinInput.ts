import type { UsiOptionDef } from "@/entities/engine";
import { fitSpin } from "@/entities/engine-presets";

export type SpinDef = Extract<UsiOptionDef, { type: "spin" }>;

/**
 * `spin` のオプションの入力を、保存する値に変換する。範囲の外の値は、最小値または最大値にする。
 *
 * `null` は保存した値の削除を示して、`undefined` は値が変わらないことと、整数として読み取れないことを示す。
 */
export function commitSpinInput(
  def: SpinDef,
  current: string | null,
  raw: string,
): string | null | undefined {
  const text = raw.normalize("NFKC").replace(/[,_]/g, "").trim();
  if (text === "") return current == null ? undefined : null;
  const fitted = fitSpin(def, text);
  if (fitted == null) return undefined;
  const next = "value" in fitted ? fitted.value : fitted.clampedTo;
  return next === current ? undefined : next;
}
