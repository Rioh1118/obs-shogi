// @vitest-environment happy-dom
import { Color } from "@/shared/lib/shogi/values";
import { describe, expect, test, afterEach, vi } from "vitest";
import { render, cleanup, fireEvent } from "@testing-library/react";
import { emptyHand } from "@/entities/position/lib/positionDraft";
import type { JKFState } from "@/entities/kifu/model/jkf";
import { EditorInModal, renderSeeded } from "@/features/position-editor/ui/__tests__/editorInModal";

vi.mock("@/entities/file-tree/model/useFileTree", () => ({
  useFileTree: () => ({ createNewFile: vi.fn(), fileTree: null }),
}));

const appConfig = vi.hoisted(() => ({
  config: null as import("@/entities/app-config").AppConfig | null,
  setSaveDirConfig: vi.fn(async () => ({ success: true as const, data: undefined })),
}));
vi.mock("@/entities/app-config", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/entities/app-config")>();
  const mocked = {
    ...actual,
    useAppConfig: (() => appConfig) as unknown as typeof actual.useAppConfig,
  };
  return mocked satisfies typeof import("@/entities/app-config");
});

afterEach(cleanup);

function emptyState(): JKFState {
  return {
    color: Color.Black,
    board: Array.from({ length: 9 }, () => Array.from({ length: 9 }, () => ({}))),
    hands: [emptyHand(), emptyHand()],
  };
}

const square = (x: number, y: number): HTMLElement => {
  const el = document.querySelector<HTMLElement>(
    `.pos-editor__square[data-x="${x}"][data-y="${y}"]`,
  );
  if (!el) throw new Error(`升が無い: (${x}, ${y})`);
  return el;
};

const stand = (color: Color): HTMLElement => {
  const el = document.querySelector<HTMLElement>(`.pos-editor__stand[data-color="${color}"]`);
  if (!el) throw new Error(`駒台が無い: ${color}`);
  return el;
};

const stack = (color: Color, kind: string): HTMLElement => {
  const el = stand(color).querySelector<HTMLElement>(`.pos-editor__stack[data-kind="${kind}"]`);
  if (!el) throw new Error(`駒台に ${kind} が無い: ${color}`);
  return el;
};

const hasPiece = (x: number, y: number): boolean => square(x, y).querySelector(".piece") !== null;
const countIn = (stacks: Iterable<Element>): number =>
  [...stacks].reduce(
    (sum, el) => sum + Number(el.querySelector(".pos-editor__count")?.textContent ?? 1),
    0,
  );

const stackCount = (color: Color, kind: string): number =>
  countIn(stand(color).querySelectorAll(`.pos-editor__stack[data-kind="${kind}"]`));

const totalPieces = (): number =>
  document.querySelectorAll(".pos-editor__square .piece").length +
  countIn(document.querySelectorAll(".pos-editor__stack"));

const isHeld = (el: HTMLElement): boolean =>
  el.classList.contains("pos-editor__square--from") ||
  el.classList.contains("pos-editor__stack--held");

describe("盤の駒を掴んで置く", () => {
  test("空升を押しても掴めない", () => {
    render(<EditorInModal />);
    fireEvent.click(square(5, 5));
    expect(isHeld(square(5, 5))).toBe(false);
  });

  test("駒のある升を押すと掴む", () => {
    render(<EditorInModal />);
    fireEvent.click(square(7, 7));
    expect(isHeld(square(7, 7))).toBe(true);
  });

  test("掴んだ駒は盤から消えない", () => {
    render(<EditorInModal />);
    fireEvent.click(square(7, 7));
    expect(hasPiece(7, 7)).toBe(true);
    expect(totalPieces()).toBe(40);
  });

  test("同じ升をもう一度押すと離す", () => {
    render(<EditorInModal />);
    fireEvent.click(square(7, 7));
    fireEvent.click(square(7, 7));
    expect(isHeld(square(7, 7))).toBe(false);
    expect(hasPiece(7, 7)).toBe(true);
  });

  test("別の空升を押すと動く", () => {
    render(<EditorInModal />);
    fireEvent.click(square(7, 7));
    fireEvent.click(square(7, 6));
    expect(hasPiece(7, 7)).toBe(false);
    expect(hasPiece(7, 6)).toBe(true);
    expect(totalPieces()).toBe(40);
  });

  test("駒に重ねると、動かした側の駒台へ入る", () => {
    render(<EditorInModal />);
    fireEvent.click(square(2, 8));
    fireEvent.click(square(2, 7));
    expect(stackCount(Color.Black, "FU")).toBe(1);
    expect(stackCount(Color.White, "FU")).toBe(0);
    expect(totalPieces()).toBe(40);
  });

  test("玉に重ねると入れ替わる。駒台には入らない", () => {
    render(<EditorInModal />);
    fireEvent.click(square(2, 8));
    fireEvent.click(square(5, 1));
    expect(totalPieces()).toBe(40);
    expect(document.querySelectorAll(".pos-editor__stack")).toHaveLength(0);
    expect(hasPiece(2, 8)).toBe(true);
    expect(hasPiece(5, 1)).toBe(true);
  });
});

