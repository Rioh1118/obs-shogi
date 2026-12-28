// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { act, cleanup, fireEvent, render } from "@testing-library/react";

const saved = { config: null as Record<string, unknown> | null };
const setDisplayConfig = vi.fn<
  (patch: Record<string, unknown>) => Promise<{ success: true; data: undefined }>
>(async () => ({ success: true, data: undefined }));

vi.mock("@/entities/app-config", () => ({
  useAppConfig: () => ({ config: saved.config, setDisplayConfig }),
}));

const { default: DisplayTab } = await import("@/features/settings/ui/tabs/DisplayTab");

const modeInputs = (container: HTMLElement) => [
  ...container.querySelectorAll<HTMLInputElement>('input[name="analysis-display-mode"]'),
];

beforeEach(() => {
  saved.config = null;
  setDisplayConfig.mockClear();
});

afterEach(cleanup);

describe("設定「表示」タブ", () => {
  test("検討と対局のタブは外せない。理由を隣に出す", () => {
    const { container } = render(<DisplayTab />);
    const rows = [...container.querySelectorAll<HTMLElement>(".displayTab__row")];
    const lockOf = (label: string) => {
      const row = rows.find((r) => r.textContent?.startsWith(label))!;
      return {
        disabled: row.querySelector<HTMLInputElement>('input[type="checkbox"]')?.disabled,
        note: row.textContent?.includes("外せません"),
      };
    };

    expect(lockOf("検討")).toEqual({ disabled: true, note: true });
    expect(lockOf("対局")).toEqual({ disabled: true, note: true });
    expect(lockOf("定跡")).toEqual({ disabled: false, note: false });
  });

  test("見せ方は2つとも選択肢に出て、既定が選ばれている", () => {
    const { container } = render(<DisplayTab />);

    const inputs = modeInputs(container);

    expect(inputs.map((i) => i.value)).toEqual(["table", "rows"]);
    expect(inputs.filter((i) => i.checked).map((i) => i.value)).toEqual(["table"]);
  });

  test("選ぶと設定へ書く", () => {
    const { container } = render(<DisplayTab />);

    const rows = modeInputs(container).find((i) => i.value === "rows")!;
    fireEvent.click(rows);

    expect(setDisplayConfig).toHaveBeenCalledWith({ analysis_display_mode: "rows" });
  });

  test("設定に残っている綴りが選ばれた状態で開く", () => {
    saved.config = { analysis_display_mode: "rows" };
    const { container } = render(<DisplayTab />);

    expect(
      modeInputs(container)
        .filter((i) => i.checked)
        .map((i) => i.value),
    ).toEqual(["rows"]);
  });

  test("選択肢に見本が付いていて、読み上げからは外れている", () => {
    const { container } = render(<DisplayTab />);

    const previews = container.querySelectorAll(".displayModePreview");

    expect(previews).toHaveLength(2);
    expect([...previews].every((p) => p.getAttribute("aria-hidden") === "true")).toBe(true);
  });

  test("見本は表の1行目だけを最善手として塗り、行には塗らない", () => {
    const { container } = render(<DisplayTab />);

    expect(container.querySelectorAll(".displayModePreview--rows [class*='--best']")).toHaveLength(
      0,
    );
    expect(container.querySelectorAll(".displayModePreview__cell--best")).toHaveLength(4);
  });

  test("評価値バーは既定で入っていない", () => {
    const { container } = render(<DisplayTab />);

    const boxes = container.querySelectorAll<HTMLInputElement>('input[type="checkbox"]');

    expect(boxes[boxes.length - 1].checked).toBe(false);
  });
});

describe("ドックのタブの行を押した後のフォーカス", () => {
  const writeNextSave = () =>
    setDisplayConfig.mockImplementationOnce(async (patch) => {
      saved.config = { ...saved.config, ...patch };
      return { success: true, data: undefined };
    });
  const press = async (el: HTMLElement, rerender: (ui: React.ReactElement) => void) => {
    writeNextSave();
    act(() => el.focus());
    fireEvent.click(el);
    await act(async () => {});
    rerender(<DisplayTab />);
  };
  const control = (container: HTMLElement, view: string, name: string) =>
    container.querySelector<HTMLElement>(
      `[data-dock-view="${view}"] [data-row-control="${name}"]`,
    )!;

  test("チェックを外しても付けても、その行のチェックに残る", async () => {
    const { container, rerender } = render(<DisplayTab />);

    await press(control(container, "book", "toggle"), rerender);
    expect(container.querySelector('[data-dock-view="book"]')!.className).toContain("--hidden");
    expect(document.activeElement).toBe(control(container, "book", "toggle"));

    await press(control(container, "book", "toggle"), rerender);
    expect(document.activeElement).toBe(control(container, "book", "toggle"));
  });

  test("端に着いて押せなくなったら、同じ行のもう一方のボタンへ移す", async () => {
    saved.config = { dock_tabs: ["analysis", "book", "play", "trend"] };
    const { container, rerender } = render(<DisplayTab />);

    await press(control(container, "book", "up"), rerender);

    expect(control(container, "book", "up")).toHaveProperty("disabled", true);
    expect(document.activeElement).toBe(control(container, "book", "down"));
  });

  test("フォーカスが無いまま押したときは動かさない", async () => {
    const { container, rerender } = render(<DisplayTab />);
    writeNextSave();

    fireEvent.click(control(container, "book", "toggle"));
    await act(async () => {});
    rerender(<DisplayTab />);

    expect(document.activeElement).toBe(document.body);
  });
});
