// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";

import { memo } from "react";
import type { EnginePreset, PresetId } from "@/entities/engine-presets";
import type { EngineFolder } from "@/features/settings/model/useEngineFolder";

const world = vi.hoisted(() => ({
  state: {
    status: "ok",
    error: null as string | null,
    presets: [] as unknown[],
    selectedPresetId: null as string | null,
    writable: true,
  },
  reload: vi.fn(async () => {}),
  selectPreset: vi.fn(async () => {}),
  createPreset: vi.fn<() => Promise<{ id: string } | null>>(async () => null),
  duplicatePreset: vi.fn(async () => null),
  deletePreset: vi.fn(async () => true),
  /** 編集のパネルに、保存していない変更があるプリセットの名前 */
  unsaved: null as string | null,
}));

vi.mock("@/features/settings/model/useEngineFolder", () => {
  const folder = { configLoaded: true, hasRoot: true, next: null, warnings: [], run: () => {} };
  const mocked = { useEngineFolder: () => folder as unknown as EngineFolder };
  return mocked satisfies typeof import("@/features/settings/model/useEngineFolder");
});

vi.mock("@/features/settings/ui/engine-files-tab/EngineFolderSection", () => {
  const mocked = { EngineFolderSection: () => <></> };
  return mocked satisfies typeof import("@/features/settings/ui/engine-files-tab/EngineFolderSection");
});

vi.mock("@/features/settings/ui/engine-tab/MateSearchSection", () => {
  const mocked = { default: memo(() => <></>) };
  return mocked satisfies typeof import("@/features/settings/ui/engine-tab/MateSearchSection");
});

vi.mock(
  "@/entities/engine-presets/model/useEnginePresets",
  () =>
    ({
      useEnginePresets: () =>
        world as unknown as ReturnType<
          typeof import("@/entities/engine-presets/model/useEnginePresets").useEnginePresets
        >,
    }) satisfies typeof import("@/entities/engine-presets/model/useEnginePresets"),
);

vi.mock("@/features/settings/ui/engine-preset-dialog/PresetEditPanel", async () => {
  const { useUnsavedPreset } = await import("@/features/settings/model/settingsLeave");
  return {
    PresetEditPanel: ({ presetId, onClose }: { presetId: string; onClose: () => void }) => {
      useUnsavedPreset(world.unsaved);
      return <button onClick={onClose}>{`編集中:${presetId}`}</button>;
    },
  } satisfies typeof import("@/features/settings/ui/engine-preset-dialog/PresetEditPanel");
});

const { default: EngineTab } = await import("@/features/settings/ui/tabs/EngineTab");
const { SettingsLeaveProvider } = await import("@/features/settings/ui/SettingsLeaveProvider");

function preset(id: string, label: string, patch: Partial<EnginePreset> = {}): EnginePreset {
  return {
    id: id as PresetId,
    label,
    profileName: "",
    enginePath: "/e/engine",
    evalFilePath: "",
    bookEnabled: false,
    bookFilePath: null,
    options: {},
    ...patch,
  };
}

const titles = (container: HTMLElement) =>
  [...container.querySelectorAll(".presetRow__label")].map((t) => t.textContent);

function row(container: HTMLElement, label: string) {
  const title = [...container.querySelectorAll(".presetRow__label")].find(
    (t) => t.textContent === label,
  );
  return title!.closest<HTMLElement>(".presetRow")!;
}

const inRow = (container: HTMLElement, label: string, action: string) =>
  within(row(container, label)).getByRole<HTMLButtonElement>("button", { name: action });

beforeEach(() => {
  world.state.status = "ok";
  world.state.error = null;
  world.state.presets = [preset("a", "甲"), preset("b", "乙")];
  world.state.selectedPresetId = null;
  world.state.writable = true;
  world.unsaved = null;
  world.reload.mockClear();
  world.selectPreset.mockClear();
  world.createPreset.mockClear();
  world.duplicatePreset.mockClear();
  world.deletePreset.mockClear();
});

afterEach(cleanup);

