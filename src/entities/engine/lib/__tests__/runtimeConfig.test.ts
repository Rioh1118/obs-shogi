import { describe, expect, test } from "vitest";
import type { EngineRuntimeConfig } from "@/entities/engine/model/types";
import { equalRuntime } from "@/entities/engine/lib/equalRuntime";
import { toOptionValues } from "@/entities/engine/lib/optionValues";

const CONFIG: EngineRuntimeConfig = {
  enginePath: "/ai/engines/yaneuraou",
  evalPath: "/ai/suisho/eval/nn.bin",
  book: { path: "/ai/suisho/book/standard_book.db", useInAnalysis: true },
  values: { Threads: "4", USI_Hash: "1024", MultiPV: "3" },
};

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
  test("利用者の値は名前で比べ、並びを見ない", () => {
    const reordered = { ...CONFIG, values: { MultiPV: "3", Threads: "4", USI_Hash: "1024" } };
    expect(equalRuntime(CONFIG, reordered)).toBe(true);
  });

  test.each<[string, Partial<EngineRuntimeConfig>]>([
    ["エンジン", { enginePath: "/ai/engines/other" }],
    ["評価関数", { evalPath: "/ai/suisho/eval/other.bin" }],
    ["評価関数がない", { evalPath: null }],
    ["定跡のファイル", { book: { path: "/b/other.db", useInAnalysis: true } }],
    ["定跡を検討で使用するか", { book: { ...CONFIG.book!, useInAnalysis: false } }],
    ["定跡がない", { book: null }],
    ["オプションの値", { values: { ...CONFIG.values, Threads: "8" } }],
    ["オプションが少ない", { values: { Threads: "4", USI_Hash: "1024" } }],
    ["オプションが多い", { values: { ...CONFIG.values, Ponder: "false" } }],
  ])("%s が異なれば、別の設定と判定する", (_name, change) => {
    expect(equalRuntime(CONFIG, { ...CONFIG, ...change })).toBe(false);
  });
});
