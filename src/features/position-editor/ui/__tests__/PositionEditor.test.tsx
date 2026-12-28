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
const piecesInStands = (): HTMLElement[] => [
  ...document.querySelectorAll<HTMLElement>(".pos-editor__stack-piece"),
];

describe("PositionEditor", () => {
  test("升は81個", () => {
    renderSeeded(emptyState());
    expect(squares()).toHaveLength(81);
  });

  test("平手は40枚が盤に載る", () => {
    render(<EditorInModal />);
    expect(piecesOnBoard()).toHaveLength(40);
    expect(piecesInStands()).toHaveLength(0);
  });

  test("駒落ちは落とした分だけ減り、駒台には出ない", () => {
    renderSeeded(stateFromPreset("2"));
    expect(piecesOnBoard()).toHaveLength(38);
    expect(piecesInStands()).toHaveLength(0);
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
    expect(screen.getByText("☗先手の駒台")).toBeTruthy();
    expect(screen.getByText("☖後手の駒台")).toBeTruthy();
  });

  test("持ち駒は枚数のぶんだけ重ねて描く", () => {
    const state = emptyState();
    state.hands[Color.Black].FU = 3;
    state.hands[Color.White].KI = 2;
    renderSeeded(state);

    expect(piecesInStands()).toHaveLength(5);
  });

  test("持ち駒の枚数を数字で出さない", () => {
    const state = emptyState();
    state.hands[Color.Black].FU = 18;
    renderSeeded(state);

    expect(screen.queryByText(/18/)).toBeNull();
    expect(screen.queryByText(/×/)).toBeNull();
  });

  test("持ち駒が無い駒台は空のまま描かれる", () => {
    renderSeeded(emptyState());
    expect(document.querySelectorAll(".pos-editor__stand")).toHaveLength(2);
    expect(piecesInStands()).toHaveLength(0);
  });

  test("盤と駒台を合わせて、種の駒が1枚も欠けない", () => {
    const state = stateFromPreset("HIRATE");
    state.board[6][6] = {};
    state.board[2][2] = {};
    state.hands[Color.Black].FU = 1;
    state.hands[Color.White].FU = 1;

    renderSeeded(state);
    expect(piecesOnBoard().length + piecesInStands().length).toBe(40);
  });
});
