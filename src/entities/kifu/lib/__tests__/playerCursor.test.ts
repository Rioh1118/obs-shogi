import { describe, expect, test } from "vitest";
import { KifuPlayer } from "@/entities/kifu/lib/kifuPlayer";
import type { JKFData, JKFMove } from "@/entities/kifu/model/jkf";
import { cursorKey } from "@/entities/kifu/model/cursor";
import {
  cursorFromPlayer,
  observedPointerOf,
  reachedCursor,
} from "@/entities/kifu/lib/playerCursor";
import { buildPlayer } from "@/entities/kifu/lib/buildPlayer";
import { withRealMoves } from "@/entities/kifu/lib/__tests__/fixtures";

const mv = (tag: string, forks?: JKFMove[][]): JKFMove =>
  forks ? { comments: [tag], forks } : { comments: [tag] };

const kifu = (): JKFData => ({
  header: {},
  moves: withRealMoves([mv("root"), mv("t1"), mv("t2", [[mv("f2"), mv("f3")]]), mv("t3")]),
});

describe("cursorFromPlayer", () => {
  test("開始局面では選択を持たない", () => {
    const c = cursorFromPlayer(new KifuPlayer(kifu()));

    expect(c.tesuu).toBe(0);
    expect(c.forkPointers).toEqual([]);
  });

  test("本譜を進んだだけなら選択は空", () => {
    const player = new KifuPlayer(kifu());
    player.goto(3);

    expect(cursorFromPlayer(player).forkPointers).toEqual([]);
  });

  test("変化に降りていれば、実際に降りた選択を持つ", () => {
    const player = new KifuPlayer(kifu());
    player.goto(3, [{ te: 2, forkIndex: 0 }]);

    const c = cursorFromPlayer(player);
    expect(c.tesuu).toBe(3);
    expect(c.forkPointers).toEqual([{ te: 2, forkIndex: 0 }]);
  });

  test("tesuuPointer は tesuu と forkPointers に対応する", () => {
    const player = new KifuPlayer(kifu());
    player.goto(3, [{ te: 2, forkIndex: 0 }]);

    const c = cursorFromPlayer(player);
    expect(c.tesuuPointer).toBe(cursorKey({ tesuu: c.tesuu, forkPointers: c.forkPointers }));
  });
});

describe("reachedCursor", () => {
  test("要求どおりの局面に着いていれば true", () => {
    const player = new KifuPlayer(kifu());
    const path = { tesuu: 3, forkPointers: [{ te: 2, forkIndex: 0 }] };
    player.goto(path.tesuu, path.forkPointers);

    expect(reachedCursor(player, path)).toBe(true);
  });

  test("線の長さを超える tesuu を要求すると false", () => {
    const path = { tesuu: 40, forkPointers: [] };
    const player = buildPlayer(kifu(), path);

    expect(player.tesuu).toBe(3);
    expect(reachedCursor(player, path)).toBe(false);
  });

  test("実在しない変化を要求すると、同じ tesuu でも false", () => {
    const player = new KifuPlayer(kifu());
    const path = { tesuu: 3, forkPointers: [{ te: 2, forkIndex: 9 }] };
    player.goto(path.tesuu, path.forkPointers);

    expect(player.tesuu).toBe(path.tesuu);
    expect(reachedCursor(player, path)).toBe(false);
  });
});

describe("observedPointerOf", () => {
  test("cursor があればその観測値を返す", () => {
    const path = { tesuu: 3, forkPointers: [] };
    const player = buildPlayer(kifu(), path);
    const cursor = cursorFromPlayer(player);

    expect(observedPointerOf(cursor, player)).toBe(cursor.tesuuPointer);
  });

  test("cursor が null なら player から観測する", () => {
    const player = buildPlayer(kifu(), { tesuu: 2, forkPointers: [] });

    expect(observedPointerOf(null, player)).toBe(cursorFromPlayer(player).tesuuPointer);
  });

  test("player が先に進んでいても、渡した cursor の値を返す", () => {
    const player = buildPlayer(kifu(), { tesuu: 1, forkPointers: [] });
    const before = cursorFromPlayer(player);
    player.forward();

    expect(observedPointerOf(before, player)).toBe(before.tesuuPointer);
    expect(observedPointerOf(before, player)).not.toBe(cursorFromPlayer(player).tesuuPointer);
  });
});
