import { describe, expect, test } from "vitest";
import type { EngineRuntimeConfig } from "@/entities/engine/model/types";
import { equalRuntime, runtimeKeyOf } from "@/entities/engine/lib/equalRuntime";
import { toOptionValues } from "@/entities/engine/lib/optionValues";

const CONFIG: EngineRuntimeConfig = {
  enginePath: "/ai/engines/yaneuraou",
  evalPath: "/ai/suisho/eval/nn.bin",
  book: { path: "/ai/suisho/book/standard_book.db", useInAnalysis: true },
  values: { Threads: "4", USI_Hash: "1024", MultiPV: "3" },
};

/**
 * TS は USI の名前を足さない。評価関数、定跡、固定値の名前は Rust が起動のたびの申告から
 * 決める（`binding.rs`）。足すと、申告しないエンジン（zermelo の `EvalDir`）に届かない名前を送る
 */
describe("toOptionValues", () => {
  test("利用者の値だけを送る形にし、評価関数・定跡の名前を足さない", () => {
    const names = toOptionValues(CONFIG).map((option) => option.name);

    expect(names).toEqual(["Threads", "USI_Hash", "MultiPV"]);
    for (const usiName of ["EvalDir", "EvalFile", "BookDir", "BookFile", "USI_OwnBook"]) {
      expect(names).not.toContain(usiName);
    }
  });
});

describe("equalRuntime", () => {
  /** 送る順は Rust が申告から決めるので、利用者の値の並びでは起動し直さない */
  test("利用者の値は名前で比べ、並びを見ない", () => {
    const reordered = { ...CONFIG, values: { MultiPV: "3", Threads: "4", USI_Hash: "1024" } };
    expect(equalRuntime(CONFIG, reordered)).toBe(true);
  });

  test("評価関数・定跡・解析で使うかのどれが変わっても起動し直す", () => {
    expect(equalRuntime(CONFIG, { ...CONFIG, evalPath: "/ai/suisho/eval/other.bin" })).toBe(false);
    expect(equalRuntime(CONFIG, { ...CONFIG, evalPath: null })).toBe(false);
    expect(
      equalRuntime(CONFIG, { ...CONFIG, book: { path: "/b/other.db", useInAnalysis: true } }),
    ).toBe(false);
    expect(
      equalRuntime(CONFIG, { ...CONFIG, book: { ...CONFIG.book!, useInAnalysis: false } }),
    ).toBe(false);
    expect(equalRuntime(CONFIG, { ...CONFIG, values: { ...CONFIG.values, Threads: "8" } })).toBe(
      false,
    );
  });
});

/**
 * 検討の候補手のキャッシュは、この文字列でエンジンを見分ける。起動し直す判定（`equalRuntime`）と
 * 食い違うと、起動し直した後のエンジンに前の設定の候補手が出るか、同じ設定なのにキャッシュが外れる
 */
describe("runtimeKeyOf", () => {
  const variants: EngineRuntimeConfig[] = [
    CONFIG,
    { ...CONFIG, values: { MultiPV: "3", Threads: "4", USI_Hash: "1024" } },
    { ...CONFIG, enginePath: "/ai/engines/other" },
    { ...CONFIG, evalPath: null },
    { ...CONFIG, evalPath: "/ai/suisho/eval/other.bin" },
    { ...CONFIG, book: null },
    { ...CONFIG, book: { path: "/ai/suisho/book/standard_book.db", useInAnalysis: false } },
    { ...CONFIG, book: { path: "/b/other.db", useInAnalysis: true } },
    { ...CONFIG, values: { Threads: "4", USI_Hash: "1024", MultiPV: "5" } },
    { ...CONFIG, values: { Threads: "4", USI_Hash: "1024" } },
    { ...CONFIG, values: { Threads: "4", USI_Hash: "1024", MultiPV: "3", Ponder: "false" } },
  ];

  test.each(variants.flatMap((a, i) => variants.map((b, j) => [i, j, a, b] as const)))(
    "設定 %i と %i: equalRuntime と同じ判定になる",
    (_i, _j, a, b) => {
      expect(runtimeKeyOf(a) === runtimeKeyOf(b)).toBe(equalRuntime(a, b));
    },
  );
});