describe("並び", () => {
  test("使用中を先頭にして、残りは名前順", () => {
    world.state.presets = [preset("c", "ぬ"), preset("b", "い"), preset("a", "ろ")];
    world.state.selectedPresetId = "a";

    const { container, getAllByText } = render(<EngineTab />);

    expect(titles(container)).toEqual(["ろ", "い", "ぬ"]);
    expect(getAllByText("使用中")).toHaveLength(1);
    expect(row(container, "ろ").getAttribute("aria-selected")).toBe("true");
    expect(row(container, "い").getAttribute("aria-selected")).toBe("false");
    expect(row(container, "ろ").className).toContain("is-selected");
    expect(row(container, "い").className).not.toContain("is-selected");
  });

  test("使用中が元の並びの先頭でも末尾でも先頭に出る", () => {
    world.state.selectedPresetId = "a";
    world.state.presets = [preset("a", "ろ"), preset("b", "い")];
    const first = render(<EngineTab />);
    expect(titles(first.container)).toEqual(["ろ", "い"]);
    first.unmount();

    world.state.presets = [preset("b", "い"), preset("a", "ろ")];
    const last = render(<EngineTab />);
    expect(titles(last.container)).toEqual(["ろ", "い"]);
  });

  test("並べ替えは一覧そのものを動かさない", () => {
    const presets = [preset("c", "ぬ"), preset("b", "い")];
    world.state.presets = presets;
    render(<EngineTab />);

    expect(presets.map((p) => p.id)).toEqual(["c", "b"]);
  });

  test("空の名前は無名として出す", () => {
    world.state.presets = [preset("a", "  ")];
    const { container } = render(<EngineTab />);

    expect(titles(container)).toEqual(["（無名プリセット）"]);
  });
});

describe("上の操作", () => {
  test("読み込み中で空なら一覧の代わりに案内を出す", () => {
    world.state.status = "loading";
    world.state.presets = [];
    const { container } = render(<EngineTab />);

    expect(container.querySelector(".engineTab__loading")?.textContent).toBe(
      "プリセットを読み込み中…",
    );
    expect(
      screen.getByRole("button", { name: "もう一度読み込む" }).getAttribute("aria-busy"),
    ).toBeNull();
    expect(container.querySelector(".presetList")).toBeNull();
  });

  test("読み込み中でも持っている一覧は出す", () => {
    world.state.status = "loading";
    const { container } = render(<EngineTab />);

    expect(titles(container)).toHaveLength(2);
  });

  test("読めなかった理由を出す", () => {
    world.state.status = "error";
    world.state.error = "読めません";
    render(<EngineTab />);

    expect(screen.getByText("読めません").getAttribute("role")).toBe("alert");
  });

  test("「もう一度読み込む」で読み直す", () => {
    render(<EngineTab />);

    fireEvent.click(screen.getByRole("button", { name: "もう一度読み込む" }));

    expect(world.reload).toHaveBeenCalledTimes(1);
  });

  test("「追加」で新規プリセットを作成して、編集を開く", async () => {
    world.createPreset.mockResolvedValueOnce({ id: "b" });
    render(<EngineTab />);

    fireEvent.click(screen.getByRole("button", { name: "追加" }));

    expect(world.createPreset).toHaveBeenCalledWith({ label: "新規プリセット" });
    expect(await screen.findByRole("button", { name: "編集中:b" })).toBeTruthy();
  });

  test("保存していない変更がある間の「追加」は、確認を1回だけ表示して、追加したプリセットを開く", async () => {
    world.createPreset.mockResolvedValueOnce({ id: "c" });
    world.unsaved = "甲";
    const { container } = render(<EngineTab />, { wrapper: SettingsLeaveProvider });
    fireEvent.click(inRow(container, "甲", "「甲」を編集"));

    fireEvent.click(screen.getByRole("button", { name: "追加" }));
    expect(world.createPreset).not.toHaveBeenCalled();
    await act(async () =>
      fireEvent.click(screen.getByRole("button", { name: "保存しないで続ける" })),
    );

    expect(screen.queryByText("変更を保存していません")).toBeNull();
    expect(screen.getByRole("button", { name: "編集中:c" })).toBeTruthy();
  });

  test("作成できなければ、編集を開かない", async () => {
    render(<EngineTab />);

    await act(async () => fireEvent.click(screen.getByRole("button", { name: "追加" })));

    expect(screen.queryByRole("button", { name: /^編集中/ })).toBeNull();
  });

  test("読み込み中は追加も読み直しもできない", () => {
    world.state.status = "loading";
    render(<EngineTab />);

    expect(screen.getByRole<HTMLButtonElement>("button", { name: "追加" }).disabled).toBe(true);
    expect(
      screen.getByRole<HTMLButtonElement>("button", { name: "もう一度読み込む" }).disabled,
    ).toBe(true);
  });
});

