import { describe, expect, test, vi } from "vitest";
import type { JKFData, JKFMove } from "@/entities/kifu/model/jkf";
import {
  MAIN_LINE,
  branchIndexFromForkIndex,
  neighborBranchIndex,
  type DeleteQuery,
} from "@/entities/kifu/model/branch";
import type { CursorPath, ForkPointer } from "@/entities/kifu/model/cursor";
import {
  countMovesToDelete,
  deleteBranchInKifu,
  swapBranchesInKifu,
} from "@/entities/kifu/lib/branchEdit";
import { withRealMoves } from "@/entities/kifu/lib/__tests__/fixtures";

function mv(tag: string, forks?: JKFMove[][]): JKFMove {
  return forks ? { comments: [tag], forks } : { comments: [tag] };
}

function kifuWithTwoForks(): JKFData {
  return {
    header: {},
    moves: withRealMoves([
      mv("root"),
      mv("t1"),
      mv("main2", [[mv("f0")], [mv("f1")]]),
      mv("main3"),
    ]),
  };
}

const tags = (moves: JKFMove[] | undefined) => moves?.map((m) => m.comments?.[0]);

function cursorAt(tesuu: number, forkPointers: ForkPointer[]): CursorPath {
  return { tesuu, forkPointers };
}

describe("swapBranchesInKifu", () => {
  test("本譜と変化1を入れ替えると、te 以降の並びごと入れ替わる", () => {
    const kifu = kifuWithTwoForks();
    const res = swapBranchesInKifu(
      kifu,
      { te: 2, forkPointers: [], a: MAIN_LINE, b: branchIndexFromForkIndex(0) },
      null,
    );

    expect(res.changed).toBe(true);
    expect(tags(kifu.moves)).toEqual(["root", "t1", "f0"]);
    expect(kifu.moves[2].forks?.map(tags)).toEqual([["main2", "main3"], ["f1"]]);
  });

  test("入力の手のオブジェクトを書き換えない", () => {
    const kifu = kifuWithTwoForks();
    const forkHead = kifu.moves[2].forks![0][0];

    swapBranchesInKifu(
      kifu,
      { te: 2, forkPointers: [], a: MAIN_LINE, b: branchIndexFromForkIndex(0) },
      null,
    );

    expect(kifu.moves[2]).not.toBe(forkHead);
    expect(forkHead.forks).toBeUndefined();
  });

  test("複製するのは候補の先頭の手だけで、その先は元の棋譜と共有する", () => {
    const kifu = kifuWithTwoForks();
    const mainHead = kifu.moves[2];
    const mainTail = kifu.moves[3];

    swapBranchesInKifu(
      kifu,
      { te: 2, forkPointers: [], a: MAIN_LINE, b: branchIndexFromForkIndex(0) },
      null,
    );

    const movedMain = kifu.moves[2].forks![0];
    expect(movedMain[0]).not.toBe(mainHead);
    expect(movedMain[1]).toBe(mainTail);
  });
  test("MAIN_LINE より小さい添字は throw する", () => {
    const kifu = kifuWithTwoForks();
    expect(() =>
      swapBranchesInKifu(
        kifu,
        { te: 2, forkPointers: [], a: MAIN_LINE, b: neighborBranchIndex(MAIN_LINE, "up") },
        null,
      ),
    ).toThrow(/out of range/);
  });

  test("一覧の末尾で「下へ」を押した値は throw する", () => {
    const kifu = kifuWithTwoForks();
    expect(() =>
      swapBranchesInKifu(
        kifu,
        {
          te: 2,
          forkPointers: [],
          a: MAIN_LINE,
          b: neighborBranchIndex(branchIndexFromForkIndex(1), "down"),
        },
        null,
      ),
    ).toThrow(/out of range/);
  });

  test("候補数を超える添字は throw する", () => {
    const kifu = kifuWithTwoForks();
    expect(() =>
      swapBranchesInKifu(
        kifu,
        { te: 2, forkPointers: [], a: MAIN_LINE, b: branchIndexFromForkIndex(8) },
        null,
      ),
    ).toThrow();
  });
});

