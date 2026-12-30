// @vitest-environment happy-dom
import { afterEach, describe, expect, test, vi } from "vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { memo } from "react";

import type { EngineFilesIndex } from "@/shared/api/wire.gen";

const ENGINE_ROOT = "/Users/me/ai";

const world = vi.hoisted(() => ({
  engineRoot: "/Users/me/ai",
  index: null as EngineFilesIndex | null,
}));

type AppConfigModule = typeof import("@/entities/app-config/model/useAppConfig");
vi.mock(
  "@/entities/app-config/model/useAppConfig",
  () =>
    ({
      useAppConfig: () =>
        ({
          config: { engine_root: world.engineRoot },
          chooseEngineRoot: vi.fn(),
        }) as unknown as ReturnType<AppConfigModule["useAppConfig"]>,
    }) satisfies typeof import("@/entities/app-config/model/useAppConfig"),
);

vi.mock("@/entities/engine-files/api/engineFiles", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/entities/engine-files/api/engineFiles")>();
  return {
    ...actual,
    scanEngineRoot: async () => world.index!,
  } satisfies typeof import("@/entities/engine-files/api/engineFiles");
});

vi.mock("@/shared/lib/notification/useNotifications", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("@/shared/lib/notification/useNotifications")>();
  return {
    ...actual,
    useNotify: () => ({ notify: vi.fn(), dismiss: vi.fn(), dismissByKey: vi.fn() }),
  } satisfies typeof import("@/shared/lib/notification/useNotifications");
});

vi.mock("@/features/settings/ui/engine-tab/MateSearchSection", () => {
  const mocked = {
    default: memo(() => (
      <section className="sui-section" aria-label="詰み探索">
        詰み探索
      </section>
    )),
  };
  return mocked satisfies typeof import("@/features/settings/ui/engine-tab/MateSearchSection");
});

vi.mock(
  "@/entities/engine-presets/model/useEnginePresets",
  () =>
    ({
      useEnginePresets: () =>
        ({
          state: { status: "ok", error: null, presets: [], selectedPresetId: null, writable: true },
          reload: vi.fn(),
          selectPreset: vi.fn(),
          createPreset: vi.fn(),
          duplicatePreset: vi.fn(),
          deletePreset: vi.fn(),
        }) as unknown as ReturnType<
          typeof import("@/entities/engine-presets/model/useEnginePresets").useEnginePresets
        >,
    }) satisfies typeof import("@/entities/engine-presets/model/useEnginePresets"),
);

const { default: EngineTab } = await import("@/features/settings/ui/tabs/EngineTab");

afterEach(cleanup);

function indexOf(folders: string[]): EngineFilesIndex {
  return {
    engine_root: ENGINE_ROOT,
    engines_dir: { path: `${ENGINE_ROOT}/engines`, exists: true, kind: "dir" },
    engines: [
      {
        entry: "YaneuraOu",
        path: `${ENGINE_ROOT}/engines/YaneuraOu`,
        kind: "file",
        launchability: "ready",
      },
    ],
    profiles: folders.map((name) => ({
      name,
      path: `${ENGINE_ROOT}/${name}`,
      has_eval_dir: true,
      has_book_dir: true,
      eval_files: [{ entry: "nn.bin", path: `${ENGINE_ROOT}/${name}/eval/nn.bin`, kind: "file" }],
      eval_options: [],
      eval_options_outside_eval: false,
      book_files: [],
    })),
  };
}

function sectionNames(container: HTMLElement, column: "main" | "side") {
  const root = container.querySelector(`.engineTab__${column}`)!;
  return [...root.querySelectorAll(":scope > section")].map((section) => {
    const labelledBy = section.getAttribute("aria-labelledby");
    return labelledBy
      ? document.getElementById(labelledBy)?.textContent
      : (section.getAttribute("aria-label") ?? section.querySelector("h3")?.textContent);
  });
}

describe("エンジンのタブの節の配置", () => {
  test("左に検討プリセット、右に詰み探索とエンジンのフォルダを配置する", async () => {
    world.index = indexOf(["Suisho"]);
    const { container } = render(<EngineTab />);
    await waitFor(() => expect(screen.getByText("エンジン 1件")).toBeTruthy());

    expect(sectionNames(container, "main")).toEqual(["検討プリセット"]);
    expect(sectionNames(container, "side")).toEqual(["詰み探索", "エンジンのフォルダ"]);
    expect(container.querySelector(".engineFolder__next")).toBeNull();
  });

  test("やり残しがあれば、検討プリセットの上に、次に実行する操作を表示する", async () => {
    world.index = indexOf([]);
    const { container } = render(<EngineTab />);

    const next = await waitFor(() => {
      const el = container.querySelector(".engineTab__main > .engineFolder__next");
      expect(el).not.toBeNull();
      return el!;
    });
    expect(next.compareDocumentPosition(screen.getByRole("grid"))).toBe(
      Node.DOCUMENT_POSITION_FOLLOWING,
    );
  });

  test("フォルダを選択していない場合は、一覧の位置に、選択の案内だけを表示する", () => {
    world.engineRoot = "";
    const { container } = render(<EngineTab />);

    expect(sectionNames(container, "main")).toEqual(["エンジンのフォルダを選択してください"]);
    expect(sectionNames(container, "side")).toEqual(["詰み探索"]);
    expect(screen.getAllByRole("button", { name: "フォルダを選択…" })).toHaveLength(1);
    world.engineRoot = ENGINE_ROOT;
  });
});
