// @vitest-environment happy-dom
import { Color } from "@/shared/lib/shogi/values";
import { describe, expect, test, afterEach, vi } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";
import { emptyHand, stateFromPreset } from "@/entities/position/lib/positionDraft";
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

const squares = (): HTMLElement[] => [
  ...document.querySelectorAll<HTMLElement>(".pos-editor__square"),
];
const piecesOnBoard = (): HTMLElement[] => [
  ...document.querySelectorAll<HTMLElement>(".pos-editor__square .piece"),
];
const stacks = (): HTMLElement[] => [
  ...document.querySelectorAll<HTMLElement>(".pos-editor__stack"),
];
const piecesInStands = (): number =>
  stacks().reduce(
    (sum, el) => sum + Number(el.querySelector(".pos-editor__count")?.textContent ?? 1),
    0,
  );

describe("PositionEditor", () => {
  test("升は81個", () => {
    renderSeeded(emptyState());
    expect(squares()).toHaveLength(81);
  });

  test("平手は40枚が盤に載る", () => {
    render(<EditorInModal />);
    expect(piecesOnBoard()).toHaveLength(40);
    expect(stacks()).toHaveLength(0);
  });

  test("駒落ちは落とした分だけ減り、駒台には出ない", () => {
    renderSeeded(stateFromPreset("2"));
    expect(piecesOnBoard()).toHaveLength(38);
    expect(stacks()).toHaveLength(0);
  });

  test("左上の升が9一", () => {
    renderSeeded(emptyState());
    const first = squares()[0]!;
    expect(first.dataset.x).toBe("9");
    expect(first.dataset.y).toBe("1");
  });

  test("駒台は先後で2つ", () => {
    renderSeeded(emptyState());
    expect(document.querySelectorAll(".pos-editor__stand")).toHaveLength(2);
    expect(screen.getByRole("group", { name: "☗先手の駒台" })).toBeTruthy();
    expect(screen.getByRole("group", { name: "☖後手の駒台" })).toBeTruthy();
  });

  test("持ち駒が12枚を超える場合は、強い駒から種類ごとに1つ描いて、2枚以上の場合だけ枚数を数字で示す", () => {
    const state = emptyState();
    state.hands[Color.Black].FU = 18;
    state.hands[Color.Black].KI = 1;
    renderSeeded(state);

    expect(stacks().map((el) => [el.dataset.kind, el.textContent])).toEqual([
      ["KI", ""],
      ["FU", "18"],
    ]);
  });

  test("持ち駒が12枚までの場合は、1枚ずつ描く", () => {
    const state = emptyState();
    state.hands[Color.White].FU = 2;
    state.hands[Color.White].KA = 1;
    renderSeeded(state);

    expect(stacks().map((el) => [el.dataset.kind, el.textContent])).toEqual([
      ["KA", ""],
      ["FU", ""],
      ["FU", ""],
    ]);
  });

  test("持ち駒が無い駒台は空のまま描かれる", () => {
    renderSeeded(emptyState());
    expect(document.querySelectorAll(".pos-editor__stand")).toHaveLength(2);
    expect(stacks()).toHaveLength(0);
  });

  test("盤と駒台を合わせて、種の駒が1枚も欠けない", () => {
    const state = stateFromPreset("HIRATE");
    state.board[6][6] = {};
    state.board[2][2] = {};
    state.hands[Color.Black].FU = 1;
    state.hands[Color.White].FU = 1;

    renderSeeded(state);
    expect(piecesOnBoard().length + piecesInStands()).toBe(40);
  });
});
