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

const turnValue = () =>
  screen.getByRole("radiogroup", { name: "手番" }).querySelector("[aria-checked=true]")!
    .textContent;
const markedStand = () =>
  document.querySelector(".pos-editor__turn")!.closest(".pos-editor__stand-row")!.textContent;

describe("手番", () => {
  test("種の手番を出す", () => {
    render(<EditorInModal />);
    expect(turnValue()).toBe("先手番");
  });

  test("駒落ちは上手から", () => {
    renderSeeded(stateFromPreset("2"));
    expect(turnValue()).toBe("後手番");
  });

  test("選択した手番になり、駒台の「手番」の表示も移動する", () => {
    render(<EditorInModal />);
    fireEvent.click(screen.getByRole("radio", { name: "後手番" }));
    expect(turnValue()).toBe("後手番");
    expect(markedStand()).toContain("後手");

    fireEvent.click(screen.getByRole("radio", { name: "先手番" }));
    expect(turnValue()).toBe("先手番");
    expect(markedStand()).toContain("先手");
  });

  test("盤の駒は動かない", () => {
    render(<EditorInModal />);
    fireEvent.click(screen.getByRole("radio", { name: "後手番" }));
    expect(document.querySelectorAll(".pos-editor__square .piece")).toHaveLength(40);
  });

  test("掴んでいる駒を離さない", () => {
    render(<EditorInModal />);
    fireEvent.click(square(7, 7));
    fireEvent.click(screen.getByRole("radio", { name: "後手番" }));

    expect(square(7, 7).classList.contains("pos-editor__square--from")).toBe(true);
  });
});