describe("盤から駒台へ送る", () => {
  test("駒台を押すと送れる", () => {
    render(<EditorInModal />);
    fireEvent.click(square(7, 7));
    fireEvent.click(stand(Color.Black));
    expect(hasPiece(7, 7)).toBe(false);
    expect(stackCount(Color.Black, "FU")).toBe(1);
    expect(totalPieces()).toBe(40);
  });

  test("相手の駒台へも送れる", () => {
    render(<EditorInModal />);
    fireEvent.click(square(7, 7));
    fireEvent.click(stand(Color.White));
    expect(stackCount(Color.White, "FU")).toBe(1);
    expect(stackCount(Color.Black, "FU")).toBe(0);
  });

  test("玉は駒台へ送れない。掴んだままにする", () => {
    render(<EditorInModal />);
    fireEvent.click(square(5, 9));
    fireEvent.click(stand(Color.Black));
    expect(hasPiece(5, 9)).toBe(true);
    expect(totalPieces()).toBe(40);
    expect(isHeld(square(5, 9))).toBe(true);
  });
});

describe("駒台の駒を掴んで置く", () => {
  function withHand(): JKFState {
    const state = emptyState();
    state.hands[Color.Black].FU = 2;
    state.board[4][8] = { kind: "OU", color: Color.Black };
    return state;
  }

  test("駒台の駒を押すと掴む", () => {
    renderSeeded(withHand());
    fireEvent.click(stack(Color.Black, "FU"));
    expect(isHeld(stack(Color.Black, "FU"))).toBe(true);
  });

  test("同じ種類が2枚あるときは、押した1枚だけを掴んだ表示にする", () => {
    renderSeeded(withHand());
    const pawns = [...stand(Color.Black).querySelectorAll<HTMLElement>(".pos-editor__stack")];
    fireEvent.click(pawns[1]!);
    expect(pawns.map(isHeld)).toEqual([false, true]);
  });

  test("空升へ置ける", () => {
    renderSeeded(withHand());
    fireEvent.click(stack(Color.Black, "FU"));
    fireEvent.click(square(5, 5));
    expect(hasPiece(5, 5)).toBe(true);
    expect(stackCount(Color.Black, "FU")).toBe(1);
    expect(totalPieces()).toBe(3);
  });

  test("駒のある升へは置けない", () => {
    renderSeeded(withHand());
    fireEvent.click(stack(Color.Black, "FU"));
    fireEvent.click(square(5, 9));
    expect(stackCount(Color.Black, "FU")).toBe(2);
    expect(totalPieces()).toBe(3);
  });

  test("同じ駒台をもう一度押すと離す", () => {
    renderSeeded(withHand());
    fireEvent.click(stack(Color.Black, "FU"));
    fireEvent.click(stand(Color.Black));
    expect(isHeld(stack(Color.Black, "FU"))).toBe(false);
    expect(stackCount(Color.Black, "FU")).toBe(2);
  });

  test("反対の駒台を押すと移る", () => {
    renderSeeded(withHand());
    fireEvent.click(stack(Color.Black, "FU"));
    fireEvent.click(stand(Color.White));
    expect(stackCount(Color.Black, "FU")).toBe(1);
    expect(stackCount(Color.White, "FU")).toBe(1);
    expect(totalPieces()).toBe(3);
  });

  test("駒台の中の駒を押しても、掴んでいる間は「その駒台へ置く」になる", () => {
    const state = emptyState();
    state.hands[Color.Black].FU = 1;
    state.hands[Color.White].KI = 1;
    renderSeeded(state);

    fireEvent.click(stack(Color.Black, "FU"));
    fireEvent.click(stack(Color.White, "KI"));
    expect(stackCount(Color.White, "FU")).toBe(1);
    expect(stackCount(Color.Black, "FU")).toBe(0);
  });
});
