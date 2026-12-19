import type { EngineRuntimeConfig } from "@/entities/engine/model/types";

/** 利用者の値を名前で突き合わせる。送る順は Rust が申告から決めるので、並びは見ない */
function sameValues(a: Record<string, string>, b: Record<string, string>) {
  const ak = Object.keys(a);
  if (ak.length !== Object.keys(b).length) return false;
  return ak.every((k) => Object.prototype.hasOwnProperty.call(b, k) && a[k] === b[k]);
}

/**
 * 同じ設定で起動したことになるか。違えば起動し直す（`lifecycleStepOf`）。
 * 評価関数と定跡はパスで比べるので、ファイルを変えただけでも起動し直す
 */
export function equalRuntime(a: EngineRuntimeConfig, b: EngineRuntimeConfig) {
  return (
    a.enginePath === b.enginePath &&
    a.evalPath === b.evalPath &&
    a.book?.path === b.book?.path &&
    a.book?.useInAnalysis === b.book?.useInAnalysis &&
    sameValues(a.values, b.values)
  );
}

/**
 * 起動の設定を表す文字列。`equalRuntime` が同じと判定する2つの設定は同じ文字列に、
 * 違うと判定する2つは違う文字列になる。利用者の値は名前の順に並べ直す。
 */
export function runtimeKeyOf(runtime: EngineRuntimeConfig): string {
  const values = Object.keys(runtime.values)
    .sort()
    .map((name) => [name, runtime.values[name]]);
  return JSON.stringify([
    runtime.enginePath,
    runtime.evalPath,
    runtime.book?.path ?? null,
    runtime.book?.useInAnalysis ?? null,
    values,
  ]);
}
