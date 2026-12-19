import { describe, expect, test } from "vitest";
import type { FileTreeNode } from "@/entities/file-tree";
import {
  initialForm,
  memoryOf,
  readMemory,
  type GameStartMemory,
} from "@/widgets/game-start/lib/form";
import { HUMAN_PLAYER } from "@/widgets/game-start/lib/player";
import { DEFAULT_TIME_CONTROL } from "@/widgets/game-start/lib/timeControl";
import { preset } from "@/widgets/game-start/lib/__tests__/fixtures";

/** 仕様 `docs/spec/features/game-play.md` の「記憶」と、表の「既定（初回）」、AC-P20 */

const YANE = preset("yane", "YaneuraOu V9.00 対局用");
const TREE: FileTreeNode = {
  id: "root",
  name: "w",
  path: "/w",
  isDirectory: true,
  children: [{ id: "a", name: "研究", path: "/w/研究", isDirectory: true, children: [] }],
};

const MEMORY: GameStartMemory = {
  start: "handicap",
  handicap: "KA",
  players: {
    black: { kind: "engine", presetId: "yane", label: "YaneuraOu V9.00 対局用", name: "" },
    white: { kind: "human", presetId: null, label: "", name: "研究" },
  },
  time: { mainHours: "0", mainMinutes: "10", byoyomiSeconds: "30", incrementSeconds: "0" },
  folder: "研究",
  format: "csa",
};

const context = { hasKifu: true, presets: [YANE], tree: TREE };

describe("initialForm（記憶が無い初回）", () => {
  test("棋譜を開いていれば今の局面、1手30秒、記録先は 対局 の kif", () => {
    const form = initialForm({}, context);
    expect(form).toMatchObject({
      start: "current",
      handicap: "HIRATE",
      time: DEFAULT_TIME_CONTROL,
      chip: "byoyomi30s",
      folder: "対局",
      format: "kif",
    });
    expect(form.players.black.choice).toEqual(HUMAN_PLAYER);
    expect(form.players.white.choice).toEqual({
      kind: "engine",
      presetId: "yane",
      label: YANE.label,
    });
  });

  test("棋譜を開いていなければ手合割の平手", () => {
    expect(initialForm({}, { ...context, hasKifu: false })).toMatchObject({
      start: "handicap",
      handicap: "HIRATE",
    });
  });
});

describe("initialForm（記憶がある）", () => {
  test("前回押した時の値が入る", () => {
    const form = initialForm(MEMORY, context);
    expect(form).toMatchObject({
      start: "handicap",
      handicap: "KA",
      time: MEMORY.time,
      chip: "byoyomi10m30s",
      folder: "研究",
      format: "csa",
    });
    expect(form.players.black.choice).toEqual({
      kind: "engine",
      presetId: "yane",
      label: YANE.label,
    });
    expect(form.players.white).toEqual({ choice: HUMAN_PLAYER, humanName: "研究" });
  });

  test("今の局面を記憶していても、棋譜を開いていなければ手合割の平手", () => {
    const form = initialForm({ ...MEMORY, start: "current" }, { ...context, hasKifu: false });
    expect(form).toMatchObject({ start: "handicap", handicap: "HIRATE" });
  });

  test("記憶したプリセットが消えたか揃っていなければ人", () => {
    expect(initialForm(MEMORY, { ...context, presets: [] }).players.black.choice).toEqual(
      HUMAN_PLAYER,
    );
    const broken = preset("yane", "Y", { enginePath: "" });
    expect(initialForm(MEMORY, { ...context, presets: [broken] }).players.black.choice).toEqual(
      HUMAN_PLAYER,
    );
  });

  test("記憶したフォルダが無ければ 対局", () => {
    expect(initialForm({ ...MEMORY, folder: "消えた" }, context).folder).toBe("対局");
  });
});

describe("readMemory", () => {
  test("書いた記憶をそのまま読み戻せる", () => {
    expect(readMemory(JSON.parse(JSON.stringify(memoryOf(initialForm(MEMORY, context)))))).toEqual(
      MEMORY,
    );
  });

  test("読めない欄は落とし、読める欄だけを返す", () => {
    expect(
      readMemory({
        start: "board",
        handicap: "HIKY",
        players: { black: { kind: "human", name: 1 } },
        time: { mainHours: "x", mainMinutes: "0", byoyomiSeconds: "0", incrementSeconds: "0" },
        folder: "研究",
        format: "ki2",
      }),
    ).toEqual({ folder: "研究" });
  });

  test("分が 60 以上の持ち時間と、秒読みと加算を両方持つ持ち時間は受けない", () => {
    const time = (patch: object) => ({ time: { ...MEMORY.time, ...patch } });
    expect(readMemory(time({ mainMinutes: "60" }))).toEqual({});
    expect(readMemory(time({ incrementSeconds: "5" }))).toEqual({});
  });

  test("欄でないものは空の記憶", () => {
    expect(readMemory(null)).toEqual({});
    expect(readMemory("x")).toEqual({});
  });
});