describe("行の選択", () => {
  test("「使う」で適用する。行を押しただけでは適用しない", () => {
    const { container } = render(<EngineTab />);

    fireEvent.click(row(container, "乙"));
    expect(world.selectPreset).not.toHaveBeenCalled();

    fireEvent.click(inRow(container, "乙", "「乙」を使う"));
    expect(world.selectPreset).toHaveBeenCalledExactlyOnceWith("b");
  });

  test("使用中の行には「使う」を表示しない", () => {
    world.state.selectedPresetId = "a";
    const { container } = render(<EngineTab />);

    expect(within(row(container, "甲")).queryByRole("button", { name: "「甲」を使う" })).toBeNull();
    expect(inRow(container, "乙", "「乙」を使う")).toBeTruthy();
  });

  test.each(["Enter", " "])("「%s」でも適用する", (key) => {
    const { container } = render(<EngineTab />);

    fireEvent.keyDown(row(container, "乙"), { key });

    expect(world.selectPreset).toHaveBeenCalledWith("b");
  });

  test.each(["Enter", " "])("「%s」の既定の動作を止める", (key) => {
    const { container } = render(<EngineTab />);

    const notPrevented = fireEvent.keyDown(row(container, "乙"), { key });

    expect(notPrevented).toBe(false);
  });

  test("ほかのキーでは適用しない", () => {
    const { container } = render(<EngineTab />);

    fireEvent.keyDown(row(container, "乙"), { key: "a" });

    expect(world.selectPreset).not.toHaveBeenCalled();
  });
});

describe("行の間をキーで動く", () => {
  beforeEach(() => {
    world.state.presets = [preset("a", "甲"), preset("b", "乙"), preset("c", "丙")];
  });

  const tabStops = (container: HTMLElement) =>
    [...container.querySelectorAll<HTMLElement>(".presetRow")].filter((r) => r.tabIndex === 0);

  test("Tab で止まる行は1つ", () => {
    const { container } = render(<EngineTab />);

    expect(tabStops(container)).toHaveLength(1);
  });

  const nth = (container: HTMLElement, at: number) => row(container, titles(container)[at]!);

  test("↓ で次の行へ、↑ で前の行へ動き、適用はしない", () => {
    const { container } = render(<EngineTab />);

    act(() => nth(container, 1).focus());
    fireEvent.keyDown(nth(container, 1), { key: "ArrowDown" });
    expect(document.activeElement).toBe(nth(container, 2));

    fireEvent.keyDown(nth(container, 2), { key: "ArrowUp" });
    expect(document.activeElement).toBe(nth(container, 1));
    expect(tabStops(container)).toEqual([nth(container, 1)]);
    expect(world.selectPreset).not.toHaveBeenCalled();
  });

  test("Home と End で端の行へ", () => {
    const { container } = render(<EngineTab />);

    act(() => nth(container, 1).focus());
    fireEvent.keyDown(nth(container, 1), { key: "End" });
    expect(document.activeElement).toBe(nth(container, 2));

    fireEvent.keyDown(nth(container, 2), { key: "Home" });
    expect(document.activeElement).toBe(nth(container, 0));
  });
});

describe("一覧が変わった後のフォーカス", () => {
  test("Tab で止まっていた行が無くなったら、先頭の行に移す", () => {
    const { container, rerender } = render(<EngineTab />);
    act(() => row(container, "乙").focus());
    expect(row(container, "乙").tabIndex).toBe(0);

    world.state.presets = [preset("a", "甲"), preset("c", "丙")];
    rerender(<EngineTab />);

    const rows = [...container.querySelectorAll<HTMLElement>(".presetRow")];
    expect(rows.map((r) => r.tabIndex)).toEqual([0, -1]);
  });

  test("並びが変わった後の矢印は、いまの並びで隣へ動く", () => {
    world.state.presets = [preset("a", "甲"), preset("b", "乙"), preset("c", "丙")];
    const { container, rerender } = render(<EngineTab />);
    world.state.selectedPresetId = titles(container)[2] === "甲" ? "a" : "c";
    rerender(<EngineTab />);
    const rows = [...container.querySelectorAll<HTMLElement>(".presetRow")];
    act(() => rows[0]!.focus());

    fireEvent.keyDown(rows[0]!, { key: "ArrowDown" });

    expect(document.activeElement).toBe(rows[1]);
  });
});

