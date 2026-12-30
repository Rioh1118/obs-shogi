// @vitest-environment happy-dom
import { describe, expect, test, afterEach, vi } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import { stateFromPreset } from "@/entities/position/lib/positionDraft";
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

const square = (x: number, y: number): HTMLElement => {
  const el = document.querySelector<HTMLElement>(
    `.pos-editor__square[data-x="${x}"][data-y="${y}"]`,
  );
  if (!el) throw new Error(`升が無い: (${x}, ${y})`);
  return el;
};

const handicapButton = (): HTMLElement =>
  document.querySelector<HTMLElement>("#pos-editor-handicap")!;

const pickHandicap = (label: string) => {
  fireEvent.click(handicapButton());
  fireEvent.click(screen.getByRole("option", { name: label }));
};

const boardPieces = (): number => document.querySelectorAll(".pos-editor__square .piece").length;

describe("開いた瞬間", () => {
  test("平手が並んでいる", () => {
    render(<EditorInModal />);
    expect(boardPieces()).toBe(40);
    expect(handicapButton().textContent).toBe("平手");
  });
});

describe("手合割から", () => {
  test("選んだ瞬間に載る。確定ボタンは無い", () => {
    render(<EditorInModal />);
    pickHandicap("二枚落ち");

    expect(boardPieces()).toBe(38);
    expect(screen.queryByRole("button", { name: "この手合割にする" })).toBeNull();
  });

  test("手番も種のものになる", () => {
    render(<EditorInModal />);
    pickHandicap("二枚落ち");
    expect(screen.getByRole("radio", { name: "後手番" }).getAttribute("aria-checked")).toBe("true");
  });

  test("盤を編集すると「編集した局面」と表示する", () => {
    render(<EditorInModal />);
    expect(handicapButton().textContent).toBe("平手");

    fireEvent.click(square(7, 7));
    fireEvent.click(square(7, 6));

    expect(handicapButton().textContent).toBe("編集した局面");
  });

  test("手番を変更すると「編集した局面」と表示する", () => {
    render(<EditorInModal />);
    fireEvent.click(screen.getByRole("radio", { name: "後手番" }));
    expect(handicapButton().textContent).toBe("編集した局面");
  });

  test("同じ手合割を選び直すと、確認を通ってから載せ直される", () => {
    render(<EditorInModal />);
    fireEvent.click(square(7, 7));
    fireEvent.click(square(7, 6));
    expect(square(7, 7).querySelector(".piece")).toBeNull();

    pickHandicap("平手");
    expect(square(7, 7).querySelector(".piece")).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "置き換える" }));
    expect(square(7, 7).querySelector(".piece")).not.toBeNull();
    expect(handicapButton().textContent).toBe("平手");
  });
});

describe("課題局面から", () => {
  test("配置すると、課題局面の名前を表示する", () => {
    renderSeeded(stateFromPreset("HIRATE"));
    expect(handicapButton().textContent).toBe("課題局面: 題材");
  });
});
