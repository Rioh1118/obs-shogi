// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { act, cleanup, fireEvent, render } from "@testing-library/react";

import { memo } from "react";
import type { EnginePreset, PresetId } from "@/entities/engine-presets";

/**
 * 設定「エンジン管理」の一覧を、500件で描くときの量。見えている所の近くの行だけを描き、
 * 1つの行に関わる操作では、その行のほかは描き直さない。
 *
 * happy-dom は配置を計算しないので、行の高さを決めて位置を返す（`layOut`）
 */

const COUNT = 500;
const ROW_PX = 40;
const VIEW_PX = 768;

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
  createPreset: vi.fn(async () => null),
  duplicatePreset: vi.fn(async () => null),
  deletePreset: vi.fn(async () => true),
}));

const drawnButtons = vi.hoisted(() => ({ count: 0 }));

vi.mock("@/shared/ui/IconButton", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/shared/ui/IconButton")>();
  const Original = actual.default;
  const mocked = {
    ...actual,
    default: ((props: Parameters<typeof Original>[0]) => {
      drawnButtons.count += 1;
      return <Original {...props} />;
    }) as typeof Original,
  };
  return mocked satisfies typeof import("@/shared/ui/IconButton");
});

vi.mock("@/features/settings/ui/ai-library-tab/EngineFolderSections", () => {
  const mocked = { default: () => <></> };
  return mocked satisfies typeof import("@/features/settings/ui/ai-library-tab/EngineFolderSections");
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

vi.mock(
  "@/features/settings/ui/engine-preset-dialog/EnginePresetEditDialogPanel",
  () =>
    ({
      default: ({ onClose }: { onClose: () => void }) => <button onClick={onClose}>閉じる</button>,
    }) satisfies typeof import("@/features/settings/ui/engine-preset-dialog/EnginePresetEditDialogPanel"),
);

const { default: EngineTab } = await import("@/features/settings/ui/tabs/EngineTab");

/** 行のボタンは1行に3つ（編集・複製・削除） */
const BUTTONS_PER_ROW = 3;
const rowsDrawnSince = (before: number) => (drawnButtons.count - before) / BUTTONS_PER_ROW;

function preset(n: number): EnginePreset {
  return {
    id: `p${String(n).padStart(3, "0")}` as PresetId,
    label: `プリセット${String(n).padStart(3, "0")}`,
    aiName: "",
    enginePath: "/e/engine",
    evalFilePath: "",
    bookEnabled: false,
    bookFilePath: null,
    options: {},
  };
}

/**
 * 表の子を上から積み、行は `ROW_PX`、区切りの要素は style の高さで置く。表の外の要素はウィンドウと
 * 同じ大きさの箱を返す（happy-dom の `getComputedStyle` は `overflow` を `visible` と言わないので、
 * 祖先は全部、中身を切り取る箱に見える）
 */
let scrolled = 0;
function layOut() {
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (
    this: HTMLElement,
  ) {
    const table = this.parentElement;
    if (table?.getAttribute("role") !== "grid") {
      return DOMRect.fromRect({ x: 0, y: 0, width: 100, height: VIEW_PX });
    }
    const heightOf = (el: Element) =>
      el.classList.contains("presetRow")
        ? ROW_PX
        : parseFloat((el as HTMLElement).style.height || "0");
    let top = -scrolled;
    for (const sibling of table.children) {
      if (sibling === this) break;
      top += heightOf(sibling);
    }
    const height = heightOf(this);
    return DOMRect.fromRect({ x: 0, y: top, width: 100, height });
  });
}

const rows = (container: HTMLElement) => [...container.querySelectorAll<HTMLElement>(".presetRow")];
const nextFrame = () => act(async () => void (await new Promise((r) => setTimeout(r, 50))));

beforeEach(() => {
  world.state.presets = Array.from({ length: COUNT }, (_, n) => preset(n));
  world.state.selectedPresetId = null;
  scrolled = 0;
  vi.stubGlobal("innerHeight", VIEW_PX);
  layOut();
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("500件の一覧", () => {
  test("見えている範囲と、その上下に同じ高さぶんの行だけを描く", async () => {
    const { container } = render(<EngineTab />);
    await nextFrame();

    // 見えている 0〜768px と、その下の 768px に掛かる固まり（25行で 1000px）は、先頭の2つ
    expect(rows(container)).toHaveLength(50);
    expect(container.querySelector('[role="grid"]')?.getAttribute("aria-rowcount")).toBe(
      String(COUNT + 1),
    );
  });

  test("送ると、近づいた固まりを描き、離れた固まりを空の箱にする。箱は描いた高さを保つ", async () => {
    const { container } = render(<EngineTab />);
    await nextFrame();

    scrolled = 5000;
    fireEvent.scroll(container);
    await nextFrame();

    const labels = rows(container).map((r) => r.getAttribute("aria-rowindex"));
    // 送った先の 5000〜5768px と上下の 768px（4232〜6536px）に掛かるのは、5つ目から7つ目の固まり。
    // Tab で止まる先頭の行の固まりは描き続ける
    expect(rows(container)).toHaveLength(25 * 4);
    expect(labels).toContain("2");
    expect(labels).not.toContain(String(3 * 25 + 2));
    expect(labels).toContain(String(4 * 25 + 2));
    expect(labels).toContain(String(7 * 25 + 1));
    expect(labels).not.toContain(String(7 * 25 + 2));

    const spacer = container.querySelector<HTMLElement>('[role="grid"] > [aria-hidden][style]');
    expect(spacer?.style.height).toBe(`${25 * ROW_PX}px`);
  });

  test("矢印でフォーカスを1つ動かすと、描き直すのは動いた元と先の2行だけ", async () => {
    const { container } = render(<EngineTab />);
    await nextFrame();
    act(() => rows(container)[1]!.focus());
    const before = drawnButtons.count;

    fireEvent.keyDown(rows(container)[1]!, { key: "ArrowDown" });

    expect(document.activeElement).toBe(rows(container)[2]);
    expect(rowsDrawnSince(before)).toBe(2);
  });

  test("End で、まだ描いていない末尾の行へフォーカスを渡す", async () => {
    const { container } = render(<EngineTab />);
    await nextFrame();
    act(() => rows(container)[0]!.focus());

    fireEvent.keyDown(rows(container)[0]!, { key: "End" });

    expect((document.activeElement as HTMLElement).dataset.presetId).toBe(preset(COUNT - 1).id);
  });

  test("先頭の固まりの外の行を選んで先頭へ移っても、その行のフォーカスは残る", async () => {
    const { container, rerender } = render(<EngineTab />);
    await nextFrame();
    const target = rows(container)[29]!;
    act(() => target.focus());

    world.state.selectedPresetId = target.dataset.presetId!;
    rerender(<EngineTab />);

    expect(rows(container)[0]!.dataset.presetId).toBe(target.dataset.presetId);
    expect(document.activeElement).toBe(target);
  });

  test("編集のダイアログを開いて閉じても、行は描き直さない", async () => {
    const { container, getByText } = render(<EngineTab />);
    await nextFrame();
    const before = drawnButtons.count;

    fireEvent.click(rows(container)[0]!.querySelector<HTMLElement>('[aria-label="編集"]')!);
    const openedAt = drawnButtons.count;
    fireEvent.click(getByText("閉じる"));

    expect(openedAt - before).toBe(0);
    expect(rowsDrawnSince(before)).toBe(0);
  });
});
