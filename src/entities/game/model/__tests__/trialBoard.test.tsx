// @vitest-environment happy-dom
import { Color } from "@/shared/lib/shogi/values";
import { afterEach, describe, expect, test, vi } from "vitest";
import { act, cleanup, render } from "@testing-library/react";

import { GameProvider } from "@/entities/game/model/provider";
import { useGame, useGamePosition } from "@/entities/game/model/useGame";
import type { GameContextType, GamePersistence, GamePosition } from "@/entities/game/model/types";
import type { JKFData } from "@/entities/kifu/model/jkf";
import { Err, Ok } from "@/shared/lib/result";
import { trialRowTexts } from "@/entities/game/lib/trial";

/**
 * 検討盤（`docs/spec/features/trial-board.md`）。テストの名前の `T1×E3` は
 * `docs/state-transitions/game.md` の検討盤の軸の升。
 */

/** 平手から ☗７六歩 ☖３四歩 の2手 */
const TWO_MOVES: JKFData = {
  header: {},
  moves: [
    {},
    { move: { from: { x: 7, y: 7 }, to: { x: 7, y: 6 }, piece: "FU", color: Color.Black } },
    { move: { from: { x: 3, y: 3 }, to: { x: 3, y: 4 }, piece: "FU", color: Color.White } },
  ],
};

const HIRATE_SFEN = "lnsgkgsnl/1r5b1/ppppppppp/9/9/9/PPPPPPPPP/1B5R1/LNSGKGSNL b - 1";

