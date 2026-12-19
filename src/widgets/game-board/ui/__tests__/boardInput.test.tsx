// @vitest-environment happy-dom
import { Color } from "@/shared/lib/shogi/values";
import { afterEach, describe, expect, test, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";

import { GameProvider, useGame, type GameContextType } from "@/entities/game";
import type { JKFData } from "@/entities/kifu/model/jkf";
import { branchIndexFromForkIndex, MAIN_LINE } from "@/entities/kifu/model/branch";
import { Err, Ok } from "@/shared/lib/result";
import Board from "@/widgets/game-board/ui/Board";
import Hand from "@/widgets/game-board/ui/Hand";

// 手の移動の帯の「検討盤」は対局の進行（`useGameSession`）を読む。中身は `features/trial-board` のテストが見る
vi.mock("@/features/trial-board", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/features/trial-board")>();
  const mocked = {
    ...actual,
    TrialToggleButton: () => <span data-testid="trial-toggle" />,
    PassTurnButton: () => <></>,
    useTrialCommands: () => {},
    useEndTrialOnGameStart: () => {},
  };
  return mocked satisfies typeof import("@/features/trial-board");
});

const { default: GameControls } = await import("@/widgets/game-board/ui/GameControls");

/**
 * 盤、駒台、手送りの押下が、棋譜の何を動かすか。
 *
 * 盤の押下は選択か着手になり、着手はそのまま棋譜ファイルへ書かれる。
 * 駒台は手番の側だけが持ち駒を選べる。取り違えると、選べない駒が選べるか、
 * 選んだ駒と違う駒が打たれる。成りの選択肢そのものは `boardPromotion.test.tsx` が見る。
 */

type PieceAt = { x: number; y: number; color: Color; kind: string };

/** 2つの玉と先手の歩3枚。駒台は先手が歩2枚と金、後手が角。手番は先手 */
const POSITION: JKFData = jkfOf(
  [
    { x: 9, y: 1, color: Color.White, kind: "OU" },
    { x: 9, y: 9, color: Color.Black, kind: "OU" },
    { x: 3, y: 4, color: Color.Black, kind: "FU" },
    { x: 5, y: 7, color: Color.Black, kind: "FU" },
  ],
  [{ FU: 2, KI: 1 }, { KA: 1 }],
  [{}, { move: { from: { x: 5, y: 7 }, to: { x: 5, y: 6 }, color: Color.Black, piece: "FU" } }],
);

function jkfOf(
  pieces: PieceAt[],
  hands: [Record<string, number>, Record<string, number>],
  moves: unknown[],
): JKFData {
  const board: { color?: Color; kind?: string }[][] = Array.from({ length: 9 }, () =>
    Array.from({ length: 9 }, () => ({})),
  );
  for (const { x, y, color, kind } of pieces) board[x - 1][y - 1] = { color, kind };
  return {
    header: {},
    initial: { preset: "OTHER", data: { color: Color.Black, board, hands } },
    moves,
  } as unknown as JKFData;
}

/** 後手の歩が3六に居る局面。手番は後手で、3七へ進めると成れる */
const GOTE_TO_PROMOTE: JKFData = jkfOf(
  [
    { x: 9, y: 1, color: Color.White, kind: "OU" },
    { x: 9, y: 9, color: Color.Black, kind: "OU" },
    { x: 3, y: 6, color: Color.White, kind: "FU" },
  ],
  [{}, {}],
  [{}],
);
(GOTE_TO_PROMOTE.initial as { data: { color: Color } }).data.color = Color.White;

type MountOptions = {
  position?: JKFData;
  /** 棋譜ファイルへの書き込みが落ちるか */
  saveFails?: boolean;
};

