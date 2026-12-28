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

function sectionNames(container: HTMLElement) {
  const tab = container.querySelector(".engineTab")!;
  return [...tab.children]
    .filter((el) => el.tagName === "SECTION")
    .map((section) => {
      const labelledBy = section.getAttribute("aria-labelledby");
      return labelledBy
        ? document.getElementById(labelledBy)?.textContent
        : section.getAttribute("aria-label");
    });
}

describe("エンジン管理タブの節の並び", () => {
  test("エンジンのフォルダ、作成、決まり、詰み探索、検討プリセットの順に、タブの直下に並ぶ", async () => {
    world.index = indexOf([]);
    const { container } = render(<EngineTab />);

    await waitFor(() =>
      expect(sectionNames(container)).toEqual([
        "エンジンのフォルダ",
        "評価関数と定跡のフォルダを作成",
        "フォルダの決まり",
        "詰み探索",
        "検討プリセット",
      ]),
    );
  });

  test("全部そろっていれば、エンジンのフォルダの1行の下に詰み探索が来る", async () => {
    world.index = indexOf(["Suisho"]);
    const { container } = render(<EngineTab />);
    await waitFor(() => expect(screen.queryByText("プリセットを読み込み中…")).toBeNull());

    expect(sectionNames(container)).toEqual(["エンジンのフォルダ", "詰み探索", "検討プリセット"]);
  });

  test("フォルダを選んでいなくても、一番上はエンジンのフォルダ", () => {
    world.engineRoot = "";
    const { container } = render(<EngineTab />);

    expect(sectionNames(container)[0]).toBe("エンジンのフォルダ");
    world.engineRoot = ENGINE_ROOT;
  });
});
