// @vitest-environment happy-dom
import { Color } from "@/shared/lib/shogi/values";
import { afterEach, describe, expect, test, vi } from "vitest";
import { act, cleanup, render } from "@testing-library/react";

import { GameProvider } from "@/entities/game/model/provider";
import { useGame } from "@/entities/game/model/useGame";
import type { GameContextType, GamePersistence, MoveGate } from "@/entities/game/model/types";
import { branchIndexFromForkIndex, MAIN_LINE } from "@/entities/kifu/model/branch";
import type { JKFData } from "@/entities/kifu/model/jkf";
import { Err, Ok } from "@/shared/lib/result";

const FORKED: JKFData = {
  header: {},
  moves: [
    { comments: ["開始"] },
    { move: { from: { x: 7, y: 7 }, to: { x: 7, y: 6 }, piece: "FU", color: Color.Black } },
    {
      comments: ["本線の2手目"],
      move: { from: { x: 3, y: 3 }, to: { x: 3, y: 4 }, piece: "FU", color: Color.White },
      forks: [
        [
          {
            comments: ["変化の2手目"],
            move: { from: { x: 8, y: 3 }, to: { x: 8, y: 4 }, piece: "FU", color: Color.White },
          },
          { move: { from: { x: 2, y: 7 }, to: { x: 2, y: 6 }, piece: "FU", color: Color.Black } },
          { move: { from: { x: 8, y: 4 }, to: { x: 8, y: 5 }, piece: "FU", color: Color.White } },
        ],
      ],
    },
    { move: { from: { x: 2, y: 7 }, to: { x: 2, y: 6 }, piece: "FU", color: Color.Black } },
  ],
};

const HIRATE: JKFData = { header: {}, moves: [{}] };

const PINNED_SILVER: JKFData = {
  header: {},
  initial: {
    preset: "OTHER",
    data: {
      color: Color.Black,
      board: boardOf([
        { x: 2, y: 1, color: Color.White, kind: "OU" },
        { x: 5, y: 5, color: Color.White, kind: "HI" },
        { x: 5, y: 7, color: Color.Black, kind: "GI" },
        { x: 5, y: 8, color: Color.Black, kind: "OU" },
      ]),
      hands: [{ KI: 1 }, {}],
    },
  },
  moves: [{}],
} as unknown as JKFData;

function boardOf(pieces: { x: number; y: number; color: Color; kind: string }[]) {
  const board: { color?: Color; kind?: string }[][] = Array.from({ length: 9 }, () =>
    Array.from({ length: 9 }, () => ({})),
  );
  for (const { x, y, color, kind } of pieces) board[x - 1][y - 1] = { color, kind };
  return board;
}

const SAVED: GamePersistence = { absPath: "/w/a.kif", save: async () => Ok(undefined) };

function mountGame(persistence: GamePersistence | null = SAVED, moveGate?: MoveGate) {
  const seen: { current: GameContextType | null } = { current: null };

  function Probe() {
    seen.current = useGame();
    return null;
  }

  render(
    <GameProvider persistence={persistence ?? undefined} moveGate={moveGate}>
      <Probe />
    </GameProvider>,
  );

  return seen;
}

async function mountLoaded(
  jkf: JKFData,
  persistence: GamePersistence | null = SAVED,
  moveGate?: MoveGate,
) {
  const game = mountGame(persistence, moveGate);
  await act(async () => {
    const loaded = await game.current!.loadGame(jkf, "/w/a.kif");
    expect(loaded.success).toBe(true);
  });
  return game;
}