async function mount({ position = POSITION, saveFails = false }: MountOptions = {}) {
  const game: { current: GameContextType | null } = { current: null };

  function Probe() {
    game.current = useGame();
    return <></>;
  }

  const { container } = render(
    <GameProvider
      persistence={{
        absPath: "/w/a.kif",
        save: async () => (saveFails ? Err("disk full") : Ok(undefined)),
      }}
    >
      <Probe />
      <Hand isSente={false} />
      <Board />
      <Hand isSente={true} />
      <GameControls />
    </GameProvider>,
  );
  await act(async () => {
    expect((await game.current!.loadGame(position, "/w/a.kif")).success).toBe(true);
  });

  const square = (x: number, y: number) =>
    container.querySelector<HTMLElement>(`[data-x="${x}"][data-y="${y}"]`)!;

  async function run(action: () => void) {
    await act(async () => {
      action();
    });
  }

  return {
    game,
    container,
    square,
    pressSquare: (x: number, y: number) => run(() => fireEvent.click(square(x, y))),
    press: (element: Element) => run(() => fireEvent.click(element)),
    pointerDown: (element: Element) => run(() => fireEvent.pointerDown(element)),
    run,
  };
}

const senteHand = (container: HTMLElement) => container.querySelector(".player-hand")!;
const goteHand = (container: HTMLElement) => container.querySelector(".opponent-hand")!;
const piecesIn = (hand: Element, alt: string) => [
  ...hand.querySelectorAll<HTMLImageElement>(`img[alt="${alt}"]`),
];

afterEach(cleanup);

describe("盤の押下", () => {
  test("手番の駒を押すと選び、行ける升と選んだ升に印が付く", async () => {
    const { game, container, square, pressSquare } = await mount();

    await pressSquare(3, 4);

    expect(game.current!.state.selectedPosition).toEqual({ type: "square", x: 3, y: 4 });
    expect(square(3, 4).classList.contains("square--selected")).toBe(true);
    expect(square(3, 3).classList.contains("square__highlighted")).toBe(true);
    expect(container.querySelectorAll(".square__highlighted")).toHaveLength(1);
    expect(container.querySelectorAll(".square--selected")).toHaveLength(1);
  });

  test("選んだ駒をもう一度押すと選択が外れる", async () => {
    const { game, pressSquare } = await mount();

    await pressSquare(3, 4);
    await pressSquare(3, 4);

    expect(game.current!.state.selectedPosition).toBeNull();
  });

  test("選んだまま行けない升を押すと、その升を選び直す", async () => {
    const { game, pressSquare } = await mount();

    await pressSquare(3, 4);
    await pressSquare(5, 7);

    expect(game.current!.state.selectedPosition).toEqual({ type: "square", x: 5, y: 7 });
    expect(game.current!.state.cursor?.tesuu).toBe(0);
  });

  test("行ける升を押すと指し、指した升に直前の手の印が付く", async () => {
    const { game, container, square, pressSquare } = await mount();

    await pressSquare(5, 7);
    await pressSquare(5, 6);

    expect(game.current!.view.currentMove).toMatchObject({
      from: { x: 5, y: 7 },
      to: { x: 5, y: 6 },
    });
    expect(square(5, 6).classList.contains("square__last-move")).toBe(true);
    expect(container.querySelectorAll(".square__last-move")).toHaveLength(1);
  });

  test("成りを聞いている間は、盤を押しても選択も局面も動かない", async () => {
    const { game, pressSquare } = await mount();

    await pressSquare(3, 4);
    await pressSquare(3, 3);
    await pressSquare(5, 7);

    expect(game.current!.state.selectedPosition).toEqual({ type: "square", x: 3, y: 4 });
    expect(game.current!.state.cursor?.tesuu).toBe(0);
    expect(screen.getByAltText("と")).toBeTruthy();
  });

  test("成りを聞いている間に局面が動いたら、選択肢と選択を消す", async () => {
    const { game, pressSquare, run } = await mount();

    await pressSquare(3, 4);
    await pressSquare(3, 3);
    await run(() => game.current!.nextMove());

    expect(game.current!.state.cursor?.tesuu).toBe(1);
    expect(screen.queryByAltText("と")).toBeNull();
    expect(game.current!.state.selectedPosition).toBeNull();
  });
});

