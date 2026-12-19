// @vitest-environment happy-dom
import { afterEach, describe, expect, test, vi } from "vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { memo } from "react";

import type { AiRootIndex } from "@/entities/ai-library/api/aiLibrary";

/**
 * エンジン管理タブの節の並び（AC-T4、AC-T5）。節の中身は `EngineFolderSections.test.tsx` が見る。
 *
 * 節はどれもタブの直下に並ぶ。包むと、節どうしの区切り（`SSection.scss` の `& + &`）が消え、
 * 送り方の判定（`EngineTab.scss` の `:has`）が先頭の節を見つけられない。
 */

const AI_ROOT = "/Users/me/ai";

const world = vi.hoisted(() => ({
  aiRoot: "/Users/me/ai",
  index: null as AiRootIndex | null,
}));

type AppConfigModule = typeof import("@/entities/app-config/model/useAppConfig");
vi.mock(
  "@/entities/app-config/model/useAppConfig",
  () =>
    ({
      useAppConfig: () =>
        ({ config: { ai_root: world.aiRoot }, chooseAiRoot: vi.fn() }) as unknown as ReturnType<
          AppConfigModule["useAppConfig"]
        >,
    }) satisfies typeof import("@/entities/app-config/model/useAppConfig"),
);

vi.mock("@/entities/ai-library/api/aiLibrary", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/entities/ai-library/api/aiLibrary")>();
  return {
    ...actual,
    scanAiRoot: async () => world.index!,
  } satisfies typeof import("@/entities/ai-library/api/aiLibrary");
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

/** エンジンが1件、評価関数と定跡のフォルダが `folders` 件の索引 */
function indexOf(folders: string[]): AiRootIndex {
  return {
    ai_root: AI_ROOT,
    engines_dir: { path: `${AI_ROOT}/engines`, exists: true, kind: "dir" },
    engines: [
      {
        entry: "YaneuraOu",
        path: `${AI_ROOT}/engines/YaneuraOu`,
        kind: "file",
        launchability: "ready",
      },
    ],
    profiles: folders.map((name) => ({
      name,
      path: `${AI_ROOT}/${name}`,
      has_eval_dir: true,
      has_book_dir: true,
      eval_files: [{ entry: "nn.bin", path: `${AI_ROOT}/${name}/eval/nn.bin`, kind: "file" }],
      eval_options: [],
      eval_options_outside_eval: false,
      book_files: [],
    })),
  };
}

/** タブの直下の節の名前を、上から */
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

  // うまくいっている人には1行だけを見せ、プリセットの一覧を押し下げない（利用者、2026-12-06）
  test("全部そろっていれば、エンジンのフォルダの1行の下に詰み探索が来る", async () => {
    world.index = indexOf(["Suisho"]);
    const { container } = render(<EngineTab />);
    await waitFor(() => expect(screen.queryByText("プリセットを読み込み中…")).toBeNull());

    expect(sectionNames(container)).toEqual(["エンジンのフォルダ", "詰み探索", "検討プリセット"]);
  });

  // 検討ペインの歯車と起動の失敗の帯は `tab=engine` を開く（bridges のテスト）。開いた先の一番上がこの節
  test("フォルダを選んでいなくても、一番上はエンジンのフォルダ", () => {
    world.aiRoot = "";
    const { container } = render(<EngineTab />);

    expect(sectionNames(container)[0]).toBe("エンジンのフォルダ");
    world.aiRoot = AI_ROOT;
  });
});