function destinations(game: { current: GameContextType | null }) {
  return game.current!.view.legalMoves.map((move) => move.to);
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("view", () => {
  test("何も読み込んでいなければ空を返す", () => {
    const { view } = mountGame().current!;

    expect(view).toEqual({
      pieces: null,
      kifu: null,
      lastMove: null,
      currentMove: undefined,
      currentMoveText: "",
      currentComments: [],
      currentTurn: Color.Black,
      currentTesuu: 0,
      totalMoves: 0,
      currentSfen: null,
      legalMoves: [],
      hasKifu: false,
      canGoForward: false,
      canGoBackward: false,
      trial: null,
    });
  });

  test("開始局面の SFEN は手数が 1 で、手の情報を持たない", async () => {
    const { view } = (await mountLoaded(FORKED)).current!;

    expect(view.currentSfen).toBe(
      "lnsgkgsnl/1r5b1/ppppppppp/9/9/9/PPPPPPPPP/1B5R1/LNSGKGSNL b - 1",
    );
    expect(view.currentMove).toBeUndefined();
    expect(view.lastMove).toBeNull();
    expect(view.currentComments).toEqual(["開始"]);
    expect(view.totalMoves).toBe(3);
  });

  test("進めた局面の手番、手、コメント、SFEN を映す", async () => {
    const game = await mountLoaded(FORKED);

    act(() => game.current!.goToIndex(2));

    const { view } = game.current!;
    expect(view.currentTurn).toBe(Color.Black);
    expect(view.currentMove?.to).toEqual({ x: 3, y: 4 });
    expect(view.lastMove?.to).toEqual({ x: 3, y: 4 });
    expect(view.currentComments).toEqual(["本線の2手目"]);
    expect(view.currentSfen?.endsWith(" b - 2")).toBe(true);
  });

  test("終端の手数は分岐の進路に沿う", async () => {
    const game = await mountLoaded(FORKED);
    const forkPointers = [{ te: 2, forkIndex: 0 }];

    act(() => game.current!.applyCursor({ tesuu: 2, forkPointers }));
    expect(game.current!.view.totalMoves).toBe(4);

    act(() => game.current!.goToStart());
    expect(game.current!.view.totalMoves).toBe(4);
  });
});

describe("局面の移動", () => {
  test("1手ずつ進めて戻す", async () => {
    const game = await mountLoaded(FORKED);

    act(() => game.current!.nextMove());
    expect(game.current!.state.cursor?.tesuu).toBe(1);

    act(() => game.current!.previousMove());
    expect(game.current!.state.cursor?.tesuu).toBe(0);
  });

  test("端では state を作り直さない", async () => {
    const game = await mountLoaded(FORKED);
    const atStart = game.current!.state;

    act(() => game.current!.previousMove());
    act(() => game.current!.goToStart());
    expect(game.current!.state).toBe(atStart);

    act(() => game.current!.goToEnd());
    const atEnd = game.current!.state;
    expect(atEnd.cursor?.tesuu).toBe(3);

    act(() => game.current!.nextMove());
    act(() => game.current!.goToEnd());
    expect(game.current!.state).toBe(atEnd);
  });

  test("選んだ変化の線を進路として辿る", async () => {
    const game = await mountLoaded(FORKED);
    const forkPointers = [{ te: 2, forkIndex: 0 }];

    act(() => game.current!.applyCursor({ tesuu: 1, forkPointers }));
    expect(game.current!.state.cursor?.forkPointers).toEqual([]);
    expect(game.current!.state.branchPlan).toEqual(forkPointers);

    act(() => game.current!.goToEnd());
    expect(game.current!.state.cursor?.tesuu).toBe(4);
    expect(game.current!.state.cursor?.forkPointers).toEqual(forkPointers);
  });

  test("進める余地を手数で答える", async () => {
    const game = await mountLoaded(FORKED);
    expect(game.current!.view.canGoBackward).toBe(false);
    expect(game.current!.view.canGoForward).toBe(true);

    act(() => game.current!.goToEnd());
    expect(game.current!.view.canGoBackward).toBe(true);
    expect(game.current!.view.canGoForward).toBe(false);
    expect(game.current!.view.totalMoves).toBe(3);
  });

  test("移動すると駒の選択を解く", async () => {
    const game = await mountLoaded(FORKED);
    await act(() => game.current!.selectSquare(7, 7));
    expect(game.current!.state.selectedPosition).not.toBeNull();

    act(() => game.current!.nextMove());
    expect(game.current!.state.selectedPosition).toBeNull();
  });
});

describe("盤の升の選択", () => {
  test("手番の駒を選び、行き先を候補に出す", async () => {
    const game = await mountLoaded(HIRATE);

    await act(() => game.current!.selectSquare(7, 7));

    expect(game.current!.state.selectedPosition).toEqual({ type: "square", x: 7, y: 7 });
    expect(destinations(game)).toEqual([{ x: 7, y: 6 }]);
  });

  test("動かすと王手放置になる手は候補に出さない", async () => {
    const game = await mountLoaded(PINNED_SILVER);

    await act(() => game.current!.selectSquare(5, 7));

    expect(destinations(game)).toEqual([{ x: 5, y: 6 }]);
  });

  test("相手の駒と空の升は選べない", async () => {
    const game = await mountLoaded(HIRATE);

    await act(() => game.current!.selectSquare(3, 3));
    expect(game.current!.state.selectedPosition).toBeNull();

    await act(() => game.current!.selectSquare(5, 5));
    expect(game.current!.state.selectedPosition).toBeNull();
  });

  test("同じ升をもう一度押すと選択を解く", async () => {
    const game = await mountLoaded(HIRATE);

    await act(() => game.current!.selectSquare(7, 7));
    await act(() => game.current!.selectSquare(7, 7));

    expect(game.current!.state.selectedPosition).toBeNull();
    expect(game.current!.view.legalMoves).toEqual([]);
  });

  test("選んだまま別の手番の駒を押すと持ち替える", async () => {
    const game = await mountLoaded(HIRATE);

    await act(() => game.current!.selectSquare(7, 7));
    await act(() => game.current!.selectSquare(2, 7));

    expect(game.current!.state.selectedPosition).toEqual({ type: "square", x: 2, y: 7 });
  });

  test("選んだまま行けない升を押すと選択を解く", async () => {
    const game = await mountLoaded(HIRATE);

    await act(() => game.current!.selectSquare(7, 7));
    await act(() => game.current!.selectSquare(5, 5));

    expect(game.current!.state.selectedPosition).toBeNull();
    expect(game.current!.state.cursor?.tesuu).toBe(0);
  });

  test("行ける升を押すと指し、棋譜へ積む", async () => {
    const game = await mountLoaded(HIRATE);

    await act(() => game.current!.selectSquare(7, 7));
    await act(() => game.current!.selectSquare(7, 6));

    expect(game.current!.state.cursor?.tesuu).toBe(1);
    expect(game.current!.state.selectedPosition).toBeNull();
    expect(game.current!.view.currentMove).toMatchObject({
      from: { x: 7, y: 7 },
      to: { x: 7, y: 6 },
      piece: "FU",
      color: Color.Black,
    });
  });

  test("成りの指定を手へ渡す", async () => {
    const jkf: JKFData = {
      header: {},
      moves: [
        {},
        { move: { from: { x: 7, y: 7 }, to: { x: 7, y: 6 }, piece: "FU", color: Color.Black } },
        { move: { from: { x: 3, y: 3 }, to: { x: 3, y: 4 }, piece: "FU", color: Color.White } },
      ],
    };
    const game = await mountLoaded(jkf);
    act(() => game.current!.goToEnd());

    await act(() => game.current!.selectSquare(8, 8));
    await act(() => game.current!.selectSquare(2, 2));
    expect(game.current!.state.promotionAsk).toMatchObject({ piece: "KA", to: { x: 2, y: 2 } });
    await act(() => game.current!.answerPromotion(true));

    expect(game.current!.view.currentMove).toMatchObject({ piece: "KA", promote: true });
    expect(game.current!.state.promotionAsk).toBeNull();
  });

  test("判定が投げたら、理由をコンソールに出力する", async () => {
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    const game = await mountLoaded(HIRATE);

    await act(() => game.current!.selectSquare(10, 1));

    expect(logged).toHaveBeenCalledWith("[game] Failed to select square", expect.any(Error));
  });

  test("棋譜が無ければ何もしない", async () => {
    const game = mountGame();

    await act(() => game.current!.selectSquare(7, 7));
    act(() => game.current!.selectHand(Color.Black, "FU"));

    expect(game.current!.state.selectedPosition).toBeNull();
  });
});

describe("駒台の選択", () => {
  test("手番の持ち駒を選び、空いている升を候補に出す", async () => {
    const game = await mountLoaded(PINNED_SILVER);

    act(() => game.current!.selectHand(Color.Black, "KI"));

    expect(game.current!.state.selectedPosition).toEqual({
      type: "hand",
      color: Color.Black,
      kind: "KI",
    });
    expect(destinations(game)).toHaveLength(81 - 4);
    expect(destinations(game)).not.toContainEqual({ x: 5, y: 7 });
  });

  test("手番でない側の駒台は選べない", async () => {
    const game = await mountLoaded(PINNED_SILVER);

    act(() => game.current!.selectHand(Color.White, "KI"));

    expect(game.current!.state.selectedPosition).toBeNull();
  });

  test("打てる升が無い駒は選べない", async () => {
    const game = await mountLoaded(PINNED_SILVER);

    act(() => game.current!.selectHand(Color.Black, "HI"));

    expect(game.current!.state.selectedPosition).toBeNull();
  });

  test("選んだ持ち駒を空いている升へ打つ", async () => {
    const game = await mountLoaded(PINNED_SILVER);

    act(() => game.current!.selectHand(Color.Black, "KI"));
    await act(() => game.current!.selectSquare(1, 9));

    expect(game.current!.state.cursor?.tesuu).toBe(1);
    const played = game.current!.view.currentMove;
    expect(played).toMatchObject({ to: { x: 1, y: 9 }, piece: "KI", color: Color.Black });
    expect(played?.from).toBeUndefined();
  });

  test("持ち駒を選んだまま打てない升を押すと、手番の駒でも選ばず解く", async () => {
    const game = await mountLoaded(PINNED_SILVER);

    act(() => game.current!.selectHand(Color.Black, "KI"));
    await act(() => game.current!.selectSquare(5, 7));

    expect(game.current!.state.selectedPosition).toBeNull();
    expect(game.current!.state.cursor?.tesuu).toBe(0);
  });

  test("`moveGate` が断った駒打ちは積まず、選択を解く", async () => {
    const refuse: MoveGate = { accept: async () => false };
    const game = await mountLoaded(PINNED_SILVER, SAVED, refuse);

    act(() => game.current!.selectHand(Color.Black, "KI"));
    await act(() => game.current!.selectSquare(1, 9));

    expect(game.current!.state.cursor?.tesuu).toBe(0);
    expect(game.current!.state.selectedPosition).toBeNull();
  });
});

describe("着けない位置への移動", () => {
  test("移動しないで、理由をコンソールに出力する", async () => {
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    const game = await mountLoaded(FORKED);
    const before = game.current!.state.cursor;

    act(() => game.current!.applyCursor({ tesuu: 3, forkPointers: [{ te: 2, forkIndex: -1 }] }));

    expect(game.current!.state.cursor).toBe(before);
    expect(logged).toHaveBeenCalledWith("[game] Failed to apply cursor", expect.any(Error));
  });
});

describe("保存先の無い書き込み", () => {
  test("盤で指した手は戻り、失敗をコンソールに出力する", async () => {
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    const game = await mountLoaded(HIRATE, null);

    await act(() => game.current!.selectSquare(7, 7));
    await act(() => game.current!.selectSquare(7, 6));

    expect(game.current!.state.cursor?.tesuu).toBe(0);
    expect(logged).toHaveBeenCalledWith(
      "[game] 指し手を保存できませんでした",
      "保存先が決まっていません",
    );
  });
});

describe("分岐の編集", () => {
  const forked = { te: 2, forkPointers: [] };
  const SWAP = { ...forked, a: MAIN_LINE, b: branchIndexFromForkIndex(0) };
  const DELETE = { ...forked, target: branchIndexFromForkIndex(0) };

  test.each([
    ["swapBranches", (game: GameContextType) => game.swapBranches(SWAP)],
    ["deleteBranch", (game: GameContextType) => game.deleteBranch(DELETE)],
  ])("%s は棋譜が無ければ何もせず成功を返す", async (_name, write) => {
    const game = mountGame();

    await act(async () => {
      expect(await write(game.current!)).toEqual(Ok(undefined));
    });

    expect(game.current!.state.blockingWrites).toBe(0);
  });

  test("候補を入れ替えて保存する", async () => {
    const saved: JKFData[] = [];
    const game = await mountLoaded(FORKED, {
      absPath: "/w/a.kif",
      save: async (jkf) => {
        saved.push(jkf);
        return Ok(undefined);
      },
    });

    await act(async () => {
      expect(await game.current!.swapBranches(SWAP)).toEqual(Ok(undefined));
    });

    expect(saved).toHaveLength(1);
    expect(game.current!.state.jkf).toBe(saved[0]);
    expect(saved[0].moves[2].comments).toEqual(["変化の2手目"]);
    expect(game.current!.state.isLoading).toBe(false);
  });

  test("保存を待っている間は「操作中」を立てる", async () => {
    let finishSave!: () => void;
    const game = await mountLoaded(FORKED, {
      absPath: "/w/a.kif",
      save: () =>
        new Promise((resolve) => {
          finishSave = () => resolve(Ok(undefined));
        }),
    });

    let writing!: ReturnType<GameContextType["swapBranches"]>;
    await act(async () => {
      writing = game.current!.swapBranches(SWAP);
    });
    expect(game.current!.state.isLoading).toBe(true);

    await act(async () => {
      finishSave();
      await writing;
    });
    expect(game.current!.state.isLoading).toBe(false);
  });

  test("同じ候補どうしの入れ替えは書かない", async () => {
    let saves = 0;
    const game = await mountLoaded(FORKED, {
      absPath: "/w/a.kif",
      save: async () => {
        saves += 1;
        return Ok(undefined);
      },
    });
    const before = game.current!.state.jkf;

    await act(async () => {
      const unchanged = await game.current!.swapBranches({ ...forked, a: MAIN_LINE, b: MAIN_LINE });
      expect(unchanged).toEqual(Ok(undefined));
    });

    expect(saves).toBe(0);
    expect(game.current!.state.jkf).toBe(before);
    expect(game.current!.state.isLoading).toBe(false);
  });

  test("入れ替えの保存に失敗したら、棋譜もカーソルも戻す", async () => {
    const game = await mountLoaded(FORKED, {
      absPath: "/w/a.kif",
      save: async () => Err("書けない"),
    });
    act(() => game.current!.applyCursor({ tesuu: 3, forkPointers: [{ te: 2, forkIndex: 0 }] }));
    const before = game.current!.state;

    await act(async () => {
      expect(await game.current!.swapBranches(SWAP)).toEqual(Err("書けない"));
    });

    expect(game.current!.state.jkf).toBe(before.jkf);
    expect(game.current!.state.cursor).toBe(before.cursor);
    expect(game.current!.state.branchPlan).toBe(before.branchPlan);
  });

  describe("現在の手より後の計画", () => {
    const pawn = (color: Color, x: number, from: number, to: number) => ({
      move: { from: { x, y: from }, to: { x, y: to }, piece: "FU" as const, color },
    });
    const NESTED: JKFData = {
      header: {},
      moves: [
        {},
        pawn(Color.Black, 7, 7, 6),
        {
          ...pawn(Color.White, 3, 3, 4),
          forks: [
            [
              pawn(Color.White, 8, 3, 4),
              pawn(Color.Black, 2, 7, 6),
              { ...pawn(Color.White, 8, 4, 5), forks: [[pawn(Color.White, 1, 3, 4)]] },
            ],
            [pawn(Color.White, 1, 3, 4)],
          ],
        } as JKFData["moves"][number],
        pawn(Color.Black, 2, 7, 6),
        { ...pawn(Color.White, 9, 3, 4), forks: [[pawn(Color.White, 5, 3, 4)]] },
      ],
    };
    const PLAN = [
      { te: 2, forkIndex: 0 },
      { te: 4, forkIndex: 0 },
    ];
    const first = branchIndexFromForkIndex(0);
    const second = branchIndexFromForkIndex(1);

    test.each<[string, (game: GameContextType) => Promise<unknown>, typeof PLAN]>([
      [
        "入れ替えた変化を選んでいたら、同じ手を選んだまま",
        (game) => game.swapBranches({ ...forked, a: first, b: second }),
        [
          { te: 2, forkIndex: 1 },
          { te: 4, forkIndex: 0 },
        ],
      ],
      [
        "本譜と入れ替えたら、本譜になった変化をたどる",
        (game) => game.swapBranches({ ...forked, a: MAIN_LINE, b: first }),
        [{ te: 4, forkIndex: 0 }],
      ],
      [
        "選んでいない変化を削除したら、選択は変わらない",
        (game) => game.deleteBranch({ ...forked, target: second }),
        PLAN,
      ],
      [
        "選んでいた変化を削除したら、その中の選択も残さない",
        (game) => game.deleteBranch({ ...forked, target: first }),
        [],
      ],
      [
        "選んでいた変化の中の変化を削除したら、手前の選択だけが残る",
        (game) =>
          game.deleteBranch({ te: 4, forkPointers: [{ te: 2, forkIndex: 0 }], target: first }),
        [{ te: 2, forkIndex: 0 }],
      ],
    ])("G2×E13: %s", async (_name, edit, expected) => {
      const game = await mountLoaded(NESTED);
      act(() => game.current!.applyCursor({ tesuu: 1, forkPointers: PLAN }));
      expect(game.current!.state.branchPlan).toEqual(PLAN);

      await act(async () => {
        expect(await edit(game.current!)).toEqual(Ok(undefined));
      });

      expect(game.current!.state.cursor?.tesuu).toBe(1);
      expect(game.current!.state.branchPlan).toEqual(expected);
    });

    test("G2×E14: 入れ替えの保存が失敗すると、後の計画も編集の前の値に戻る", async () => {
      const game = await mountLoaded(NESTED, {
        absPath: "/w/a.kif",
        save: async () => Err("書けない"),
      });
      act(() => game.current!.applyCursor({ tesuu: 1, forkPointers: PLAN }));

      await act(async () => {
        await game.current!.swapBranches({ ...forked, a: MAIN_LINE, b: first });
      });

      expect(game.current!.state.branchPlan).toEqual(PLAN);
    });
  });

  test("見ている変化を消すと、カーソルは残った線へ移る", async () => {
    const game = await mountLoaded(FORKED);
    act(() => game.current!.applyCursor({ tesuu: 4, forkPointers: [{ te: 2, forkIndex: 0 }] }));

    await act(async () => {
      expect(await game.current!.deleteBranch(DELETE)).toEqual(Ok(undefined));
    });

    expect(game.current!.state.cursor?.forkPointers).toEqual([]);
    expect(game.current!.state.cursor?.tesuu).toBe(2);
    expect(game.current!.state.branchPlan).toEqual([]);
  });

  test.each([
    ["swapBranches", (game: GameContextType) => game.swapBranches({ ...SWAP, b: 9 as never })],
    [
      "deleteBranch",
      (game: GameContextType) => game.deleteBranch({ ...DELETE, target: 9 as never }),
    ],
  ])("%s の指定が棋譜に無ければ、理由を返して書き込みを閉じる", async (_name, write) => {
    const game = await mountLoaded(FORKED);

    await act(async () => {
      const res = await write(game.current!);
      expect(res.success).toBe(false);
    });

    expect(game.current!.state.blockingWrites).toBe(0);
    expect(game.current!.state.isLoading).toBe(false);
  });
});

describe("コメントの書き込み", () => {
  const ROOT = { tesuu: 0, forkPointers: [] };

  test("局面を動かさなくても本文が変われば書く", async () => {
    const saved: JKFData[] = [];
    const game = await mountLoaded(FORKED, {
      absPath: "/w/a.kif",
      save: async (jkf) => {
        saved.push(jkf);
        return Ok(undefined);
      },
    });

    await act(async () => {
      await game.current!.setCommentsByCursor(ROOT, ["書いた"]);
    });

    expect(saved).toHaveLength(1);
    expect(game.current!.getCommentsByCursor(ROOT)).toEqual(["書いた"]);
  });

  test("本文が同じなら書かない", async () => {
    let saves = 0;
    const game = await mountLoaded(FORKED, {
      absPath: "/w/a.kif",
      save: async () => {
        saves += 1;
        return Ok(undefined);
      },
    });

    await act(async () => {
      expect(await game.current!.setCommentsByCursor(ROOT, ["開始"])).toEqual(Ok(undefined));
    });

    expect(saves).toBe(0);
  });

  test("棋譜に無い手へは書かず、直し方を返す", async () => {
    const game = await mountLoaded(FORKED);

    await act(async () => {
      const res = await game.current!.setCommentsByCursor({ tesuu: 9, forkPointers: [] }, ["x"]);
      expect(res).toEqual(
        Err(
          "この手が棋譜の中に見つかりませんでした。棋譜が変わっている可能性があります。コメントを閉じて、もう一度開いてください。",
        ),
      );
    });
  });

  test("書いた後も、いま辿っている変化を進路に残す", async () => {
    const game = await mountLoaded(FORKED);
    const forkPointers = [{ te: 2, forkIndex: 0 }];
    act(() => game.current!.applyCursor({ tesuu: 3, forkPointers }));

    await act(async () => {
      await game.current!.setCommentsByCursor(ROOT, ["書いた"]);
    });

    expect(game.current!.state.branchPlan).toEqual(forkPointers);
  });

  test.each([
    ["成功しても", Ok(undefined)],
    ["失敗しても", Err("書けない")],
  ])("G2×E12: コメントの保存に%s、後の計画と最後の手数が残る", async (_name, result) => {
    const game = await mountLoaded(FORKED, { absPath: "/w/a.kif", save: async () => result });
    act(() => game.current!.applyCursor({ tesuu: 1, forkPointers: [{ te: 2, forkIndex: 0 }] }));
    expect(game.current!.view.totalMoves).toBe(4);

    await act(async () => {
      await game.current!.setCommentsByCursor({ tesuu: 1, forkPointers: [] }, ["書いた"]);
    });

    expect(game.current!.state.branchPlan).toEqual([{ te: 2, forkIndex: 0 }]);
    expect(game.current!.view.totalMoves).toBe(4);
  });

  test("G2×E11: 手を指すと、後の計画がなくなる", async () => {
    const game = await mountLoaded(FORKED);
    act(() => game.current!.applyCursor({ tesuu: 0, forkPointers: [{ te: 2, forkIndex: 0 }] }));

    await act(async () => {
      await game.current!.selectSquare(2, 7);
    });
    await act(async () => {
      await game.current!.selectSquare(2, 6);
    });

    expect(game.current!.state.cursor?.tesuu).toBe(1);
    expect(game.current!.state.branchPlan).toEqual([{ te: 1, forkIndex: 0 }]);
  });

  test("棋譜が無ければ読みも書きも空で返す", async () => {
    const game = mountGame();

    expect(game.current!.getCommentsByCursor(ROOT)).toEqual([]);
    await act(async () => {
      expect(await game.current!.setCommentsByCursor(ROOT, ["x"])).toEqual(Ok(undefined));
    });
  });
});

describe("画面に出すコメントの行", () => {
  function visibleWith(hideCommentLine?: (line: string) => boolean) {
    const seen: { current: GameContextType | null } = { current: null };
    function Probe() {
      seen.current = useGame();
      return null;
    }
    render(
      <GameProvider hideCommentLine={hideCommentLine}>
        <Probe />
      </GameProvider>,
    );
    return ["*対局 評価値 41", "メモ"].filter((line) => !seen.current!.isHiddenCommentLine(line));
  }

  test("隠す行を渡されたら、当たる行を除く", () => {
    expect(visibleWith((line) => line.startsWith("*対局"))).toEqual(["メモ"]);
  });

  test("渡されなければ全部出す", () => {
    expect(visibleWith()).toEqual(["*対局 評価値 41", "メモ"]);
  });
});

describe("ヘッダの書き換え", () => {
  const withEvent = { event: "竜王戦" };

  test("呼んだ時点の棋譜にヘッダを当てて書き、局面を動かさない", async () => {
    const saved: JKFData[] = [];
    const game = await mountLoaded(FORKED, {
      absPath: "/w/a.kif",
      save: async (jkf) => {
        saved.push(jkf);
        return Ok(undefined);
      },
    });
    const forkPointers = [{ te: 2, forkIndex: 0 }];
    act(() => game.current!.applyCursor({ tesuu: 3, forkPointers }));
    await act(async () => {
      await game.current!.setCommentsByCursor({ tesuu: 0, forkPointers: [] }, ["書いた"]);
    });

    await act(async () => {
      expect(await game.current!.rewriteHeader(withEvent)).toEqual(Ok(undefined));
    });

    expect(saved[saved.length - 1]?.header).toEqual({ 棋戦: "竜王戦" });
    expect(saved[saved.length - 1]?.moves[0].comments).toEqual(["書いた"]);
    expect(game.current!.state.jkf?.header).toEqual({ 棋戦: "竜王戦" });
    expect(game.current!.state.cursor?.tesuu).toBe(3);
    expect(game.current!.state.branchPlan).toEqual(forkPointers);
  });

  test("カーソルより先で選んだ変化の計画は残る", async () => {
    const game = await mountLoaded(FORKED, {
      absPath: "/w/a.kif",
      save: async () => Ok(undefined),
    });
    act(() => game.current!.applyCursor({ tesuu: 1, forkPointers: [{ te: 2, forkIndex: 0 }] }));
    expect(game.current!.state.branchPlan).toEqual([{ te: 2, forkIndex: 0 }]);

    await act(async () => {
      await game.current!.rewriteHeader(withEvent);
    });

    expect(game.current!.state.cursor?.tesuu).toBe(1);
    expect(game.current!.state.branchPlan).toEqual([{ te: 2, forkIndex: 0 }]);
  });

  test("書いている間は isLoading を立てる", async () => {
    let finish: () => void = () => {};
    const game = await mountLoaded(FORKED, {
      absPath: "/w/a.kif",
      save: () =>
        new Promise((resolve) => {
          finish = () => resolve(Ok(undefined));
        }),
    });

    let pending: Promise<unknown> = Promise.resolve();
    act(() => {
      pending = game.current!.rewriteHeader(withEvent);
    });
    expect(game.current!.state.isLoading).toBe(true);

    await act(async () => {
      finish();
      await pending;
    });
    expect(game.current!.state.isLoading).toBe(false);
  });

  test("書けなかったら、書き換える前のヘッダへ戻して理由を返す", async () => {
    const game = await mountLoaded(
      { ...FORKED, header: { 先手: "甲" } },
      { absPath: "/w/a.kif", save: async () => Err("書けない") },
    );

    await act(async () => {
      expect(await game.current!.rewriteHeader(withEvent)).toEqual(Err("書けない"));
    });

    expect(game.current!.state.jkf?.header).toEqual({ 先手: "甲" });
  });
});

describe("描画を待たないで続けて実行した編集", () => {
  const FIRST_MOVE = { tesuu: 1, forkPointers: [] };

  test("保存に失敗した直後に同じ編集をしたら、もう一度保存する", async () => {
    const save = vi.fn(async () => Err("Permission denied"));
    const game = await mountLoaded(FORKED, { absPath: "/w/a.kif", save });

    await act(async () => {
      const { setCommentsByCursor } = game.current!;
      const first = await setCommentsByCursor(FIRST_MOVE, ["書いた"]);
      const second = await setCommentsByCursor(FIRST_MOVE, ["書いた"]);
      expect([first.success, second.success]).toEqual([false, false]);
    });

    expect(save).toHaveBeenCalledTimes(2);
  });

  test("続けた編集の後の方だけが保存に失敗したら、前の編集を残す", async () => {
    const results = [Ok(undefined), Err("Permission denied")];
    const save = async () => results.shift()!;
    const game = await mountLoaded(FORKED, { absPath: "/w/a.kif", save });

    await act(async () => {
      const { setCommentsByCursor } = game.current!;
      const first = await setCommentsByCursor(FIRST_MOVE, ["先"]);
      const second = await setCommentsByCursor(FIRST_MOVE, ["後"]);
      expect([first.success, second.success]).toEqual([true, false]);
    });

    expect(game.current!.state.jkf!.moves[1].comments).toEqual(["先"]);
  });

  test("別の棋譜を読み込んだ直後の編集は、読み込んだ棋譜を変更する", async () => {
    const game = await mountLoaded(FORKED);

    await act(async () => {
      const { loadGame, setCommentsByCursor } = game.current!;
      const loading = loadGame({ ...FORKED, header: { 棋戦: "読み込んだ棋譜" } }, "/w/a.kif");
      const written = await setCommentsByCursor(FIRST_MOVE, ["書いた"]);
      expect([(await loading).success, written.success]).toEqual([true, true]);
    });

    const { jkf } = game.current!.state;
    expect(jkf!.header).toEqual({ 棋戦: "読み込んだ棋譜" });
    expect(jkf!.moves[1].comments).toEqual(["書いた"]);
  });

  test("局面を移動した直後の編集は、移動した局面を変えない", async () => {
    const game = await mountLoaded(FORKED);

    await act(async () => {
      const { goToIndex, setCommentsByCursor } = game.current!;
      goToIndex(2);
      expect((await setCommentsByCursor(FIRST_MOVE, ["書いた"])).success).toBe(true);
    });

    expect(game.current!.state.cursor!.tesuu).toBe(2);
  });

  test("局面を移動した直後の分岐の入れ替えは、移動した局面を変えない", async () => {
    const game = await mountLoaded(FORKED);
    const swap = { te: 2, forkPointers: [], a: MAIN_LINE, b: branchIndexFromForkIndex(0) };

    await act(async () => {
      const { goToIndex, swapBranches } = game.current!;
      goToIndex(1);
      expect((await swapBranches(swap)).success).toBe(true);
    });

    expect(game.current!.state.cursor!.tesuu).toBe(1);
  });

  test("保存先より先に別の棋譜を読み込んだら、前のファイルに書かない", async () => {
    const save = vi.fn(async () => Ok(undefined));
    const game = await mountLoaded(FORKED, { absPath: "/w/a.kif", save });

    await act(async () => {
      const { loadGame, setCommentsByCursor } = game.current!;
      const loading = loadGame({ ...FORKED }, "/w/b.kif");
      expect((await setCommentsByCursor(FIRST_MOVE, ["書いた"])).success).toBe(false);
      expect((await loading).success).toBe(true);
    });

    expect(save).not.toHaveBeenCalled();
  });

  test("変更がない編集は、同じ内容の実行中の保存が失敗したら、失敗を返す", async () => {
    let finish = (_result: Awaited<ReturnType<GamePersistence["save"]>>) => {};
    const save = () =>
      new Promise<Awaited<ReturnType<GamePersistence["save"]>>>((resolve) => {
        finish = resolve;
      });
    const game = await mountLoaded(FORKED, { absPath: "/w/a.kif", save });

    await act(async () => {
      const { setCommentsByCursor } = game.current!;
      const first = setCommentsByCursor(FIRST_MOVE, ["書いた"]);
      const second = setCommentsByCursor(FIRST_MOVE, ["書いた"]);
      finish(Err("Permission denied"));
      expect([(await first).success, (await second).success]).toEqual([false, false]);
    });
  });
});
