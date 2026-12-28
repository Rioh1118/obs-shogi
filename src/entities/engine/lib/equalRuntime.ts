import type { EngineRuntimeConfig } from "@/entities/engine/model/types";

function sameValues(a: Record<string, string>, b: Record<string, string>) {
  const ak = Object.keys(a);
  if (ak.length !== Object.keys(b).length) return false;
  return ak.every((k) => Object.prototype.hasOwnProperty.call(b, k) && a[k] === b[k]);
}

/** 2つの起動の設定が同じである場合に真を返す。`values` の順序の違いは無視する */
export function equalRuntime(a: EngineRuntimeConfig, b: EngineRuntimeConfig) {
  return (
    a.enginePath === b.enginePath &&
    a.evalPath === b.evalPath &&
    a.book?.path === b.book?.path &&
    a.book?.useInAnalysis === b.book?.useInAnalysis &&
    sameValues(a.values, b.values)
  );
}

/** 起動の設定の識別子を返す。`equalRuntime` が真を返す2つの設定では、同じ文字列になる */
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