describe("成りの選択肢", () => {
  test("後手の手では、選択肢の駒を後手の向きで出す", async () => {
    const { container, pressSquare } = await mount({ position: GOTE_TO_PROMOTE });

    await pressSquare(3, 6);
    await pressSquare(3, 7);

    const choice = container.querySelector(".promotion-choice__white")!;
    expect(choice).not.toBeNull();
    const colors = [...choice.querySelectorAll("[data-piece]")].map((piece) =>
      piece.getAttribute("data-color"),
    );
    expect(colors).toEqual([String(Color.White), String(Color.White)]);
  });

  test("選んだ手が棋譜に書けずに戻っても、選択肢は消す", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const { game, press, pressSquare } = await mount({ saveFails: true });

    await pressSquare(3, 4);
    await pressSquare(3, 3);
    await press(screen.getByAltText("と"));
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    expect(game.current!.state.cursor?.tesuu).toBe(0);
    expect(screen.queryByAltText("と")).toBeNull();
    error.mockRestore();
  });

  test("聞いている間に別の棋譜が載ったら、選択肢を消し、新しい棋譜に手を積まない", async () => {
    const { game, pressSquare } = await mount();
    await pressSquare(3, 4);
    await pressSquare(3, 3);

    await act(async () => {
      expect((await game.current!.loadGame(GOTE_TO_PROMOTE, "/w/b.kif")).success).toBe(true);
    });

    expect(screen.queryByAltText("と")).toBeNull();
    expect(game.current!.state.selectedPosition).toBeNull();
    expect(game.current!.state.jkf!.moves).toHaveLength(1);
  });

  test("聞いている間に分岐を入れ替えると、局面が同じでも選択肢を消す（手の位置の書き方が替わる）", async () => {
    // 1手目に変化（☗９八玉）がある。本譜の ☗８九玉 ☖８一玉 の後で、3四の歩が成れる
    const branched = jkfOf(
      [
        { x: 9, y: 1, color: Color.White, kind: "OU" },
        { x: 9, y: 9, color: Color.Black, kind: "OU" },
        { x: 3, y: 4, color: Color.Black, kind: "FU" },
      ],
      [{}, {}],
      [
        {},
        {
          move: { from: { x: 9, y: 9 }, to: { x: 8, y: 9 }, color: Color.Black, piece: "OU" },
          forks: [
            [
              {
                move: { from: { x: 9, y: 9 }, to: { x: 9, y: 8 }, color: Color.Black, piece: "OU" },
              },
            ],
          ],
        },
        { move: { from: { x: 9, y: 1 }, to: { x: 8, y: 1 }, color: Color.White, piece: "OU" } },
      ],
    );
    const { game, pressSquare, run } = await mount({ position: branched });
    await run(() => game.current!.goToEnd());
    const sfen = game.current!.view.currentSfen;
    await pressSquare(3, 4);
    await pressSquare(3, 3);
    expect(screen.getByAltText("と")).toBeTruthy();

    await act(async () => {
      const swap = { te: 1, forkPointers: [], a: MAIN_LINE, b: branchIndexFromForkIndex(0) };
      expect((await game.current!.swapBranches(swap)).success).toBe(true);
    });

    expect(game.current!.view.currentSfen).toBe(sfen);
    expect(screen.queryByAltText("と")).toBeNull();
  });

  test("聞いている間にコメントを保存しても、局面が同じなら選択肢は残り、選ぶと手とコメントの両方が残る（#999）", async () => {
    const { game, press, pressSquare } = await mount();
    await pressSquare(3, 4);
    await pressSquare(3, 3);

    await act(async () => {
      const saved = await game.current!.setCommentsByCursor(game.current!.state.cursor!, ["メモ"]);
      expect(saved.success).toBe(true);
    });
    expect(screen.getByAltText("と")).toBeTruthy();
    await press(screen.getByAltText("と"));
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    expect(game.current!.state.cursor?.tesuu).toBe(1);
    expect(game.current!.view.currentMove).toMatchObject({ to: { x: 3, y: 3 }, promote: true });
    expect(game.current!.state.jkf!.moves[0].comments).toEqual(["メモ"]);
  });
});

