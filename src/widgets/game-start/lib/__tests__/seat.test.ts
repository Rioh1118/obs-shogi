import { describe, expect, test } from "vitest";
import {
  defaultSeats,
  HUMAN_SEAT,
  isNameTooLong,
  NAME_TOO_LONG_MESSAGE,
  playerSpecOf,
  PRESET_UNAVAILABLE_MESSAGE,
  PRESET_NAME_TOO_LONG_MESSAGE,
  seatProblem,
  swappedSeats,
  type Seats,
} from "../seat";
import { preset } from "./fixtures";

/** 仕様 `docs/spec/features/game-play.md` の「席」、AC-P5・AC-P6・AC-P43 */

const YANE = preset("yane", "YaneuraOu V9.00 対局用", {
  options: { MultiPV: "3", Threads: "4" },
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

describe("seatProblem", () => {
  test("人の名前が長ければ断る。前後の空白は数えない", () => {
    expect(seatProblem({ choice: HUMAN_SEAT, humanName: "あ".repeat(43) }, [])).toBe(
      NAME_TOO_LONG_MESSAGE,
    );
    expect(seatProblem({ choice: HUMAN_SEAT, humanName: ` ${"あ".repeat(42)} ` }, [])).toBeNull();
  });

  test("プリセットの名前が上限を超えていれば断る。Rust はエンジンの名前にも同じ上限を掛ける", () => {
    const long = preset("long", "あ".repeat(43));
    const fits = preset("fits", "あ".repeat(42));
    const seatOf = (id: string) =>
      ({ choice: { kind: "engine", presetId: id, label: "L" }, humanName: "" }) as const;
    expect(seatProblem(seatOf("long"), [long])).toBe(PRESET_NAME_TOO_LONG_MESSAGE);
    expect(seatProblem(seatOf("fits"), [fits])).toBeNull();
  });

  test("選んだプリセットが消えたか揃っていなければ断る", () => {
    const yane = { kind: "engine", presetId: "yane", label: "Y" } as const;
    expect(seatProblem({ choice: yane, humanName: "" }, [YANE])).toBeNull();
    expect(seatProblem({ choice: yane, humanName: "" }, [])).toBe(PRESET_UNAVAILABLE_MESSAGE);
    const broken = { kind: "engine", presetId: "broken", label: "B" } as const;
    expect(seatProblem({ choice: broken, humanName: "" }, [BROKEN])).toBe(
      PRESET_UNAVAILABLE_MESSAGE,
    );
  });
});

describe("playerSpecOf", () => {
  test("人は名前の前後の空白を落として渡す", () => {
    expect(playerSpecOf({ choice: HUMAN_SEAT, humanName: " 研究 " }, [])).toEqual({
      kind: "human",
      name: "研究",
    });
  });

  test("エンジンの名前はプリセットの名前。MultiPV は 1 に替え、ほかの値はそのまま。先読みは切る", () => {
    const seat = {
      choice: { kind: "engine", presetId: "yane", label: "古い名前" },
      humanName: "",
    } as const;
    expect(playerSpecOf(seat, [YANE])).toEqual({
      kind: "engine",
      name: "YaneuraOu V9.00 対局用",
      enginePath: "/engines/yane",
      options: [
        { name: "MultiPV", value: "1" },
        { name: "Threads", value: "4" },
      ],
      ponder: false,
    });
  });

  test("座れないプリセットは null", () => {
    const seat = {
      choice: { kind: "engine", presetId: "broken", label: "B" },
      humanName: "",
    } as const;
    expect(playerSpecOf(seat, [BROKEN])).toBeNull();
  });
});

describe("defaultSeats", () => {
  test("先手は人、後手は設定の揃った最初のプリセット", () => {
    const seats = defaultSeats([BROKEN, YANE]);
    expect(seats.black.choice).toEqual(HUMAN_SEAT);
    expect(seats.white.choice).toEqual({ kind: "engine", presetId: "yane", label: YANE.label });
  });

  test("揃ったプリセットが無ければ後手も人", () => {
    expect(defaultSeats([BROKEN]).white.choice).toEqual(HUMAN_SEAT);
  });
});

test("swappedSeats は席と名前を入れ替える", () => {
  const seats: Seats = {
    black: { choice: HUMAN_SEAT, humanName: "研究" },
    white: { choice: { kind: "engine", presetId: "yane", label: "Y" }, humanName: "" },
  };
  expect(swappedSeats(seats)).toEqual({ black: seats.white, white: seats.black });
});
