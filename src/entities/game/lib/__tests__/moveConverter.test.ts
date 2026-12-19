import { describe, expect, test } from "vitest";
import { standardMoveOf } from "@/entities/game/lib/moveConverter";

describe("standardMoveOf", () => {
  test("盤の上の手は、升・駒・手番・成りを写す", () => {
    expect(
      standardMoveOf({
        from: { x: 2, y: 3 },
        to: { x: 2, y: 2 },
        piece: "FU",
        color: 0,
        promote: true,
        same: false,
      }),
    ).toEqual({ from: { x: 2, y: 3 }, to: { x: 2, y: 2 }, piece: "FU", color: 0, promote: true });
  });

  test("成るかを書いていない手は、promote の欄を持たない", () => {
    const move = standardMoveOf({ to: { x: 5, y: 5 }, piece: "KI", color: 1 });

    expect(move).toEqual({ from: undefined, to: { x: 5, y: 5 }, piece: "KI", color: 1 });
    expect(move).not.toHaveProperty("promote");
  });

  test("成らないと書いた手は promote: false を残す", () => {
    expect(
      standardMoveOf({
        from: { x: 3, y: 4 },
        to: { x: 3, y: 3 },
        piece: "GI",
        color: 0,
        promote: false,
      })?.promote,
    ).toBe(false);
  });

  test("行き先の無い要素と、要素の無いときは undefined", () => {
    expect(standardMoveOf(undefined)).toBeUndefined();
    expect(standardMoveOf({ piece: "FU", color: 0 } as never)).toBeUndefined();
  });
});