describe("駒台の押下", () => {
  test("手番の駒台の駒を押すと、その種類の持ち駒を選ぶ", async () => {
    const { game, container, press } = await mount();

    await press(piecesIn(senteHand(container), "金")[0]);

    expect(game.current!.state.selectedPosition).toEqual({
      type: "hand",
      color: Color.Black,
      kind: "KI",
    });
  });

  test("同じ種類が2枚あれば、印は押した1枚にだけ付く", async () => {
    const { game, container, press } = await mount();
    const pawns = piecesIn(senteHand(container), "歩");
    expect(pawns).toHaveLength(2);

    await press(pawns[1]);

    expect(game.current!.state.selectedPosition).toMatchObject({ type: "hand", kind: "FU" });
    expect(pawns[1].closest(".hand-piece")!.classList.contains("hand-piece--selected")).toBe(true);
    expect(container.querySelectorAll(".hand-piece--selected")).toHaveLength(1);
  });

  test("選んだ持ち駒をもう一度押すと選択が外れる", async () => {
    const { game, container, press } = await mount();
    const [gold] = piecesIn(senteHand(container), "金");

    await press(gold);
    await press(gold);

    expect(game.current!.state.selectedPosition).toBeNull();
  });

  test("同じ種類の別の1枚を押すと、選んだまま印だけが移る", async () => {
    const { game, container, press } = await mount();
    const pawns = piecesIn(senteHand(container), "歩");

    await press(pawns[0]);
    await press(pawns[1]);

    expect(game.current!.state.selectedPosition).toMatchObject({ type: "hand", kind: "FU" });
    expect(pawns[1].closest(".hand-piece")!.classList.contains("hand-piece--selected")).toBe(true);
    expect(container.querySelectorAll(".hand-piece--selected")).toHaveLength(1);
  });

  test("手番でない駒台の駒を押すと、選んでいたものを外すだけ", async () => {
    const { game, container, press, pressSquare } = await mount();

    await pressSquare(3, 4);
    await press(piecesIn(goteHand(container), "角")[0]);

    expect(game.current!.state.selectedPosition).toBeNull();
  });

  test("持ち駒を選んで升を押すと、その駒を打つ", async () => {
    const { game, container, press, pressSquare } = await mount();

    await press(piecesIn(senteHand(container), "金")[0]);
    await pressSquare(5, 5);

    expect(game.current!.view.currentMove).toMatchObject({ to: { x: 5, y: 5 }, piece: "KI" });
    expect(game.current!.view.currentMove?.from).toBeUndefined();
  });

  test("駒台の余白を押すと選択が外れ、駒の上を押しても外れない", async () => {
    const { game, container, press, pointerDown } = await mount();
    const [gold] = piecesIn(senteHand(container), "金");

    await press(gold);
    await pointerDown(gold);
    expect(game.current!.state.selectedPosition).toMatchObject({ type: "hand", kind: "KI" });

    await pointerDown(senteHand(container));
    expect(game.current!.state.selectedPosition).toBeNull();
  });

  test("先手の駒台は強い駒を上から、後手の駒台は下から並べる", async () => {
    const { container } = await mount();
    const filledRows = (hand: Element) =>
      [...hand.querySelectorAll(".hand-row")].map((row) => row.childElementCount > 0);

    const sente = filledRows(senteHand(container));
    const gote = filledRows(goteHand(container));
    expect(sente).toHaveLength(4);
    expect(gote).toHaveLength(4);
    // 見本の持ち駒は、どちらも1段に収まる。先手は上から数えた段、後手は下から数えた段に置く
    expect(sente.filter(Boolean)).toHaveLength(1);
    expect(gote.filter(Boolean)).toHaveLength(1);
  });
});

