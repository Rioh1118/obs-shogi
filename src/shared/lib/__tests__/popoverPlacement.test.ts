import { describe, expect, test } from "vitest";
import { placeBelowOrAbove, placeBeside, placeDropDown } from "@/shared/lib/popoverPlacement";

/**
 * 行の横と下に出すサーフェスの位置。
 *
 * サーフェスが画面からはみ出すと、操作の項目が押せなくなる。横のサーフェスは行の高さに合わせて出るので、
 * 縦がずれると隣の行の操作に見える。
 */

const viewport = { width: 800, height: 600 };
const pop = { width: 100, height: 60 };

/** 左上の角と大きさから矩形を作る */
const rect = (left: number, top: number, width: number, height: number) => ({
  left,
  top,
  right: left + width,
  bottom: top + height,
  height,
});

describe("placeBeside", () => {
  test("入るなら右に出し、縦は行の中心に合わせる", () => {
    expect(placeBeside(rect(100, 200, 200, 20), pop, viewport)).toEqual({
      top: 180,
      left: 308,
      side: "right",
    });
  });

  test("右に入らなければ左へ反転する", () => {
    expect(placeBeside(rect(500, 200, 200, 20), pop, viewport)).toEqual({
      top: 180,
      left: 392,
      side: "left",
    });
  });

  test("右にちょうど入るなら反転しない", () => {
    // 右端は 600 + 8 + 100 = 708。余白の 8 を足して 716 が画面の幅に収まる
    expect(placeBeside(rect(400, 200, 200, 20), pop, { width: 716, height: 600 }).side).toBe(
      "right",
    );
    expect(placeBeside(rect(400, 200, 200, 20), pop, { width: 715, height: 600 }).side).toBe(
      "left",
    );
  });

  test("左へ反転しても入らなければ、画面の左端の余白へ寄せる", () => {
    expect(placeBeside(rect(20, 200, 760, 20), pop, viewport).left).toBe(8);
  });

  test("上下にはみ出すなら、画面の余白の内側へ寄せる", () => {
    expect(placeBeside(rect(100, 0, 200, 20), pop, viewport).top).toBe(8);
    expect(placeBeside(rect(100, 590, 200, 20), pop, viewport).top).toBe(532);
  });
});

describe("placeBelowOrAbove", () => {
  test("下に入るなら、右端を揃えて下に出す", () => {
    expect(placeBelowOrAbove(rect(300, 100, 20, 20), pop, viewport)).toEqual({
      top: 126,
      left: 220,
    });
  });

  test("下に入らず上に入るなら、上に出す", () => {
    expect(placeBelowOrAbove(rect(300, 540, 20, 20), pop, viewport)).toEqual({
      top: 474,
      left: 220,
    });
  });

  test("下の空きがちょうど足りるなら下に出す", () => {
    // 下の空きは 600 - 532 = 68 で、サーフェスの高さと余白の和と等しい
    expect(placeBelowOrAbove(rect(300, 512, 20, 20), pop, viewport).top).toBe(538);
    expect(placeBelowOrAbove(rect(300, 513, 20, 20), pop, viewport).top).toBe(447);
  });

  test("上にも下にも入らなければ、下に置いて画面の内側へ寄せる", () => {
    expect(placeBelowOrAbove(rect(300, 40, 20, 20), pop, { width: 800, height: 100 }).top).toBe(32);
  });

  test("左にはみ出すなら、画面の左端の余白へ寄せる", () => {
    expect(placeBelowOrAbove(rect(10, 100, 20, 20), pop, viewport).left).toBe(8);
  });
});

describe("placeDropDown", () => {
  test("下に入りきるなら、ボタンの左端に揃えて下に出す", () => {
    expect(placeDropDown(rect(300, 100, 120, 32), { width: 200, height: 150 }, viewport)).toEqual({
      top: 138,
      left: 300,
      maxHeight: 454,
    });
  });

  test("下に入らず上の方が広いなら、上に出して高さを上の余地に収める", () => {
    // 下の余地は 600 - 8 - 546 = 46、上の余地は 500 - 6 - 8 = 486
    expect(placeDropDown(rect(300, 500, 120, 40), { width: 200, height: 150 }, viewport)).toEqual({
      top: 344,
      left: 300,
      maxHeight: 486,
    });
  });

  test("上にも入りきらなければ、上の端から余地いっぱいに出す", () => {
    const placed = placeDropDown(rect(300, 400, 120, 40), { width: 200, height: 1000 }, viewport);
    expect(placed).toEqual({ top: 8, left: 300, maxHeight: 386 });
  });

  test("下に入らなくても、下の方が広いなら下に出して高さを下の余地に収める", () => {
    // 下の余地は 600 - 8 - 246 = 346、上の余地は 200 - 6 - 8 = 186
    expect(placeDropDown(rect(300, 200, 120, 40), { width: 200, height: 1000 }, viewport)).toEqual({
      top: 246,
      left: 300,
      maxHeight: 346,
    });
  });

  test("上下の余地は、渡した範囲（モーダルの覆い）の中で数える", () => {
    const bounds = { top: 100, bottom: 600 };
    // 上の余地は 500 - 6 - 108 = 386。画面の上端からなら 486 になる
    expect(
      placeDropDown(rect(300, 500, 120, 40), { width: 200, height: 1000 }, viewport, bounds),
    ).toEqual({ top: 108, left: 300, maxHeight: 386 });
  });

  test("右にはみ出すなら、画面の右端の余白へ寄せる", () => {
    expect(placeDropDown(rect(700, 100, 80, 32), { width: 200, height: 100 }, viewport).left).toBe(
      592,
    );
  });
});