describe("deleteBranchInKifu", () => {
  test("本譜を消すと変化1が本譜に繰り上がり、残りの変化が1つ詰まる", () => {
    const kifu = kifuWithTwoForks();
    const res = deleteBranchInKifu(kifu, { te: 2, forkPointers: [], target: MAIN_LINE }, null);

    expect(res.changed).toBe(true);
    expect(tags(kifu.moves)).toEqual(["root", "t1", "f0"]);
    expect(kifu.moves[2].forks?.map(tags)).toEqual([["f1"]]);
  });

  test("変化が1本だけになったら forks は残さない", () => {
    const kifu: JKFData = {
      header: {},
      moves: withRealMoves([mv("root"), mv("t1"), mv("main2", [[mv("f0")]])]),
    };
    deleteBranchInKifu(
      kifu,
      { te: 2, forkPointers: [], target: branchIndexFromForkIndex(0) },
      null,
    );

    expect(tags(kifu.moves)).toEqual(["root", "t1", "main2"]);
    expect(kifu.moves[2].forks).toBeUndefined();
  });

  test("te=0 は throw する", () => {
    const kifu = kifuWithTwoForks();
    expect(() =>
      deleteBranchInKifu(kifu, { te: 0, forkPointers: [], target: MAIN_LINE }, null),
    ).toThrow();
    expect(kifu.moves).toHaveLength(4);
  });

  test("整数でない対象は throw する", () => {
    for (const target of [NaN, 0.5, 1.9]) {
      const kifu = kifuWithTwoForks();
      expect(() =>
        deleteBranchInKifu(kifu, { te: 2, forkPointers: [], target: target as never }, null),
      ).toThrow();
      expect(tags(kifu.moves)).toEqual(["root", "t1", "main2", "main3"]);
    }
  });

  test("範囲外の対象は throw する", () => {
    const kifu = kifuWithTwoForks();
    expect(() =>
      deleteBranchInKifu(
        kifu,
        { te: 2, forkPointers: [], target: branchIndexFromForkIndex(4) },
        null,
      ),
    ).toThrow();
  });
});

describe("複製の回数", () => {
  test("棋譜の深いコピーを取らない", () => {
    const spy = vi.spyOn(globalThis, "structuredClone");
    try {
      swapBranchesInKifu(
        kifuWithTwoForks(),
        { te: 2, forkPointers: [], a: MAIN_LINE, b: branchIndexFromForkIndex(0) },
        null,
      );
      expect(spy).not.toHaveBeenCalled();
    } finally {
      spy.mockRestore();
    }
  });
});

describe("throw したときの棋譜", () => {
  test("cursor が壊れていても、棋譜は書き換わらない", () => {
    const kifu = kifuWithTwoForks();
    const before = JSON.stringify(kifu);
    const cursor = cursorAt(2, [{ te: 2, forkIndex: -1 }]);

    expect(() =>
      deleteBranchInKifu(kifu, { te: 2, forkPointers: [], target: MAIN_LINE }, cursor),
    ).toThrow();
    expect(JSON.stringify(kifu)).toBe(before);

    expect(() =>
      swapBranchesInKifu(
        kifu,
        { te: 2, forkPointers: [], a: MAIN_LINE, b: branchIndexFromForkIndex(0) },
        cursor,
      ),
    ).toThrow();
    expect(JSON.stringify(kifu)).toBe(before);
  });
});

describe("削除後のカーソル", () => {
  test("消えた候補より後ろにいたら、同じ変化を指し続けるよう番号が詰まる", () => {
    const kifu = kifuWithTwoForks();
    const cursor = cursorAt(2, [{ te: 2, forkIndex: 1 }]);
    const res = deleteBranchInKifu(kifu, { te: 2, forkPointers: [], target: MAIN_LINE }, cursor);

    expect(kifu.moves[2].forks?.map(tags)).toEqual([["f1"]]);
    expect(res.nextCursor?.forkPointers).toEqual([{ te: 2, forkIndex: 0 }]);
  });

  test("消えた候補の中にいたら、その手数の本譜へ退避する", () => {
    const kifu = kifuWithTwoForks();
    const cursor = cursorAt(2, [{ te: 2, forkIndex: 0 }]);
    const res = deleteBranchInKifu(
      kifu,
      { te: 2, forkPointers: [], target: branchIndexFromForkIndex(0) },
      cursor,
    );

    expect(res.nextCursor?.tesuu).toBe(2);
    expect(res.nextCursor?.forkPointers).toEqual([]);
  });

  test("候補が全部消えたら、その手前まで戻る", () => {
    const kifu: JKFData = { header: {}, moves: withRealMoves([mv("root"), mv("t1"), mv("main2")]) };
    const cursor = cursorAt(2, []);
    const res = deleteBranchInKifu(kifu, { te: 2, forkPointers: [], target: MAIN_LINE }, cursor);

    expect(tags(kifu.moves)).toEqual(["root", "t1"]);
    expect(res.nextCursor?.tesuu).toBe(1);
  });
});

describe("空の変化", () => {
  test("先頭が null の変化でも throw する", () => {
    const kifu: JKFData = {
      header: {},
      moves: withRealMoves([
        mv("root"),
        mv("t1"),
        mv("main2", [[null as unknown as JKFMove], [mv("f1")]]),
      ]),
    };
    expect(() =>
      swapBranchesInKifu(
        kifu,
        { te: 2, forkPointers: [], a: MAIN_LINE, b: branchIndexFromForkIndex(0) },
        null,
      ),
    ).toThrow();
  });

  test("手を捏造せず throw する", () => {
    const kifu: JKFData = {
      header: {},
      moves: withRealMoves([mv("root"), mv("t1"), mv("main2", [[], [mv("f1")]])]),
    };
    expect(() =>
      swapBranchesInKifu(
        kifu,
        { te: 2, forkPointers: [], a: MAIN_LINE, b: branchIndexFromForkIndex(0) },
        null,
      ),
    ).toThrow();
  });
});