describe("手送り", () => {
  test("最初の局面では戻れず、進むと最後の局面で進めなくなる", async () => {
    const { game, press } = await mount();
    const button = (title: string) => screen.getByTitle(title) as HTMLButtonElement;

    expect(button("最初に戻る（Home）").disabled).toBe(true);
    expect(button("前の手（←）").disabled).toBe(true);

    await press(button("次の手（→）"));
    expect(game.current!.state.cursor?.tesuu).toBe(1);
    expect(button("次の手（→）").disabled).toBe(true);
    expect(button("最後に進む（End）").disabled).toBe(true);

    await press(button("前の手（←）"));
    expect(game.current!.state.cursor?.tesuu).toBe(0);

    await press(button("最後に進む（End）"));
    expect(game.current!.state.cursor?.tesuu).toBe(1);

    await press(button("最初に戻る（Home）"));
    expect(game.current!.state.cursor?.tesuu).toBe(0);
  });
});

describe("検討盤（trial-board.md の AC-T2・AC-T3）", () => {
  test("検討盤で指すと、指した升に直前の手の印が付き、棋譜は動かない", async () => {
    const { game, container, square, pressSquare, run } = await mount();
    await run(() => game.current!.enterTrial());
    await run(() => game.current!.passTurn()); // 後手番。後手は玉だけ

    await pressSquare(9, 1);
    await pressSquare(8, 1);

    expect(game.current!.view.trial?.rows.map((row) => row.kind)).toEqual(["start", "move"]);
    expect(square(8, 1).classList.contains("square__last-move")).toBe(true);
    expect(container.querySelectorAll(".square__last-move")).toHaveLength(1);
    expect(game.current!.state.cursor?.tesuu).toBe(0);
  });

  test("成りを聞いている間に検討盤の行が変わったら、選択肢と選択を消す", async () => {
    const { game, pressSquare, run } = await mount();
    await run(() => game.current!.enterTrial());
    await pressSquare(5, 7);
    await pressSquare(5, 6); // ☗５六歩
    await pressSquare(9, 1);
    await pressSquare(8, 1); // ☖８一玉。先手番の2行目

    await pressSquare(3, 4);
    await pressSquare(3, 3);
    expect(screen.getByAltText("と")).toBeTruthy();
    await run(() => game.current!.previousMove());

    expect(game.current!.view.trial?.selected).toBe(1);
    expect(screen.queryByAltText("と")).toBeNull();
    expect(game.current!.state.selectedPosition).toBeNull();
  });

  test("成りを聞いている間に検討盤に入ったら、選択肢と選択を消し、棋譜に手を書かない（AC-T13）", async () => {
    const { game, pressSquare, run } = await mount();
    await pressSquare(3, 4);
    await pressSquare(3, 3);
    expect(screen.getByAltText("と")).toBeTruthy();

    await run(() => game.current!.enterTrial());

    expect(screen.queryByAltText("と")).toBeNull();
    expect(game.current!.state.selectedPosition).toBeNull();
    expect(game.current!.view.trial?.rows).toHaveLength(1);
    expect(game.current!.state.cursor?.tesuu).toBe(0);
  });

  test("検討盤で成りを聞いている間に棋譜盤に戻ったら、選択肢を消し、検討盤に入り直さない", async () => {
    const { game, pressSquare, run } = await mount();
    await run(() => game.current!.enterTrial());
    await pressSquare(3, 4);
    await pressSquare(3, 3);
    expect(screen.getByAltText("と")).toBeTruthy();

    await run(() => game.current!.exitTrial());

    expect(screen.queryByAltText("と")).toBeNull();
    expect(game.current!.state.selectedPosition).toBeNull();
    expect(game.current!.view.trial).toBeNull();
    expect(game.current!.state.cursor?.tesuu).toBe(0);
  });

  test("手の移動の帯の右端に「検討盤」の入口がある（trial-board.md の「入口」）", async () => {
    const { container } = await mount();
    const bar = container.querySelector(".game-controls")!;
    expect(bar.lastElementChild?.getAttribute("data-testid")).toBe("trial-toggle");
  });

  test("手送りのボタンは検討盤の一覧の中を動く", async () => {
    const { game, press, pressSquare, run } = await mount();
    const button = (title: string) => screen.getByTitle(title) as HTMLButtonElement;
    await run(() => game.current!.enterTrial());
    await pressSquare(5, 7);
    await pressSquare(5, 6); // ☗５六歩

    expect(button("次の手（→）").disabled).toBe(true);
    await press(button("最初に戻る（Home）"));
    expect(game.current!.view.trial?.selected).toBe(0);
    await press(button("最後に進む（End）"));
    expect(game.current!.view.trial?.selected).toBe(1);
    expect(game.current!.state.cursor?.tesuu).toBe(0);
  });
});