describe("行のボタン", () => {
  test.each(["Enter", " "])("「%s」で編集を押しても、行を適用せずボタンの動作を止めない", (key) => {
    const { container } = render(<EngineTab />);

    const notPrevented = fireEvent.keyDown(inRow(container, "乙", "「乙」を編集"), { key });

    expect(world.selectPreset).not.toHaveBeenCalled();
    expect(notPrevented).toBe(true);
  });

  test("編集を押すと適用せずに開き、閉じるとその行にフォーカスが戻る", () => {
    const { container } = render(<EngineTab />);

    fireEvent.click(inRow(container, "乙", "「乙」を編集"));

    expect(world.selectPreset).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "編集中:b" }));
    expect(screen.queryByRole("button", { name: "編集中:b" })).toBeNull();
    expect(document.activeElement).toBe(row(container, "乙"));
  });

  test("編集の間は、行を押すと、適用しないで編集の対象を変更する", () => {
    const { container } = render(<EngineTab />);
    fireEvent.click(inRow(container, "乙", "「乙」を編集"));

    fireEvent.click(row(container, "甲"));
    expect(screen.getByRole("button", { name: "編集中:a" })).toBeTruthy();

    fireEvent.keyDown(row(container, "乙"), { key: "Enter" });
    expect(screen.getByRole("button", { name: "編集中:b" })).toBeTruthy();
    expect(world.selectPreset).not.toHaveBeenCalled();
  });

  test("書けないファイルでは変更の操作を押せない。適用はできる", () => {
    world.state.writable = false;
    const { container } = render(<EngineTab />);

    expect(inRow(container, "甲", "「甲」を編集").disabled).toBe(true);
    expect(inRow(container, "甲", "「甲」を使う").disabled).toBe(false);
    expect(screen.getByRole<HTMLButtonElement>("button", { name: "追加" }).disabled).toBe(true);
  });
});

describe("行の値", () => {
  const cells = (container: HTMLElement, label: string) =>
    [...row(container, label).querySelectorAll(".presetRow__num")].map((cell) => cell.textContent);

  test("保存した値を、桁で区切って欄ごとに出す", () => {
    world.state.presets = [
      preset("a", "甲", {
        options: { MultiPV: "3", Threads: "4", USI_Hash: "33554432" },
        bookEnabled: true,
        bookFilePath: "/b/book.db",
      }),
    ];
    const { container } = render(<EngineTab />);

    expect(cells(container, "甲")).toEqual(["3", "4", "33,554,432"]);
    expect(row(container, "甲").querySelector(".presetRow__num--default")).toBeNull();
  });

  test("保存していない値は、エンジンの初期値を、保存した値と区別して出す", () => {
    const definition = (name: string, value: number) =>
      ({ name, type: "spin", default: value, min: 1, max: 9999 }) as NonNullable<
        EnginePreset["definitions"]
      >[number];
    world.state.presets = [
      preset("a", "甲", {
        definitionsFor: "/e/engine",
        reservedNames: [],
        definitions: [
          definition("MultiPV", 1),
          definition("Threads", 2),
          definition("USI_Hash", 1024),
        ],
      }),
    ];
    const { container } = render(<EngineTab />);

    expect(cells(container, "甲")).toEqual(["1", "2", "1,024"]);
    expect(row(container, "甲").querySelectorAll('[title="エンジンの初期値"]')).toHaveLength(3);
  });

  test("初期値がいくつか分からなければ、「初期値」だけを出す", () => {
    world.state.presets = [preset("a", "甲")];
    const { container } = render(<EngineTab />);

    expect(cells(container, "甲")).toEqual(["初期値", "初期値", "初期値"]);
  });
});

describe("プリセットが1件の場合の案内", () => {
  test("1件の場合だけ、一覧の下に追加の案内を表示する", () => {
    world.state.presets = [preset("a", "甲")];
    const { container, rerender } = render(<EngineTab />);
    expect(container.querySelector(".engineTab__note")?.textContent).toContain(
      "プリセットを追加します",
    );

    world.state.presets = [preset("a", "甲"), preset("b", "乙")];
    rerender(<EngineTab />);
    expect(container.querySelector(".engineTab__note")).toBeNull();
  });
});

describe("件数", () => {
  test("題に添え、節の名前には入れない", () => {
    const { container } = render(<EngineTab />);

    expect(container.querySelector(".sui-section__count")?.textContent).toBe("2件");
    expect(screen.getByRole("region", { name: "検討プリセット" })).toBeTruthy();
  });
});
