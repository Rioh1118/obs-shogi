import { describe, expect, test } from "vitest";
import { KifuPlayer } from "@/entities/kifu/lib/kifuPlayer";
import type { JKFData, JKFMove } from "@/entities/kifu/model/jkf";
import { ROOT_CURSOR, cursorKey, type CursorPath } from "@/entities/kifu/model/cursor";
import { buildPlayer, gotoPath, playerAtMainLineEnd } from "@/entities/kifu/lib/buildPlayer";
import { withRealMoves } from "@/entities/kifu/lib/__tests__/fixtures";

const mv = (tag: string, forks?: JKFMove[][]): JKFMove =>
  forks ? { comments: [tag], forks } : { comments: [tag] };

const kifu = (): JKFData => ({
  header: {},
  moves: withRealMoves([mv("root"), mv("t1"), mv("t2", [[mv("f2"), mv("f3")]]), mv("t3")]),
});

const at = (tesuu: number, forkPointers: CursorPath["forkPointers"]): CursorPath => ({
  tesuu,
  forkPointers,
});

describe("buildPlayer", () => {
  test("cursor が無ければ開始局面のまま", () => {
    expect(buildPlayer(kifu(), null).tesuu).toBe(0);
  });

  test("計画に沿って変化へ降りる", () => {
    const player = buildPlayer(kifu(), at(3, [{ te: 2, forkIndex: 0 }]));

    expect(player.tesuu).toBe(3);
    expect(player.currentStream[3]?.comments).toEqual(["f3"]);
  });

  test("tesuu より先の forkPointers は落として渡す", () => {
    const player = buildPlayer(kifu(), at(1, [{ te: 2, forkIndex: 0 }]));

    expect(player.tesuu).toBe(1);
    expect(player.currentStream[2]?.comments).toEqual(["t2"]);
  });
});

describe("gotoPath", () => {
  test("変化の中から開始局面へ戻すと、選択も落ちる", () => {
    const player = new KifuPlayer(kifu());
    player.goto(3, [{ te: 2, forkIndex: 0 }]);
    expect(player.currentStream[3]?.comments).toEqual(["f3"]);

    gotoPath(player, ROOT_CURSOR);

    expect(player.tesuu).toBe(0);
    expect(player.getForkPointers()).toEqual([]);
    expect(player.currentStream[3]?.comments).toEqual(["t3"]);
    expect(player.getTesuuPointer(0)).toBe(cursorKey(ROOT_CURSOR));
  });

  test("同じ局面へ二度渡しても結果が変わらない", () => {
    const player = new KifuPlayer(kifu());
    const path = at(3, [{ te: 2, forkIndex: 0 }]);

    gotoPath(player, path);
    const once = player.getTesuuPointer(3);
    gotoPath(player, path);

    expect(player.getTesuuPointer(3)).toBe(once);
  });
});

describe("playerAtMainLineEnd", () => {
  test("変化があっても、本譜の最後の手に着く", () => {
    const player = playerAtMainLineEnd(kifu());

    expect(player.tesuu).toBe(3);
    expect(player.currentStream[3]?.comments).toEqual(["t3"]);
  });

  test("渡した棋譜を複製しない", () => {
    const jkf = kifu();

    expect(playerAtMainLineEnd(jkf).kifu).toBe(jkf);
  });
});
