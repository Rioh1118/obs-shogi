import type { StartWarning, UsiOptionDef } from "@/entities/engine";
import type { UsiOptionMap } from "@/entities/engine-presets/model/types";

/** エンジンのオプションの定義に合わないので、削除した値と理由 */
export type DroppedValue = {
  name: string;
  value: string;
  reason:
    | Extract<
        StartWarning["kind"],
        "notDeclared" | "overriddenByBinding" | "notInVars" | "invalidType"
      >
    | "button";
};

/** エンジンのオプションの範囲の外にあるので、範囲の端に変更した値 */
export type ClampedValue = {
  name: string;
  from: string;
  value: string;
  min: number | null;
  max: number | null;
};

export type FittedValues = {
  options: UsiOptionMap;
  clamped: ClampedValue[];
  dropped: DroppedValue[];
};

const I64_MIN = -(2n ** 63n);
const I64_MAX = 2n ** 63n - 1n;

/**
 * 文字列を整数に変換する。前後の空白は許容する。整数ではない場合と、符号付き64ビット整数の範囲の
 * 外の場合は `null` を返す
 */
export function parseSpinValue(value: string): bigint | null {
  if (!/^\s*[+-]?\d+\s*$/.test(value)) return null;
  const n = BigInt(value.trim());
  return n < I64_MIN || n > I64_MAX ? null : n;
}

type SpinFit = { value: string } | { clampedTo: string };

type Fit = SpinFit | { dropped: DroppedValue["reason"] };

type SpinDef = Extract<UsiOptionDef, { type: "spin" }>;

/**
 * `spin` の値を、エンジンが返した範囲に合わせる。範囲の中の場合は `value`、範囲の端に変更した場合は
 * `clampedTo` を返す。整数ではない場合は `null` を返す。`min` が `max` より大きい場合は、2つを
 * 入れ替えた範囲を使用する。
 */
export function fitSpin(def: SpinDef, value: string): SpinFit | null {
  const n = parseSpinValue(value);
  if (n == null) return null;
  const lo = def.min == null ? I64_MIN : BigInt(def.min);
  const hi = def.max == null ? I64_MAX : BigInt(def.max);
  const [low, high] = lo <= hi ? [lo, hi] : [hi, lo];
  const clamped = n < low ? low : n > high ? high : n;
  return clamped === n ? { value: String(n) } : { clampedTo: String(clamped) };
}

function fit(def: UsiOptionDef, value: string): Fit {
  switch (def.type) {
    case "check": {
      const v = value.toLowerCase();
      return v === "true" || v === "false" ? { value: v } : { dropped: "invalidType" };
    }
    case "spin":
      return fitSpin(def, value) ?? { dropped: "invalidType" };
    case "combo":
      return def.vars.includes(value) ? { value } : { dropped: "notInVars" };
    case "button":
      return { dropped: "button" };
    case "string":
    case "filename":
      return { value };
  }
}

/**
 * 利用者が指定したオプションの値を、エンジンのオプションの定義に合わせる。範囲の外の値は範囲の端に
 * 変更して、次の値は削除する。変更した値と削除した値を、結果に含める。
 *
 * - `definitions` に名前がない値
 * - `reserved` に名前がある値
 * - `combo` の選択肢にない値と、型に合わない値
 * - `button` 型の値
 */
export function fitValues(
  options: UsiOptionMap,
  definitions: UsiOptionDef[],
  reserved: string[],
): FittedValues {
  const defs = new Map(definitions.map((d) => [d.name, d]));
  const owned = new Set(reserved);
  const next: UsiOptionMap = {};
  const clamped: ClampedValue[] = [];
  const dropped: DroppedValue[] = [];

  for (const [name, value] of Object.entries(options)) {
    const def = defs.get(name);
    if (!def) {
      dropped.push({ name, value, reason: "notDeclared" });
      continue;
    }
    if (owned.has(name)) {
      dropped.push({ name, value, reason: "overriddenByBinding" });
      continue;
    }
    const fitted = fit(def, value);
    if ("value" in fitted) {
      next[name] = fitted.value;
    } else if ("clampedTo" in fitted) {
      next[name] = fitted.clampedTo;
      clamped.push({
        name,
        from: value,
        value: fitted.clampedTo,
        min: def.type === "spin" ? def.min : null,
        max: def.type === "spin" ? def.max : null,
      });
    } else {
      dropped.push({ name, value, reason: fitted.dropped });
    }
  }
  return { options: next, clamped, dropped };
}
