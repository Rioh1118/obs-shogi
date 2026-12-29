// @vitest-environment happy-dom
import { afterEach, expect, test, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { TrialState } from "@/entities/game";
import { Color } from "@/shared/lib/shogi/values";

const HIRATE = "lnsgkgsnl/1r5b1/ppppppppp/9/9/9/PPPPPPPPP/1B5R1/LNSGKGSNL b - 1";
const PASSED = "lnsgkgsnl/1r5b1/ppppppppp/9/9/9/PPPPPPPPP/1B5R1/LNSGKGSNL w - 1";
const AFTER_76FU = "lnsgkgsnl/1r5b1/ppppppppp/9/9/2P6/PP1PPPPPP/1B5R1/LNSGKGSNL w - 2";

const game = vi.hoisted(() => ({
  view: {} as {
    trial: TrialState | null;
    currentTesuu: number;
    currentMoveText: string;
    currentSfen: string | null;
  },
  selectTrialRow: vi.fn(),
  passTurn: vi.fn(),
  toggleRearrange: vi.fn(),
  exitTrial: vi.fn(),
}));

vi.mock("@/entities/game", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/entities/game")>();
  const mocked = { ...actual, useGame: (() => game) as unknown as typeof actual.useGame };
  return mocked satisfies typeof import("@/entities/game");
});
vi.mock("@/entities/keybinding", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/entities/keybinding")>();
  const mocked = { ...actual, useCommandKey: () => null };
  return mocked satisfies typeof import("@/entities/keybinding");
});

const { default: TrialList } = await import("@/widgets/trial-list/ui/TrialList");

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

function show(trial: TrialState | null, currentTesuu = 24, currentMoveText = "☖３四歩") {
  game.view = {
    trial,
    currentTesuu,
    currentMoveText,
    currentSfen: trial?.rows[trial.selected].sfen ?? null,
  };
  return render(<TrialList />);
}

const TRIAL: TrialState = {
  origin: HIRATE,
  rows: [
    { kind: "start", sfen: HIRATE },
    {
      kind: "move",
      sfen: AFTER_76FU,
      move: { from: { x: 7, y: 7 }, to: { x: 7, y: 6 }, piece: "FU", color: Color.Black },
    },
  ],
  selected: 1,
  rearranging: false,
};

const PASSED_TRIAL: TrialState = {
  origin: HIRATE,
  rows: [{ kind: "start", sfen: PASSED }],
  selected: 0,
  rearranging: false,
};

test("見出し「検討盤」と「棋譜盤に戻る」、0行目に元の局面と棋譜の中の位置が出る（AC-T1）", () => {
  show(TRIAL);

  expect(screen.getByText("検討盤")).toBeTruthy();
  const rows = screen.getAllByRole("row");
  expect(rows.map((row) => row.textContent)).toEqual(["元の局面24手目（☖３四歩の後）", "1☗７六歩"]);
  expect(rows[1].getAttribute("aria-selected")).toBe("true");
  expect(rows.map((row) => row.classList.contains("trial-row--active"))).toEqual([false, true]);
  expect(screen.getByRole("grid").getAttribute("aria-activedescendant")).toBe(rows[1].id);
});

test("手番を渡した後は、0行目が「変えた局面」だけになり、棋譜の中の位置は添えない（AC-T1）", () => {
  show(PASSED_TRIAL);
  expect(screen.getAllByRole("row").map((row) => row.textContent)).toEqual(["変えた局面"]);
});

test("見出しの「手番を渡す」を押すと、手番を渡す（AC-T1。手番を渡すのは検討盤の中だけ）", () => {
  show(TRIAL);
  fireEvent.click(screen.getByRole("button", { name: "手番を渡す" }));
  expect(game.passTurn).toHaveBeenCalledOnce();
});

test("元の局面が棋譜の0手目なら「開始局面」", () => {
  show(TRIAL, 0, "開始局面");
  expect(screen.getAllByRole("row")[0].textContent).toBe("元の局面開始局面");
});

test("行を押すとその行へ、「棋譜盤に戻る」を押すと棋譜盤へ（AC-T3・AC-T4）", () => {
  show(TRIAL);

  fireEvent.click(screen.getAllByRole("row")[0]);
  expect(game.selectTrialRow).toHaveBeenCalledWith(0);
  fireEvent.click(screen.getAllByRole("row")[1]);
  expect(game.selectTrialRow).toHaveBeenLastCalledWith(1);

  fireEvent.click(screen.getByRole("button", { name: "棋譜盤に戻る" }));
  expect(game.exitTrial).toHaveBeenCalledOnce();
});

