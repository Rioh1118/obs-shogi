import { describe, expect, test } from "vitest";

import type { EnginePreset, PresetId } from "@/entities/engine-presets/model/types";
import { createDefinitionsSharer } from "@/entities/engine-presets/lib/shareDefinitions";

const definitionsOf = (name: string) => [{ name, type: "button" as const }];

function preset(id: string, definitions: EnginePreset["definitions"]): EnginePreset {
  return {
    id: id as PresetId,
    label: id,
    profileName: "",
    enginePath: "/e/engine",
    evalFilePath: "",
    bookEnabled: false,
    bookFilePath: null,
    options: {},
    definitions,
  };
}

describe("定義をまとめる", () => {
  test("中身が同じ定義は、1つの配列にまとめる。中身は変えない", () => {
    const share = createDefinitionsSharer();
    const [a, b] = share([
      preset("a", definitionsOf("Threads")),
      preset("b", definitionsOf("Threads")),
    ]);

    expect(b!.definitions).toBe(a!.definitions);
    expect(b!.definitions).toEqual(definitionsOf("Threads"));
    expect(b!.id).toBe("b");
  });

  test("中身が違う定義はまとめない", () => {
    const share = createDefinitionsSharer();
    const [a, b] = share([
      preset("a", definitionsOf("Threads")),
      preset("b", definitionsOf("USI_Hash")),
    ]);

    expect(b!.definitions).not.toBe(a!.definitions);
  });

  test("定義が無いプリセットと、まとめ済みの定義を持つプリセットは、そのまま返す", () => {
    const share = createDefinitionsSharer();
    const [first] = share([preset("a", definitionsOf("Threads"))]);
    const none = preset("n", null);

    const [again, untouched] = share([first!, none]);

    expect(again).toBe(first);
    expect(untouched).toBe(none);
  });

  test("後から読み直した一覧も、前に読んだ配列へまとめる", () => {
    const share = createDefinitionsSharer();
    const [first] = share([preset("a", definitionsOf("Threads"))]);

    const [reloaded] = share([preset("a", definitionsOf("Threads"))]);

    expect(reloaded!.definitions).toBe(first!.definitions);
  });
});
