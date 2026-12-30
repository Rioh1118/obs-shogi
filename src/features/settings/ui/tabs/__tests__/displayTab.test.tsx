// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";

const saved = { config: null as Record<string, unknown> | null };
const setDisplayConfig = vi.fn<
  (
    patch: Record<string, unknown>,
  ) => Promise<{ success: true; data: undefined } | { success: false; error: string }>
>(async () => ({ success: true, data: undefined }));

vi.mock("@/entities/app-config/model/useAppConfig", () => ({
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

describe("作業画面の配置", () => {
  const checked = (container: HTMLElement) =>
    [...container.querySelectorAll<HTMLInputElement>('input[name="workspace-layout"]')]
      .filter((input) => input.checked)
      .map((input) => input.value);

  test("設定が無い場合と、知らない値の場合は、標準を選択している", () => {
    expect(checked(render(<DisplayTab />).container)).toEqual(["standard"]);
    cleanup();

    saved.config = { workspace_layout: "unknown" };
    expect(checked(render(<DisplayTab />).container)).toEqual(["standard"]);
  });

  test("盤を広くするを選ぶと、設定へ書く", () => {
    render(<DisplayTab />);

    fireEvent.click(screen.getByRole("radio", { name: /盤を広くする/ }));

    expect(setDisplayConfig).toHaveBeenCalledWith({ workspace_layout: "wide-board" });
  });
});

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

describe("設定の書き込み", () => {
  const button = (name: string) => screen.getByRole("button", { name });
  const radio = (value: string) =>
    document.querySelector<HTMLInputElement>(`input[name="dock-startup"][value="${value}"]`)!;

  test("上へ・下へで隣のタブと入れ替え、いまのタブの種類も一緒に書く", () => {
    saved.config = { dock_tabs: ["analysis", "book", "play", "trend"] };
    render(<DisplayTab />);

    fireEvent.click(button("定跡を上へ"));
    fireEvent.click(button("定跡を下へ"));

    expect(setDisplayConfig.mock.calls.map(([patch]) => patch.dock_tabs)).toEqual([
      ["book", "analysis", "play", "trend"],
      ["analysis", "play", "book", "trend"],
    ]);
    expect(setDisplayConfig.mock.calls[0]![0].dock_tabs_known).toEqual(
      expect.arrayContaining(["analysis", "book", "play", "trend"]),
    );
  });

  test("起動時に開くタブを外したら、前回のタブを開く設定に戻す。残っていれば変えない", () => {
    saved.config = { dock_tabs: ["analysis", "book", "play"], dock_startup_tab: "book" };
    const { container } = render(<DisplayTab />);

    fireEvent.click(
      container.querySelector('[data-dock-view="book"] [data-row-control="toggle"]')!,
    );
    fireEvent.click(button("定跡を上へ"));

    expect(setDisplayConfig.mock.calls.map(([patch]) => patch.dock_startup_tab)).toEqual([
      null,
      "book",
    ]);
  });

  test("起動時に開くタブは、決めたときだけ選べる", () => {
    saved.config = { dock_tabs: ["book", "analysis", "play"] };
    const { rerender } = render(<DisplayTab />);
    expect(radio("last").checked).toBe(true);
    expect(screen.queryByRole("combobox")).toBeNull();

    fireEvent.click(radio("fixed"));
    expect(setDisplayConfig).toHaveBeenLastCalledWith({ dock_startup_tab: "book" });

    saved.config = { ...saved.config, dock_startup_tab: "book" };
    rerender(<DisplayTab />);
    expect(radio("fixed").checked).toBe(true);
    const select = screen.getByRole<HTMLSelectElement>("combobox");
    expect(select.value).toBe("book");

    fireEvent.change(select, { target: { value: "play" } });
    expect(setDisplayConfig).toHaveBeenLastCalledWith({ dock_startup_tab: "play" });

    fireEvent.click(radio("last"));
    expect(setDisplayConfig).toHaveBeenLastCalledWith({ dock_startup_tab: null });
  });

  test("評価値バーは、設定の値で入り、押すと反対の値を書く", () => {
    const bar = () => screen.getByRole<HTMLInputElement>("checkbox", { name: "評価値バーを出す" });
    const { rerender } = render(<DisplayTab />);
    fireEvent.click(bar());
    expect(setDisplayConfig).toHaveBeenLastCalledWith({ show_evaluation_bar: true });

    saved.config = { show_evaluation_bar: true };
    rerender(<DisplayTab />);
    expect(bar().checked).toBe(true);
  });

  test("書けなければ理由を出し、次に書けたら消す", async () => {
    render(<DisplayTab />);
    setDisplayConfig.mockResolvedValueOnce({ success: false, error: "書けません。" });

    fireEvent.click(radio("fixed"));
    expect(await screen.findByText("書けません。 もう一度押してください。")).toBeTruthy();

    fireEvent.click(button("対局を上へ"));
    await act(async () => {});
    expect(screen.queryByText("表示の設定を保存できませんでした")).toBeNull();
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

  test("フォーカスを戻すのは1回だけ。その後に並びが変わっても、フォーカスを奪わない", async () => {
    const { container, rerender } = render(<DisplayTab />);
    await press(control(container, "book", "toggle"), rerender);

    const elsewhere = modeInputs(container)[0]!;
    act(() => elsewhere.focus());
    saved.config = { dock_tabs: ["play", "analysis", "book"] };
    rerender(<DisplayTab />);

    expect(document.activeElement).toBe(elsewhere);
  });

  test("書けなかった後に、別の理由で並びが変わっても、フォーカスを奪わない", async () => {
    const { container, rerender } = render(<DisplayTab />);
    const pressed = control(container, "book", "toggle");
    setDisplayConfig.mockResolvedValueOnce({ success: false, error: "書けません。" });
    act(() => pressed.focus());
    fireEvent.click(pressed);
    await act(async () => {});

    const elsewhere = modeInputs(container)[0]!;
    act(() => elsewhere.focus());
    saved.config = { dock_tabs: ["play", "analysis", "book"] };
    rerender(<DisplayTab />);

    expect(document.activeElement).toBe(elsewhere);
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