/** 先手の玉に後手の飛車が王手をかけていて、先手の手番 */
const CHECKED: JKFData = {
  header: {},
  initial: {
    preset: "OTHER",
    data: {
      color: Color.Black,
      board: boardOf([
        { x: 5, y: 1, color: Color.White, kind: "OU" },
        { x: 5, y: 5, color: Color.White, kind: "HI" },
        { x: 5, y: 9, color: Color.Black, kind: "OU" },
      ]),
      hands: [{}, {}],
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

/** 最後に描いたときの `useGamePosition` */
const position: { current: GamePosition | null } = { current: null };

function mount(write: GamePersistence["save"] = async () => Ok(undefined)) {
  const save = vi.fn(write);
  const persistence: GamePersistence = { absPath: "/w/a.kif", save };
  const seen: { current: GameContextType | null } = { current: null };
  function Probe() {
    seen.current = useGame();
    position.current = useGamePosition();
    return null;
  }
  render(
    <GameProvider persistence={persistence}>
      <Probe />
    </GameProvider>,
  );
  return { game: seen, save };
}

async function mountLoaded(jkf: JKFData, write?: GamePersistence["save"]) {
  const mounted = mount(write);
  await act(async () => {
    expect((await mounted.game.current!.loadGame(jkf, "/w/a.kif")).success).toBe(true);
  });
  return mounted;
}

/** 盤の升を押す（掴む・指す） */
async function press(game: { current: GameContextType | null }, x: number, y: number) {
  await act(async () => {
    await game.current!.selectSquare(x, y);
  });
}

function now(game: { current: GameContextType | null }) {
  return game.current!;
}

afterEach(cleanup);

describe("検討盤に入る（T0×enterTrial、AC-T1）", () => {
  test("一覧は元の局面の行だけで、盤も棋譜の位置もそのまま", async () => {
    const { game } = await mountLoaded(TWO_MOVES);
    act(() => now(game).goToEnd());
    const before = now(game).view;

    act(() => now(game).enterTrial());

    const { view } = now(game);
    expect(view.trial).toEqual({
      origin: before.currentSfen,
      rows: [{ kind: "start", sfen: before.currentSfen }],
      selected: 0,
      rearranging: false,
    });
    expect(view.currentSfen).toBe(before.currentSfen);
    expect(view.pieces).toEqual(before.pieces);
    expect(view.currentTurn).toBe(before.currentTurn);
    expect(view.currentTesuu).toBe(2);
  });

  test("T1×enterTrial: 検討盤にいる間にもう一度入っても、行は変わらない", async () => {
    const { game } = await mountLoaded(TWO_MOVES);
    act(() => now(game).enterTrial());
    act(() => now(game).passTurn());
    const trial = now(game).view.trial;

    act(() => now(game).enterTrial());

    expect(now(game).view.trial).toBe(trial);
  });

  test("T0×passTurn: 棋譜盤では手番を渡せない", async () => {
    const { game } = await mountLoaded(TWO_MOVES);
    const before = now(game).view;

    act(() => now(game).passTurn());

    expect(now(game).view.trial).toBeNull();
    expect(now(game).view.currentTurn).toBe(before.currentTurn);
  });
});

describe("手番を渡す（T1×passTurn、AC-T1）", () => {
  test("駒の配置と持ち駒はそのままで手番だけが入れ替わり、棋譜の位置は動かない", async () => {
    const { game } = await mountLoaded(TWO_MOVES);
    act(() => now(game).goToEnd());
    const before = now(game).view;

    act(() => now(game).enterTrial());
    act(() => now(game).passTurn());

    const { view } = now(game);
    expect(view.pieces).toEqual(before.pieces);
    expect(view.currentTurn).toBe(Color.Black === before.currentTurn ? Color.White : Color.Black);
    // 棋譜の位置の欄は棋譜のまま
    expect(view.currentTesuu).toBe(2);
    expect(view.lastMove).toBeNull();
    // 一覧に行を足さず、渡した後の局面を0行目にしてやり直す（判断 S14）
    expect(view.trial?.rows.map((row) => row.kind)).toEqual(["start"]);
    expect(view.trial?.selected).toBe(0);
    expect(trialRowTexts(view.trial!)).toEqual(["変えた局面"]);
    expect(view.trial?.origin).toBe(before.currentSfen);
  });

  test("指した手の後で渡すと、それまでの行は消え、渡した後の局面が0行目になる", async () => {
    const { game } = await mountLoaded(TWO_MOVES);
    act(() => now(game).enterTrial());
    await press(game, 7, 7);
    await press(game, 7, 6); // ☗７六歩
    const played = now(game).view.currentSfen!;

    act(() => now(game).passTurn());

    const { trial, currentSfen, currentTurn } = now(game).view;
    expect(trial!.rows).toHaveLength(1);
    expect(trial!.rows[0].sfen).toBe(currentSfen);
    expect(currentSfen!.split(" ")[0]).toBe(played.split(" ")[0]);
    expect(currentTurn).toBe(Color.Black);
    expect(trialRowTexts(trial!)).toEqual(["変えた局面"]);
    expect(trial!.origin).toBe(HIRATE_SFEN);
  });

  test("渡した局面の手数の欄は渡す前のまま。2回渡すと元の局面と同じ SFEN に戻る（候補手のキャッシュに当たる）", async () => {
    const { game } = await mountLoaded(TWO_MOVES);
    act(() => now(game).goToEnd());
    const kifuSfen = now(game).view.currentSfen!;

    act(() => now(game).enterTrial());
    act(() => now(game).passTurn());
    expect(now(game).view.currentSfen!.endsWith(" 2")).toBe(true);
    act(() => now(game).passTurn());

    expect(now(game).view.currentSfen).toBe(kifuSfen);
  });

  test("手番の側の玉に王手がかかっていると何もしない（AC-T5）", async () => {
    const { game } = await mountLoaded(CHECKED);

    act(() => now(game).enterTrial());
    act(() => now(game).passTurn());

    expect(now(game).view.trial?.rows.map((row) => row.kind)).toEqual(["start"]);
    expect(trialRowTexts(now(game).view.trial!)).toEqual(["元の局面"]);
  });

  test("棋譜が無ければ何もしない", () => {
    const { game } = mount();
    act(() => now(game).enterTrial());
    act(() => now(game).passTurn());
    expect(now(game).view.trial).toBeNull();
  });

  test("T1×passTurn: 2回続けて渡すと局面は渡す前と同じで、0行目は「元の局面」に戻る", async () => {
    const { game } = await mountLoaded(TWO_MOVES);

    act(() => now(game).enterTrial());
    act(() => now(game).passTurn());
    act(() => now(game).passTurn());

    const { trial, currentTurn } = now(game).view;
    expect(trial!.rows).toHaveLength(1);
    expect(trialRowTexts(trial!)).toEqual(["元の局面"]);
    expect(currentTurn).toBe(Color.Black);
  });
});

describe("検討盤で指す（T1×E11、AC-T2・AC-T13）", () => {
  test("指した手は検討盤の行になり、棋譜には積まず保存もしない", async () => {
    const { game, save } = await mountLoaded(TWO_MOVES);
    const jkf = now(game).state.jkf;
    act(() => now(game).enterTrial());
    act(() => now(game).passTurn()); // 平手の後手番

    await press(game, 8, 3);
    await press(game, 8, 4);

    const { view, state } = now(game);
    expect(view.trial!.rows.map((row) => row.kind)).toEqual(["start", "move"]);
    expect(view.lastMove).toMatchObject({ from: { x: 8, y: 3 }, to: { x: 8, y: 4 } });
    expect(view.currentTurn).toBe(Color.Black);
    expect(state.jkf).toBe(jkf);
    expect(state.cursor?.tesuu).toBe(0);
    expect(save).not.toHaveBeenCalled();
    expect(trialRowTexts(view.trial!)).toEqual(["変えた局面", "☖８四歩"]);
  });

  test("途中の行で指すと、その行より後は消えて新しい行に置き換わる", async () => {
    const { game } = await mountLoaded(TWO_MOVES);
    act(() => now(game).enterTrial());
    await press(game, 7, 7);
    await press(game, 7, 6); // ☗７六歩
    await press(game, 3, 3);
    await press(game, 3, 4); // ☖３四歩

    act(() => now(game).selectTrialRow(1));
    await press(game, 8, 3);
    await press(game, 8, 4); // ☖８四歩

    const { trial } = now(game).view;
    expect(trial!.rows.map((row) => row.kind)).toEqual(["start", "move", "move"]);
    expect(trialRowTexts(trial!)).toEqual(["元の局面", "☗７六歩", "☖８四歩"]);
    expect(trial!.selected).toBe(2);
  });

  test("続けて指した手は手順として書かれ「同」が付く", async () => {
    const { game } = await mountLoaded(TWO_MOVES);
    act(() => now(game).goToEnd()); // ☗７六歩 ☖３四歩 の後、先手番
    act(() => now(game).enterTrial());
    act(() => now(game).passTurn()); // 後手番
    await press(game, 2, 2);
    await press(game, 8, 8);
    await act(() => now(game).answerPromotion(false)); // ☖８八角不成
    await press(game, 7, 9); // ☗同銀
    await press(game, 8, 8);

    expect(trialRowTexts(now(game).view.trial!).slice(1)).toEqual(["☖８八角不成", "☗同　銀"]);
  });
});

describe("検討盤の中の手の移動（T1×E3〜E6、AC-T3）", () => {
  test("◀ ▶ ◀◀ ▶▶ は一覧の中を動き、棋譜の位置は動かない", async () => {
    const { game } = await mountLoaded(TWO_MOVES);
    act(() => now(game).enterTrial());
    await press(game, 7, 7);
    await press(game, 7, 6);
    await press(game, 3, 3);
    await press(game, 3, 4);

    act(() => now(game).previousMove());
    expect(now(game).view.trial!.selected).toBe(1);
    act(() => now(game).goToStart());
    expect(now(game).view.trial!.selected).toBe(0);
    expect(now(game).view.currentSfen).toBe(HIRATE_SFEN);
    expect(now(game).view.canGoBackward).toBe(false);
    act(() => now(game).previousMove());
    expect(now(game).view.trial!.selected).toBe(0);
    act(() => now(game).nextMove());
    expect(now(game).view.trial!.selected).toBe(1);
    act(() => now(game).goToEnd());
    expect(now(game).view.trial!.selected).toBe(2);
    expect(now(game).view.canGoForward).toBe(false);
    act(() => now(game).nextMove());
    expect(now(game).view.trial!.selected).toBe(2);

    expect(now(game).state.cursor?.tesuu).toBe(0);
  });

  test("行が変わると掴んでいた駒は離れる", async () => {
    const { game } = await mountLoaded(TWO_MOVES);
    act(() => now(game).enterTrial());
    await press(game, 7, 7);
    await press(game, 7, 6);
    act(() => now(game).goToStart());
    await press(game, 7, 7);
    expect(now(game).state.selectedPosition).not.toBeNull();

    act(() => now(game).nextMove());

    expect(now(game).state.selectedPosition).toBeNull();
  });
});

describe("検討盤が終わるとき（AC-T4・AC-T6）", () => {
  async function inTrial() {
    const mounted = await mountLoaded(TWO_MOVES);
    act(() => now(mounted.game).goToIndex(1));
    act(() => now(mounted.game).enterTrial());
    await press(mounted.game, 8, 3);
    await press(mounted.game, 8, 4); // ☖８四歩。一覧は2行
    return mounted;
  }

  test("T1×exitTrial: 棋譜盤に戻り、盤は入る前の棋譜の局面", async () => {
    const { game } = await inTrial();
    const kifuSfen = now(game).view.trial!.origin;

    act(() => now(game).exitTrial());

    expect(now(game).view.trial).toBeNull();
    expect(now(game).view.currentSfen).toBe(kifuSfen);
    expect(now(game).view.currentTesuu).toBe(1);
  });

  test("T1×E8: 棋譜の位置を動かす操作は検討盤を終えてから効く", async () => {
    const { game } = await inTrial();

    act(() => now(game).applyCursor({ tesuu: 2, forkPointers: [] }));

    expect(now(game).view.trial).toBeNull();
    expect(now(game).view.currentTesuu).toBe(2);
  });

  test("T1×E1: 棋譜が盤に載ると確認なしに終わる（同じ棋譜を開き直すときも）", async () => {
    const { game } = await inTrial();

    await act(async () => {
      await now(game).loadGame(TWO_MOVES, "/w/a.kif");
    });

    expect(now(game).view.trial).toBeNull();
  });

  test("T1×E2: 棋譜を閉じると終わる", async () => {
    const { game } = await inTrial();
    act(() => now(game).resetGame());
    expect(now(game).view.trial).toBeNull();
  });

  test("T1×E16: 棋譜を載せられなかったときは続く", async () => {
    const { game } = await inTrial();
    const broken = { header: {}, initial: { preset: "OTHER" }, moves: [{}] } as unknown as JKFData;

    await act(async () => {
      await now(game).loadGame(broken, "/w/broken.kif");
    });

    expect(now(game).view.trial?.rows).toHaveLength(2);
  });

  test("T1×E18: 改名・移動では続く", async () => {
    const { game } = await inTrial();
    act(() => now(game).renameLoadedPath("/w/b.kif"));
    expect(now(game).view.trial?.rows).toHaveLength(2);
  });

  test("T1×E14: 保存を待つ間に入った検討盤は、保存が落ちて棋譜が巻き戻ると終わる", async () => {
    let finishSave: (result: Awaited<ReturnType<GamePersistence["save"]>>) => void = () => {};
    const { game } = await mountLoaded(
      TWO_MOVES,
      () =>
        new Promise((resolve) => {
          finishSave = resolve;
        }),
    );
    await press(game, 2, 7);
    let playing: Promise<unknown> = Promise.resolve();
    await act(async () => {
      playing = now(game).selectSquare(2, 6);
    });
    expect(now(game).state.cursor?.tesuu).toBe(1);
    act(() => now(game).enterTrial());
    act(() => now(game).passTurn());
    expect(now(game).view.trial).not.toBeNull();

    await act(async () => {
      finishSave(Err("disk full"));
      await playing;
    });

    expect(now(game).view.trial).toBeNull();
    expect(now(game).state.cursor?.tesuu).toBe(0);
  });

  test("T1×E12: コメントの保存では続く", async () => {
    const { game } = await inTrial();
    await act(async () => {
      await now(game).setCommentsByCursor({ tesuu: 1, forkPointers: [] }, ["書いた"]);
    });
    expect(now(game).view.trial?.rows).toHaveLength(2);
  });
});

/** 平手から ☗７七の歩を７五へ置き直した局面（手番・持ち駒はそのまま） */
const HIRATE_75FU = "lnsgkgsnl/1r5b1/ppppppppp/9/2P6/9/PP1PPPPPP/1B5R1/LNSGKGSNL b - 1";

describe("局面を編集する（T1×toggleRearrange・rearrangeTo、AC-T7・AC-T8）", () => {
  test("T0×toggleRearrange: 棋譜盤では何もしない", async () => {
    const { game } = await mountLoaded(TWO_MOVES);
    act(() => now(game).toggleRearrange());
    expect(now(game).view.trial).toBeNull();
  });

  test("押すたびに入り切りし、掴んでいた駒は離れる", async () => {
    const { game } = await mountLoaded(TWO_MOVES);
    act(() => now(game).enterTrial());

    act(() => now(game).toggleRearrange());
    expect(now(game).view.trial?.rearranging).toBe(true);
    act(() => now(game).rearrangeTo(HIRATE_SFEN, { type: "square", x: 7, y: 7 }));
    expect(now(game).state.selectedPosition).toEqual({ type: "square", x: 7, y: 7 });

    act(() => now(game).toggleRearrange());
    expect(now(game).view.trial?.rearranging).toBe(false);
    expect(now(game).state.selectedPosition).toBeNull();
  });

  test("置き直した局面から一覧をやり直し、0行目は「変えた局面」。手数の欄は選んでいた行のまま", async () => {
    const { game } = await mountLoaded(TWO_MOVES);
    act(() => now(game).enterTrial());
    await press(game, 7, 7);
    await press(game, 7, 6); // ☗７六歩。一覧は2行で、1行目の手数の欄は 2
    act(() => now(game).toggleRearrange());

    act(() => now(game).rearrangeTo(HIRATE_75FU.replace(" 1", " 9"), null));

    const { trial, currentSfen } = now(game).view;
    expect(trial!.rows).toHaveLength(1);
    expect(currentSfen).toBe(HIRATE_75FU.replace(" 1", " 2"));
    expect(trialRowTexts(trial!)).toEqual(["変えた局面"]);
    expect(trial!.origin).toBe(HIRATE_SFEN);
    expect(trial!.rearranging).toBe(true);
  });

  test("局面が変わらない押下（掴むだけ）では一覧をやり直さない", async () => {
    const { game } = await mountLoaded(TWO_MOVES);
    act(() => now(game).enterTrial());
    await press(game, 7, 7);
    await press(game, 7, 6);
    act(() => now(game).toggleRearrange());

    const before = now(game).view.trial;
    act(() => now(game).rearrangeTo(now(game).view.currentSfen!, { type: "square", x: 8, y: 7 }));

    expect(now(game).view.trial).toBe(before);
    expect(now(game).state.selectedPosition).toEqual({ type: "square", x: 8, y: 7 });
  });

  test("置き直していないときの rearrangeTo は何もしない", async () => {
    const { game } = await mountLoaded(TWO_MOVES);
    act(() => now(game).enterTrial());
    const before = now(game).view.trial;

    act(() => now(game).rearrangeTo(HIRATE_75FU, null));

    expect(now(game).view.trial).toBe(before);
  });

  test("置き直している間は盤を押しても指さず、合法手の升も出さない（AC-T7）", async () => {
    const { game } = await mountLoaded(TWO_MOVES);
    act(() => now(game).enterTrial());
    act(() => now(game).toggleRearrange());
    act(() => now(game).rearrangeTo(HIRATE_SFEN, { type: "square", x: 7, y: 7 }));

    expect(now(game).view.legalMoves).toEqual([]);
    await press(game, 7, 6);
    await press(game, 5, 5); // 空の升。指し手の扱いなら選択が外れる

    expect(now(game).view.trial!.rows).toHaveLength(1);
    expect(now(game).view.currentSfen).toBe(HIRATE_SFEN);
    expect(now(game).state.selectedPosition).toEqual({ type: "square", x: 7, y: 7 });
  });

  test("置き直しを終えると、また指せる。指した手は1行目から足される", async () => {
    const { game } = await mountLoaded(TWO_MOVES);
    act(() => now(game).enterTrial());
    act(() => now(game).toggleRearrange());
    act(() => now(game).rearrangeTo(HIRATE_75FU, null));
    act(() => now(game).toggleRearrange());

    await press(game, 7, 5);
    await press(game, 7, 4); // ☗７四歩

    expect(trialRowTexts(now(game).view.trial!)).toEqual(["変えた局面", "☗７四歩"]);
  });

  test("置き直している間も手番を渡せる。置き直しは続く", async () => {
    const { game } = await mountLoaded(TWO_MOVES);
    act(() => now(game).enterTrial());
    act(() => now(game).toggleRearrange());
    act(() => now(game).passTurn());

    expect(now(game).view.trial?.rearranging).toBe(true);
    expect(now(game).view.currentTurn).toBe(Color.White);
  });

  test("T1×exitTrial: 検討盤を終えると、置き直しも終わる", async () => {
    const { game } = await mountLoaded(TWO_MOVES);
    act(() => now(game).enterTrial());
    act(() => now(game).toggleRearrange());
    act(() => now(game).exitTrial());
    act(() => now(game).enterTrial());

    expect(now(game).view.trial?.rearranging).toBe(false);
  });
});

describe("盤の局面が検討盤で変えた局面か（GamePosition.changedInTrial、AC-T15）", () => {
  test("棋譜盤と、元の局面のままの検討盤では偽。置き直すと真で、そこから指しても真のまま", async () => {
    const { game } = await mountLoaded(TWO_MOVES);
    expect(position.current?.changedInTrial).toBe(false);

    act(() => now(game).enterTrial());
    await press(game, 7, 7);
    await press(game, 7, 6); // 元の局面から指した手
    expect(position.current?.changedInTrial).toBe(false);

    act(() => now(game).toggleRearrange());
    act(() => now(game).rearrangeTo(HIRATE_75FU, null));
    expect(position.current?.changedInTrial).toBe(true);

    act(() => now(game).toggleRearrange());
    await press(game, 7, 5);
    await press(game, 7, 4);
    expect(position.current?.changedInTrial).toBe(true);

    act(() => now(game).exitTrial());
    expect(position.current?.changedInTrial).toBe(false);
  });
});
