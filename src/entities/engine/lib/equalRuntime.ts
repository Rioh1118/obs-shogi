import type { EngineRuntimeConfig } from "@/entities/engine/model/types";

/** 起動の設定の識別子を返す。`values` の順序だけが異なる設定では、同じ文字列になる */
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

/** 2つの起動の設定が同じである場合に真を返す。`values` の順序の違いは無視する */
export function equalRuntime(a: EngineRuntimeConfig, b: EngineRuntimeConfig) {
  return runtimeKeyOf(a) === runtimeKeyOf(b);
}