test("フォーカスを持ったまま外されたら、入れ替わりに出る棋譜の一覧へ渡す（AC-T4）", async () => {
  game.view = { trial: TRIAL, currentTesuu: 24, currentMoveText: "☖３四歩", currentSfen: PASSED };
  const Swap = ({ inTrial }: { inTrial: boolean }) =>
    inTrial ? <TrialList /> : <div data-kifu-list="true" tabIndex={0} data-testid="kifu" />;
  const { rerender } = render(<Swap inTrial />);
  screen.getByRole("grid").focus();

  rerender(<Swap inTrial={false} />);
  await Promise.resolve();
  expect(document.activeElement).toBe(screen.getByTestId("kifu"));
});

test("フォーカスを持っていなければ、外されても動かさない", async () => {
  game.view = { trial: TRIAL, currentTesuu: 24, currentMoveText: "☖３四歩", currentSfen: PASSED };
  const Swap = ({ inTrial }: { inTrial: boolean }) =>
    inTrial ? <TrialList /> : <div data-kifu-list="true" tabIndex={0} data-testid="kifu" />;
  const { rerender } = render(<Swap inTrial />);

  rerender(<Swap inTrial={false} />);
  await Promise.resolve();
  expect(document.activeElement).toBe(document.body);
});

test("検討盤にいなければ何も描かない", () => {
  const { container } = show(null);
  expect(container.innerHTML).toBe("");
});

const NIFU = "lnsgkgsnl/1r5b1/ppppppppp/9/2P6/9/P1PPPPPPP/1B5R1/LNSGKGSNL b - 1";

test("置き直した局面が反則なら、0行目に断りの1行目が添えられる（AC-T9）", () => {
  show({ origin: HIRATE, rows: [{ kind: "start", sfen: NIFU }], selected: 0, rearranging: true });
  const [row] = screen.getAllByRole("row");
  expect(row.textContent).toMatch(/^変えた局面.*二歩/);
});

test("断りを添えるのは0行目だけで、元の局面には反則でも添えない（AC-T9）", () => {
  const move = { ...TRIAL.rows[1], sfen: AFTER_76FU } as TrialState["rows"][number];
  show({
    origin: HIRATE,
    rows: [{ kind: "start", sfen: NIFU }, move],
    selected: 1,
    rearranging: false,
  });
  expect(screen.getAllByRole("row").map((row) => /二歩/.test(row.textContent))).toEqual([
    true,
    false,
  ]);
  cleanup();

  show({ origin: NIFU, rows: [{ kind: "start", sfen: NIFU }], selected: 0, rearranging: false });
  expect(screen.getByRole("row").textContent).not.toContain("二歩");
});

test("選んだ行が変わるか、行が増えたら、選んだ行を見える位置まで送る", () => {
  const scrolled: string[] = [];
  const original = Element.prototype.scrollIntoView;
  Element.prototype.scrollIntoView = function (this: Element) {
    scrolled.push(this.id);
  };
  try {
    const { rerender } = show({ ...TRIAL, selected: 0 });
    game.view = { ...game.view, trial: TRIAL };
    rerender(<TrialList />);
    game.view = { ...game.view, trial: { ...TRIAL, rows: [...TRIAL.rows, TRIAL.rows[1]] } };
    rerender(<TrialList />);
    rerender(<TrialList />);
    expect(scrolled).toEqual(["trial-row-0", "trial-row-1", "trial-row-1"]);
  } finally {
    Element.prototype.scrollIntoView = original;
  }
});

test("見出しの「局面を編集」は切り替えで、置き直している間は押した見た目（AC-T7）", () => {
  show({ ...PASSED_TRIAL, rearranging: true });
  const button = screen.getByRole("button", { name: "局面を編集" });
  expect(button.getAttribute("aria-pressed")).toBe("true");

  fireEvent.click(button);
  expect(game.toggleRearrange).toHaveBeenCalledOnce();
});

test("置き直している間だけ、見出しの下にいまのモードの行が出る（AC-T7）", () => {
  show({ ...PASSED_TRIAL, rearranging: true });
  expect(screen.getByRole("status").textContent).toBe("局面編集中Esc で終える");
  expect(document.querySelector(".trial-list--rearranging")).not.toBeNull();
  cleanup();

  show({ ...PASSED_TRIAL, rearranging: false });
  expect(screen.queryByRole("status")).toBeNull();
  expect(document.querySelector(".trial-list--rearranging")).toBeNull();
});
