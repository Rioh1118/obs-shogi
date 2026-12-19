import { describe, expect, test } from "vitest";
import { initialPositionTypeToSFEN, type InitialPositionType } from "oxshogi";
import { presetSfen, ShogiBoard } from "@/shared/lib/shogi/board";
import {
  DEFAULT_HANDICAP,
  HANDICAP_PRESETS,
  type HandicapPreset,
} from "@/entities/kifu/model/handicap";

describe("HANDICAP_PRESETS", () => {
  test("13件ある", () => {
    expect(HANDICAP_PRESETS).toHaveLength(13);
  });

  test("同じ綴りが2度出てこない", () => {
    const values = HANDICAP_PRESETS.map((preset) => preset.value);
    expect(new Set(values).size).toBe(values.length);
  });

  test("同じ表示名が2度出てこない", () => {
    const labels = HANDICAP_PRESETS.map((preset) => preset.label);
    expect(new Set(labels).size).toBe(labels.length);
  });

  test("先頭が平手で、既定値もそれを指す", () => {
    expect(HANDICAP_PRESETS[0].value).toBe("HIRATE");
    expect(DEFAULT_HANDICAP).toBe("HIRATE");
  });

  test("盤が全ての綴りから局面を組める", () => {
    // 型は `InitialPresetString` に載っているだけで、盤の手合割の表と
    // 一致する保証は無い。組めない綴りを混ぜると、選んだ瞬間に throw する。
    for (const preset of HANDICAP_PRESETS) {
      expect(() => ShogiBoard.fromInitial({ preset: preset.value })).not.toThrow();
    }
  });

  // oxshogi が名前を持たない手合割（三枚落ち・五枚落ち・左五枚落ち）は突き合わせる相手が無い
  test.each([
    ["HIRATE", "standard"],
    ["KY", "handicapLance"],
    ["KY_R", "handicapRightLance"],
    ["KA", "handicapBishop"],
    ["HI", "handicapRook"],
    ["HIKY", "handicapRookLance"],
    ["2", "handicap2Pieces"],
    ["4", "handicap4Pieces"],
    ["6", "handicap6Pieces"],
    ["8", "handicap8Pieces"],
    ["10", "handicap10Pieces"],
  ] as const satisfies readonly (readonly [string, InitialPositionType])[])(
    "%s の開始局面が oxshogi の %s と同じ",
    (preset, type) => {
      expect(presetSfen(preset)).toBe(initialPositionTypeToSFEN(type));
    },
  );
});

describe("型", () => {
  test("HandicapPreset は一覧に無い綴りを受け付けない", () => {
    // @ts-expect-error OTHER は手合割ではない
    const other: HandicapPreset = "OTHER";
    // @ts-expect-error HIKY は盤の手合割の表には在るが、この一覧に無い
    const hiky: HandicapPreset = "HIKY";
    expect([other, hiky]).toEqual(["OTHER", "HIKY"]);
  });
});
