import { describe, expect, test } from "vitest";
import {
  defaultPlayers,
  HUMAN_PLAYER,
  isNameTooLong,
  NAME_TOO_LONG_MESSAGE,
  playerSpecOf,
  PRESET_UNAVAILABLE_MESSAGE,
  PRESET_NAME_TOO_LONG_MESSAGE,
  playerProblem,
  swappedPlayers,
  type Players,
} from "@/widgets/game-start/lib/player";
import { preset } from "@/widgets/game-start/lib/__tests__/fixtures";

/** 仕様 `docs/spec/features/game-play.md` の「対局者」、AC-P5・AC-P6・AC-P43 */

const YANE = preset("yane", "YaneuraOu V9.00 対局用", {
  options: { MultiPV: "3", Threads: "4" },
  evalFilePath: "/ai/AobaNNUE/eval",
  bookEnabled: true,
  bookFilePath: "/ai/AobaNNUE/book/user_book1.db",
});
const BROKEN = preset("broken", "揃っていない", { enginePath: "" });

describe("isNameTooLong", () => {
  test("全角42文字（126バイト）は通し、43文字（129バイト）で断る", () => {
    expect(isNameTooLong("あ".repeat(42))).toBe(false);
    expect(isNameTooLong("あ".repeat(43))).toBe(true);
  });

  test("半角は128文字まで", () => {
    expect(isNameTooLong("a".repeat(128))).toBe(false);
    expect(isNameTooLong("a".repeat(129))).toBe(true);
  });
});

describe("playerProblem", () => {
  test("人の名前が長ければ断る。前後の空白は数えない", () => {
    expect(playerProblem({ choice: HUMAN_PLAYER, humanName: "あ".repeat(43) }, [])).toBe(
      NAME_TOO_LONG_MESSAGE,
    );
    expect(
      playerProblem({ choice: HUMAN_PLAYER, humanName: ` ${"あ".repeat(42)} ` }, []),
    ).toBeNull();
  });

  test("プリセットの名前が上限を超えていれば断る。Rust はエンジンの名前にも同じ上限を掛ける", () => {
    const long = preset("long", "あ".repeat(43));
    const fits = preset("fits", "あ".repeat(42));
    const playerOf = (id: string) =>
      ({ choice: { kind: "engine", presetId: id, label: "L" }, humanName: "" }) as const;
    expect(playerProblem(playerOf("long"), [long])).toBe(PRESET_NAME_TOO_LONG_MESSAGE);
    expect(playerProblem(playerOf("fits"), [fits])).toBeNull();
  });

  test("選んだプリセットが消えたか揃っていなければ断る", () => {
    const yane = { kind: "engine", presetId: "yane", label: "Y" } as const;
    expect(playerProblem({ choice: yane, humanName: "" }, [YANE])).toBeNull();
    expect(playerProblem({ choice: yane, humanName: "" }, [])).toBe(PRESET_UNAVAILABLE_MESSAGE);
    const broken = { kind: "engine", presetId: "broken", label: "B" } as const;
    expect(playerProblem({ choice: broken, humanName: "" }, [BROKEN])).toBe(
      PRESET_UNAVAILABLE_MESSAGE,
    );
  });
});

describe("playerSpecOf", () => {
  test("人は名前の前後の空白を落として渡す", () => {
    expect(playerSpecOf({ choice: HUMAN_PLAYER, humanName: " 研究 " }, [])).toEqual({
      kind: "human",
      name: "研究",
    });
  });

  // `MultiPV` を 1 にするのは Rust（`game::start::game_fixed_values`）。TS は USI の名前を組まない
  test("エンジンの名前はプリセットの名前。利用者の値・評価関数・定跡をそのまま渡し、先読みは切る", () => {
    const player = {
      choice: { kind: "engine", presetId: "yane", label: "古い名前" },
      humanName: "",
    } as const;
    expect(playerSpecOf(player, [YANE])).toEqual({
      kind: "engine",
      name: "YaneuraOu V9.00 対局用",
      enginePath: "/engines/yane",
      options: [
        { name: "MultiPV", value: "3" },
        { name: "Threads", value: "4" },
      ],
      evalPath: "/ai/AobaNNUE/eval",
      book: { path: "/ai/AobaNNUE/book/user_book1.db", useInAnalysis: true },
      ponder: false,
    });
  });

  test("指せないプリセットは null", () => {
    const player = {
      choice: { kind: "engine", presetId: "broken", label: "B" },
      humanName: "",
    } as const;
    expect(playerSpecOf(player, [BROKEN])).toBeNull();
  });
});

describe("defaultPlayers", () => {
  test("先手は人、後手は設定の揃った最初のプリセット", () => {
    const players = defaultPlayers([BROKEN, YANE]);
    expect(players.black.choice).toEqual(HUMAN_PLAYER);
    expect(players.white.choice).toEqual({ kind: "engine", presetId: "yane", label: YANE.label });
  });

  test("揃ったプリセットが無ければ後手も人", () => {
    expect(defaultPlayers([BROKEN]).white.choice).toEqual(HUMAN_PLAYER);
  });
});

test("swappedPlayers は対局者と名前を入れ替える", () => {
  const players: Players = {
    black: { choice: HUMAN_PLAYER, humanName: "研究" },
    white: { choice: { kind: "engine", presetId: "yane", label: "Y" }, humanName: "" },
  };
  expect(swappedPlayers(players)).toEqual({ black: players.white, white: players.black });
});