describe("同じ手数の入れ子の変化", () => {
  test("持ち上げて平坦にしてから書き戻す", () => {
    const kifu: JKFData = {
      header: {},
      moves: withRealMoves([mv("root"), mv("t1"), mv("main2", [[mv("f0", [[mv("g0")]])]])]),
    };
    swapBranchesInKifu(
      kifu,
      {
        te: 2,
        forkPointers: [],
        a: branchIndexFromForkIndex(0),
        b: branchIndexFromForkIndex(1),
      },
      null,
    );

    expect(tags(kifu.moves)).toEqual(["root", "t1", "main2"]);
    expect(kifu.moves[2].forks?.map(tags)).toEqual([["g0"], ["f0"]]);
  });
});

describe("cursor の forkPointers が正規化されていないとき", () => {
  function nestedKifu(): JKFData {
    return {
      header: {},
      moves: withRealMoves([
        mv("root"),
        mv("m1", [[mv("v1"), mv("v2", [[mv("w2"), mv("w3", [[mv("x3")]])]])]]),
        mv("m2"),
      ]),
    };
  }

  const prefix: ForkPointer[] = [
    { te: 1, forkIndex: 0 },
    { te: 2, forkIndex: 0 },
  ];

  test("並び順が崩れていても同じ stream と判定して選択を patch する", () => {
    const swapAt3 = (forkPointers: ForkPointer[]) =>
      swapBranchesInKifu(
        nestedKifu(),
        { te: 3, forkPointers: prefix, a: MAIN_LINE, b: branchIndexFromForkIndex(0) },
        { tesuu: 3, forkPointers },
      );

    const sorted = swapAt3([...prefix, { te: 3, forkIndex: 0 }]);
    const unsorted = swapAt3([{ te: 3, forkIndex: 0 }, prefix[1], prefix[0]]);

    expect(sorted.nextCursor?.forkPointers).toEqual(prefix);
    expect(unsorted.nextCursor?.forkPointers).toEqual(sorted.nextCursor?.forkPointers);
  });
});

function countAll(moves: JKFMove[] | undefined): number {
  return (moves ?? []).reduce(
    (n, m) => n + 1 + (m.forks ?? []).reduce((s, f) => s + countAll(f), 0),
    0,
  );
}

describe("countMovesToDelete", () => {
  test("数えた手数と、実際に消える手数が一致する", () => {
    const q: DeleteQuery = { te: 2, forkPointers: [], target: branchIndexFromForkIndex(0) };

    const counted = countMovesToDelete(kifuWithTwoForks(), q);

    const kifu = kifuWithTwoForks();
    const before = countAll(kifu.moves);
    deleteBranchInKifu(kifu, q, null);

    expect(counted).toBe(before - countAll(kifu.moves));
  });

  test("消える線の中にぶら下がる変化も数える", () => {
    const nested = (): JKFData => ({
      header: {},
      moves: withRealMoves([
        mv("root"),
        mv("t1"),
        mv("main2", [[mv("f0a"), mv("f0b", [[mv("g0"), mv("g1"), mv("g2")]])]]),
        mv("main3"),
      ]),
    });
    const q: DeleteQuery = { te: 2, forkPointers: [], target: branchIndexFromForkIndex(0) };

    const counted = countMovesToDelete(nested(), q);
    expect(counted).toBe(5);

    const kifu = nested();
    const before = countAll(kifu.moves);
    deleteBranchInKifu(kifu, q, null);

    expect(counted).toBe(before - countAll(kifu.moves));
  });

  test("本譜は te 以降の手数を数える", () => {
    expect(
      countMovesToDelete(kifuWithTwoForks(), { te: 2, forkPointers: [], target: MAIN_LINE }),
    ).toBe(2);
  });

  test("数えるだけで棋譜を書き換えない", () => {
    const kifu = kifuWithTwoForks();
    const snapshot = JSON.stringify(kifu);

    countMovesToDelete(kifu, { te: 2, forkPointers: [], target: branchIndexFromForkIndex(0) });

    expect(JSON.stringify(kifu)).toBe(snapshot);
  });

  test("範囲外の target は範囲の検査で落ちる（削除と同じ条件）", () => {
    expect(() =>
      countMovesToDelete(kifuWithTwoForks(), {
        te: 2,
        forkPointers: [],
        target: 99 as never,
      }),
    ).toThrow(/out of range/);
  });

  test("整数でない target も落ちる", () => {
    expect(() =>
      countMovesToDelete(kifuWithTwoForks(), {
        te: 2,
        forkPointers: [],
        target: 0.5 as never,
      }),
    ).toThrow(/not an integer/);
  });
});
