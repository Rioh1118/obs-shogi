import { describe, expect, test } from "vitest";
import type { JKFData, JKFMove } from "@/entities/kifu/model/jkf";
import { ROOT_CURSOR } from "@/entities/kifu/model/cursor";
import { buildPlayer } from "@/entities/kifu/lib/buildPlayer";
import { cursorOnReplacedKifu } from "@/entities/kifu/lib/cursorOnReplacedKifu";
import { cursorFromPlayer } from "@/entities/kifu/lib/playerCursor";
import { withRealMoves } from "@/entities/kifu/lib/__tests__/fixtures";

const mv = (tag: string, forks?: JKFMove[][]): JKFMove =>
  forks ? { comments: [tag], forks } : { comments: [tag] };

/** 本譜を `count` 手。2手目に1手の変化 */
const kifu = (count: number): JKFData => ({
  header: {},
  moves: withRealMoves([
    mv("root"),
    ...Array.from({ length: count }, (_, i) =>
      i === 1 ? mv(`t${i + 1}`, [[mv("f2")]]) : mv(`t${i + 1}`),
    ),
  ]),
});

const cursorAt = (
  jkf: JKFData,
  tesuu: number,
  forkPointers = [] as { te: number; forkIndex: number }[],
) => cursorFromPlayer(buildPlayer(jkf, { tesuu, forkPointers }));

describe("cursorOnReplacedKifu", () => {
  test("先端を追わせると、新しい本譜の最後の手に着く", () => {
    const before = kifu(3);

    expect(cursorOnReplacedKifu({ jkf: before, cursor: ROOT_CURSOR }, kifu(4), true)?.tesuu).toBe(
      4,
    );
  });

  test("本譜の最後の手に居れば、新しい最後の手に着く", () => {
    const before = kifu(3);

    expect(
      cursorOnReplacedKifu({ jkf: before, cursor: cursorAt(before, 3) }, kifu(4), false)?.tesuu,
    ).toBe(4);
  });

  test("遡っていれば、同じ位置に留まる", () => {
    const before = kifu(3);

    expect(
      cursorOnReplacedKifu({ jkf: before, cursor: cursorAt(before, 1) }, kifu(4), false)?.tesuu,
    ).toBe(1);
  });

  test("変化の最後の手に居ても、変化に留まる", () => {
    const before = kifu(3);
    const onFork = cursorAt(before, 2, [{ te: 2, forkIndex: 0 }]);

    expect(cursorOnReplacedKifu({ jkf: before, cursor: onFork }, kifu(4), false)).toEqual(onFork);
  });

  test("居た位置が新しい棋譜に無ければ、新しい本譜の最後の手に着く", () => {
    const before = kifu(3);
    const onFork = cursorAt(before, 2, [{ te: 2, forkIndex: 0 }]);
    const withoutFork: JKFData = {
      header: {},
      moves: withRealMoves([mv("root"), mv("t1"), mv("t2"), mv("t3")]),
    };

    expect(cursorOnReplacedKifu({ jkf: before, cursor: onFork }, withoutFork, false)?.tesuu).toBe(
      3,
    );
  });

  test("新しい棋譜を組めなければ `null`", () => {
    const before = kifu(1);
    const broken = {
      header: {},
      moves: [{}, { move: { from: { x: 5, y: 5 }, to: { x: 5, y: 4 }, piece: "FU", color: 0 } }],
    } as JKFData;

    expect(cursorOnReplacedKifu({ jkf: before, cursor: ROOT_CURSOR }, broken, true)).toBeNull();
  });
});