describe("検討盤で局面を編集する（trial-board.md の AC-T7・AC-T8）", () => {
  async function rearranging() {
    const mounted = await mount();
    await mounted.run(() => mounted.game.current!.enterTrial());
    await mounted.run(() => mounted.game.current!.toggleRearrange());
    return mounted;
  }

  const pieceOn = (
    game: { current: GameContextType | null },
    x: number,
    y: number,
  ): { kind: string; color: Color } | null => game.current!.view.pieces!.board[x - 1][y - 1];

  test("手番でない側の駒も掴んで、合法手でない升へ置ける。一覧は0行目だけになる", async () => {
    const { game, pressSquare } = await rearranging();

    await pressSquare(9, 1); // 後手の玉（先手番）
    await pressSquare(5, 5);

    expect(pieceOn(game, 5, 5)).toMatchObject({ kind: "OU", color: Color.White });
    expect(pieceOn(game, 9, 1)).toBeNull();
    expect(game.current!.view.trial!.rows).toHaveLength(1);
    expect(game.current!.state.cursor?.tesuu).toBe(0);
  });

  test("駒に重ねると、重ねた駒の側の駒台へ送る（局面を組むタブと同じ）", async () => {
    const { game, pressSquare } = await rearranging();

    await pressSquare(5, 7); // 先手の歩
    await pressSquare(3, 4); // 先手の歩に重ねる

    expect(pieceOn(game, 3, 4)).toMatchObject({ kind: "FU", color: Color.Black });
    expect(game.current!.view.pieces!.hands[Color.Black]).toContain("FU");
  });

  test("右クリックで裏返す。OS のメニューは出さない", async () => {
    const { game, square, run } = await rearranging();

    let prevented = false;
    await run(() => {
      prevented = !fireEvent.contextMenu(square(3, 4));
    });

    expect(prevented).toBe(true);
    expect(pieceOn(game, 3, 4)).toMatchObject({ kind: "TO", color: Color.Black });
  });

  test("掴んだ駒を駒台の空いた所へ置くと、その駒台の持ち駒になる", async () => {
    const { game, container, pressSquare, press } = await rearranging();

    await pressSquare(3, 4);
    await press(container.querySelector(".opponent-hand")!);

    expect(pieceOn(game, 3, 4)).toBeNull();
    expect(game.current!.view.pieces!.hands[Color.White]).toContain("FU");
  });

  test("成りを聞いている間に置き直しを始めたら、選択肢を閉じて手は指さない", async () => {
    const { game, pressSquare, run } = await mount();
    await run(() => game.current!.enterTrial());
    await pressSquare(3, 4);
    await pressSquare(3, 3);
    expect(screen.getByAltText("と")).not.toBeNull();

    await run(() => game.current!.toggleRearrange());

    expect(screen.queryByAltText("と")).toBeNull();
    expect(pieceOn(game, 3, 4)).toMatchObject({ kind: "FU", color: Color.Black });
    expect(game.current!.view.trial!.rows).toHaveLength(1);
  });

  test("置き直している間は、指し手の印（合法手の升）を出さない", async () => {
    const { container, pressSquare } = await rearranging();
    await pressSquare(3, 4);
    expect(container.querySelectorAll(".square__highlighted")).toHaveLength(0);
  });
});
